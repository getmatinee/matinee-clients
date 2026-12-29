// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Minimal HTTP/1.1 server for the setup page on Apple TV, one request per connection, with the same limits as the Android one

import Foundation
import Network

private let maxHeadBytes = 8 * 1024
private let maxBodyBytes = 16 * 1024
private let answerTimeout: TimeInterval = 30
private let readTimeout: TimeInterval = 10
private let closeGrace: TimeInterval = 0.5

// The page later sends the phone on to the server, and the nonce in its address must not travel along in a Referer
private let securityHeaders = [
  ("Cache-Control", "no-store"),
  ("Referrer-Policy", "no-referrer"),
  ("X-Content-Type-Options", "nosniff"),
  ("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"),
]

private let reasons: [Int: String] = [
  200: "OK", 400: "Bad Request", 404: "Not Found", 409: "Conflict", 411: "Length Required", 413: "Content Too Large",
  422: "Unprocessable Content", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout",
]

final class SetupHTTPServer {
  let nonce: String
  private let page: String
  private let onRequest: (String, String) -> Void
  private let queue = DispatchQueue(label: "ch.matinee.tv.setup")
  private var listener: NWListener?
  private var open: [ObjectIdentifier: NWConnection] = [:]
  private var pending: [String: (NWConnection, DispatchWorkItem)] = [:]
  private var replying: Set<ObjectIdentifier> = []

  init(page: String, nonce: String, onRequest: @escaping (String, String) -> Void) {
    self.page = page
    self.nonce = nonce
    self.onRequest = onRequest
  }

  // Calls back once with the port the system picked, or with nil when the listener could not start
  func start(_ ready: @escaping (UInt16?) -> Void) {
    let parameters = NWParameters.tcp
    parameters.allowLocalEndpointReuse = true
    guard let next = try? NWListener(using: parameters, on: .any) else {
      ready(nil)
      return
    }
    var answered = false
    next.stateUpdateHandler = { [weak next] state in
      switch state {
      case .ready:
        if !answered { answered = true; ready(next?.port?.rawValue) }
      case .failed, .cancelled:
        if !answered { answered = true; ready(nil) }
      default:
        break
      }
    }
    next.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
    listener = next
    next.start(queue: queue)
  }

  func respond(id: String, status: Int, body: String) {
    queue.async {
      guard let (connection, timeout) = self.pending.removeValue(forKey: id) else { return }
      timeout.cancel()
      self.reply(connection, status: status, type: "application/json; charset=utf-8", body: body)
    }
  }

  // Answers already given still go out, then every connection closes, so a phone that waits for one sees the page go away
  func stop() {
    queue.sync {
      self.listener?.cancel()
      self.listener = nil
      for (_, timeout) in self.pending.values { timeout.cancel() }
      self.pending.removeAll()
      for (key, connection) in self.open where !self.replying.contains(key) { connection.cancel() }
      let remaining = Array(self.open.values)
      self.queue.asyncAfter(deadline: .now() + closeGrace) {
        for connection in remaining { connection.cancel() }
      }
    }
  }

  private func accept(_ connection: NWConnection) {
    open[ObjectIdentifier(connection)] = connection
    connection.stateUpdateHandler = { [weak self, weak connection] state in
      guard let self, let connection else { return }
      if case .cancelled = state {
        self.open.removeValue(forKey: ObjectIdentifier(connection))
        self.replying.remove(ObjectIdentifier(connection))
      }
      if case .failed = state { connection.cancel() }
    }
    connection.start(queue: queue)
    let deadline = DispatchWorkItem { [weak connection] in connection?.cancel() }
    queue.asyncAfter(deadline: .now() + readTimeout, execute: deadline)
    readHead(connection, buffer: Data(), deadline: deadline)
  }

