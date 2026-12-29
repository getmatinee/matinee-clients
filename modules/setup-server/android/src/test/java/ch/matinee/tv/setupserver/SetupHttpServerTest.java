// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks that the setup page answers a browser at once, including one that tries HTTPS before HTTP

package ch.matinee.tv.setupserver;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import kotlin.Unit;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

public class SetupHttpServerTest {
  private static final String NONCE = "0123456789abcdef0123456789abcdef";
  private SetupHttpServer server;

  @Before
  public void start() {
    server = new SetupHttpServer("<p>page</p>", NONCE, (id, body) -> Unit.INSTANCE);
    server.start();
  }

  @After
  public void stop() {
    server.stop();
  }

  private Socket connect() throws IOException {
    Socket socket = new Socket(InetAddress.getLoopbackAddress(), server.getPort());
    socket.setSoTimeout(5000);
    return socket;
  }

  private static String exchange(Socket socket, byte[] request) throws IOException {
    OutputStream output = socket.getOutputStream();
    output.write(request);
    output.flush();
    InputStream input = socket.getInputStream();
    return new String(input.readAllBytes(), StandardCharsets.UTF_8);
  }

  @Test
  public void tlsHelloIsDroppedAtOnce() throws IOException {
    try (Socket socket = connect()) {
      long started = System.nanoTime();
      String answer;
      try {
        answer = exchange(socket, new byte[] {0x16, 0x03, 0x01, 0x02, 0x00, 0x01, 0x00});
      } catch (IOException reset) {
        answer = "";
      }
      long waited = (System.nanoTime() - started) / 1_000_000;
      assertEquals("", answer);
      assertTrue("the connection closed after " + waited + " ms", waited < 2000);
    }
  }

  @Test
  public void pageIsServedUnderItsNonce() throws IOException {
    try (Socket socket = connect()) {
      String answer = exchange(socket, ("GET /s/" + NONCE + " HTTP/1.1\r\nHost: tv\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
      assertTrue(answer, answer.startsWith("HTTP/1.1 200 OK\r\n"));
      assertTrue(answer, answer.endsWith("<p>page</p>"));
    }
  }

  @Test
  public void anotherPathAnswersNotFound() throws IOException {
    try (Socket socket = connect()) {
      String answer = exchange(socket, "GET /s/00000000000000000000000000000000 HTTP/1.1\r\nHost: tv\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
      assertTrue(answer, answer.startsWith("HTTP/1.1 404 "));
    }
  }
}
