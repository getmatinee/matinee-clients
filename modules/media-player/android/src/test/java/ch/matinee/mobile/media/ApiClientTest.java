// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Exercises captured credentials against delayed HTTP rejection

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.net.ServerSocket;
import java.net.Socket;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public class ApiClientTest {
    @Test
    public void late401KeepsNewCredentialsAndLaterChunksCannotChangeOwner() throws Exception {
        ServerSocket server = new ServerSocket();
        server.bind(new InetSocketAddress("127.0.0.1", 0));
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger requests = new AtomicInteger();
        CompletableFuture<Void> serving = CompletableFuture.runAsync(() -> {
            while (!server.isClosed()) {
                try (Socket socket = server.accept()) {
                    socket.setSoTimeout(5000);
                    requests.incrementAndGet();
                    BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                    boolean authorized = false;
                    for (String line = reader.readLine(); line != null && !line.isEmpty(); line = reader.readLine()) {
                        if (line.equalsIgnoreCase("Authorization: Bearer mtk_first")) authorized = true;
                    }
                    assertTrue(authorized);
                    entered.countDown();
                    assertTrue(release.await(5, TimeUnit.SECONDS));
                    socket.getOutputStream().write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.UTF_8));
                } catch (IOException error) {
                    if (!server.isClosed()) throw new RuntimeException(error);
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    throw new RuntimeException(error);
                }
            }
        });
        try {
            String base = "http://127.0.0.1:" + server.getLocalPort();
            SessionStore store = new SessionStore(new MemoryPreferences().prefs);
            store.putContext(base, "first", "mtk_first", "device", null, null);
            ApiClient api = new ApiClient(store, ServerReachabilityTest.reachable());
            SessionStore.Credentials first = store.credentials();
            CompletableFuture<IOException> pending = CompletableFuture.supplyAsync(() -> {
                try {
                    api.send("/progress", "POST", "{}", first);
                    return null;
                } catch (IOException error) { return error; }
            });
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            store.putContext(base, "second", "mtk_second", "device", null, null);
            release.countDown();
            assertTrue(pending.get(5, TimeUnit.SECONDS) instanceof MediaHttp.HttpException);
            assertEquals("mtk_second", store.credentials().token);
            IOException changed = assertThrows(IOException.class, () -> api.send("/progress", "POST", "{}", first));
            assertEquals("No server session available", changed.getMessage());
            assertEquals(1, requests.get());
        } finally {
            release.countDown();
            server.close();
            serving.get(5, TimeUnit.SECONDS);
        }
    }
}