  // Browsers that try HTTPS first send a TLS hello, which is dropped at once so they fall back to HTTP without waiting for the read timeout
  private func readHead(_ connection: NWConnection, buffer: Data, deadline: DispatchWorkItem) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: maxHeadBytes) { [weak self] data, _, complete, error in
      guard let self else { return }
      var buffer = buffer
      if let data { buffer.append(data) }
      if let first = buffer.first, !(65...90).contains(first) {
        deadline.cancel()
        connection.cancel()
        return
      }
      if let end = buffer.range(of: Data([13, 10, 13, 10])) {
        let head = String(decoding: buffer[buffer.startIndex..<end.lowerBound], as: UTF8.self)
        let rest = buffer[end.upperBound...]
        self.route(connection, head: head, rest: Data(rest), deadline: deadline)
        return
      }
      if error != nil || complete || buffer.count >= maxHeadBytes {
        deadline.cancel()
        self.reply(connection, status: 400)
        return
      }
      self.readHead(connection, buffer: buffer, deadline: deadline)
    }
  }

  private func route(_ connection: NWConnection, head: String, rest: Data, deadline: DispatchWorkItem) {
    let lines = head.components(separatedBy: "\r\n")
    let parts = lines.first?.split(separator: " ").map(String.init) ?? []
    guard parts.count == 3, parts[2].hasPrefix("HTTP/1.") else {
      deadline.cancel()
      reply(connection, status: 400)
      return
    }
    let path = parts[1].split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? ""
    if parts[0] == "GET" && same(path, "/s/\(nonce)") {
      deadline.cancel()
      reply(connection, status: 200, type: "text/html; charset=utf-8", body: page)
      return
    }
    guard parts[0] == "POST" && same(path, "/s/\(nonce)/api") else {
      deadline.cancel()
      reply(connection, status: 404)
      return
    }
    let lengthLine = lines.dropFirst().first { $0.split(separator: ":", maxSplits: 1).first?.trimmingCharacters(in: .whitespaces).lowercased() == "content-length" }
    guard let lengthText = lengthLine?.split(separator: ":", maxSplits: 1).last, let length = Int(lengthText.trimmingCharacters(in: .whitespaces)) else {
      deadline.cancel()
      reply(connection, status: 411)
      return
    }
    guard length >= 0 && length <= maxBodyBytes else {
      deadline.cancel()
      reply(connection, status: 413)
      return
    }
    readBody(connection, body: rest, length: length, deadline: deadline)
  }

  private func readBody(_ connection: NWConnection, body: Data, length: Int, deadline: DispatchWorkItem) {
    if body.count >= length {
      deadline.cancel()
      handOver(connection, body: body.prefix(length))
      return
    }
    connection.receive(minimumIncompleteLength: 1, maximumLength: length - body.count) { [weak self] data, _, complete, error in
      guard let self else { return }
      var body = body
      if let data { body.append(data) }
      if body.count < length && (error != nil || complete) {
        deadline.cancel()
        self.reply(connection, status: 400)
        return
      }
      self.readBody(connection, body: body, length: length, deadline: deadline)
    }
  }

  private func handOver(_ connection: NWConnection, body: Data) {
    let id = UUID().uuidString
    let timeout = DispatchWorkItem { [weak self] in
      guard let self, self.pending.removeValue(forKey: id) != nil else { return }
      self.reply(connection, status: 504)
    }
    pending[id] = (connection, timeout)
    queue.asyncAfter(deadline: .now() + answerTimeout, execute: timeout)
    onRequest(id, String(decoding: body, as: UTF8.self))
  }

  // Comparing in constant time keeps the nonce from leaking one character at a time
  private func same(_ path: String, _ expected: String) -> Bool {
    let a = Array(path.utf8)
    let b = Array(expected.utf8)
    guard a.count == b.count else { return false }
    var difference: UInt8 = 0
    for index in 0..<a.count { difference |= a[index] ^ b[index] }
    return difference == 0
  }

  private func reply(_ connection: NWConnection, status: Int, type: String? = nil, body: String = "") {
    let bytes = Data(body.utf8)
    var head = "HTTP/1.1 \(status) \(reasons[status] ?? "OK")\r\n"
    for (name, value) in securityHeaders { head += "\(name): \(value)\r\n" }
    if let type { head += "Content-Type: \(type)\r\n" }
    head += "Content-Length: \(bytes.count)\r\nConnection: close\r\n\r\n"
    var message = Data(head.utf8)
    message.append(bytes)
    replying.insert(ObjectIdentifier(connection))
    connection.send(content: message, completion: .contentProcessed { _ in connection.cancel() })
  }
}
