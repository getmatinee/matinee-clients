// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Minimal HTTP/1.1 server for the setup page, one request per connection, with every limit the page needs and nothing it does not

package ch.matinee.tv.setupserver

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

private const val MAX_HEAD_BYTES = 8 * 1024
private const val MAX_BODY_BYTES = 16 * 1024
private const val READ_TIMEOUT_MS = 10_000
private const val ANSWER_TIMEOUT_S = 30L
private const val CLOSE_GRACE_MS = 500L
private const val WORKERS = 4

// The page later sends the phone on to the server, and the nonce in its address must not travel along in a Referer
private val SECURITY_HEADERS = listOf(
  "Cache-Control" to "no-store",
  "Referrer-Policy" to "no-referrer",
  "X-Content-Type-Options" to "nosniff",
  "Content-Security-Policy" to "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
)

private val REASONS = mapOf(
  200 to "OK", 400 to "Bad Request", 404 to "Not Found", 409 to "Conflict", 411 to "Length Required",
  413 to "Content Too Large", 422 to "Unprocessable Content", 500 to "Internal Server Error", 502 to "Bad Gateway",
  503 to "Service Unavailable", 504 to "Gateway Timeout",
)

private class Answer(val status: Int, val body: String)

private class Pending {
  val latch = CountDownLatch(1)
  @Volatile var answer: Answer? = null
}

internal class SetupHttpServer(
  private val page: String,
  val nonce: String,
  private val onRequest: (String, String) -> Unit,
) {
  private val listener = ServerSocket(0, WORKERS * 4)
  private val workers = ThreadPoolExecutor(WORKERS, WORKERS, 0, TimeUnit.MILLISECONDS, ArrayBlockingQueue(WORKERS * 2))
  private val open = ConcurrentHashMap.newKeySet<Socket>()
  private val pending = ConcurrentHashMap<String, Pending>()
  @Volatile private var running = true
  private val pagePath = "/s/$nonce"
  private val apiPath = "/s/$nonce/api"

  val port: Int get() = listener.localPort

  fun start() {
    thread(name = "matinee-setup-accept", isDaemon = true) {
      while (running) {
        val client = try {
          listener.accept()
        } catch (_: IOException) {
          break
        }
        open.add(client)
        try {
          workers.execute { serve(client) }
        } catch (_: RejectedExecutionException) {
          close(client)
        }
      }
    }
  }

  fun respond(id: String, status: Int, body: String) {
    val waiting = pending.remove(id) ?: return
    waiting.answer = Answer(status, body)
    waiting.latch.countDown()
  }

  // Answers already given still go out, then every connection closes, so a phone that waits for one sees the page go away
  fun stop() {
    running = false
    try {
      listener.close()
    } catch (_: IOException) {
    }
    pending.values.forEach { it.latch.countDown() }
    pending.clear()
    workers.shutdown()
    try {
      workers.awaitTermination(CLOSE_GRACE_MS, TimeUnit.MILLISECONDS)
    } catch (_: InterruptedException) {
    }
    open.toList().forEach(::close)
    workers.shutdownNow()
  }

  private fun serve(client: Socket) {
    try {
      client.soTimeout = READ_TIMEOUT_MS
      val input = client.getInputStream()
      val head = readHead(input) ?: return reply(client, 400)
      val lines = head.split("\r\n")
      val parts = lines.first().split(" ")
      if (parts.size != 3 || !parts[2].startsWith("HTTP/1.")) return reply(client, 400)
      val method = parts[0]
      val path = parts[1].substringBefore('?')
      when {
        method == "GET" && same(path, pagePath) -> reply(client, 200, "text/html; charset=utf-8", page)
        method == "POST" && same(path, apiPath) -> serveApi(client, input, lines)
        else -> reply(client, 404)
      }
    } catch (_: IOException) {
    } finally {
      close(client)
    }
  }

  private fun serveApi(client: Socket, input: InputStream, lines: List<String>) {
    val length = lines.drop(1)
      .firstOrNull { it.substringBefore(':').trim().equals("Content-Length", ignoreCase = true) }
      ?.substringAfter(':')?.trim()?.toIntOrNull()
      ?: return reply(client, 411)
    if (length < 0 || length > MAX_BODY_BYTES) return reply(client, 413)
    val body = readExactly(input, length) ?: return reply(client, 400)
    val id = UUID.randomUUID().toString()
    val waiting = Pending()
    pending[id] = waiting
    onRequest(id, String(body, Charsets.UTF_8))
    if (!waiting.latch.await(ANSWER_TIMEOUT_S, TimeUnit.SECONDS)) {
      pending.remove(id)
      return reply(client, 504)
    }
    val answer = waiting.answer ?: return
    reply(client, answer.status, "application/json; charset=utf-8", answer.body)
  }

  // Comparing in constant time keeps the nonce from leaking one character at a time
  private fun same(path: String, expected: String) =
    MessageDigest.isEqual(path.toByteArray(Charsets.UTF_8), expected.toByteArray(Charsets.UTF_8))

  // Browsers that try HTTPS first send a TLS hello, which is dropped at once so they fall back to HTTP without waiting for the read timeout
  private fun readHead(input: InputStream): String? {
    val buffer = ByteArrayOutputStream()
    var matched = 0
    val end = byteArrayOf(13, 10, 13, 10)
    while (buffer.size() < MAX_HEAD_BYTES) {
      val next = input.read()
      if (next < 0) return null
      if (buffer.size() == 0 && next !in 'A'.code..'Z'.code) throw IOException("not an HTTP request")
      buffer.write(next)
      matched = if (next.toByte() == end[matched]) matched + 1 else if (next == 13) 1 else 0
      if (matched == end.size) return buffer.toString(Charsets.ISO_8859_1.name()).removeSuffix("\r\n\r\n")
    }
    return null
  }

  private fun readExactly(input: InputStream, length: Int): ByteArray? {
    val body = ByteArray(length)
    var read = 0
    while (read < length) {
      val count = input.read(body, read, length - read)
      if (count < 0) return null
      read += count
    }
    return body
  }

  private fun reply(client: Socket, status: Int, type: String? = null, body: String = "") {
    val bytes = body.toByteArray(Charsets.UTF_8)
    val head = StringBuilder("HTTP/1.1 $status ${REASONS[status] ?: "OK"}\r\n")
    SECURITY_HEADERS.forEach { (name, value) -> head.append(name).append(": ").append(value).append("\r\n") }
    if (type != null) head.append("Content-Type: ").append(type).append("\r\n")
    head.append("Content-Length: ").append(bytes.size).append("\r\nConnection: close\r\n\r\n")
    val output = client.getOutputStream()
    output.write(head.toString().toByteArray(Charsets.ISO_8859_1))
    output.write(bytes)
    output.flush()
  }

  private fun close(client: Socket) {
    open.remove(client)
    try {
      client.close()
    } catch (_: IOException) {
    }
  }
}
