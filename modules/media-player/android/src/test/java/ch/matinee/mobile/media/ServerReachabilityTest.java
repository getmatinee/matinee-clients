// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Only a request that got no answer sends the car to the downloads, and it then skips the server for a window instead of waiting on it again

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.net.ConnectException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.concurrent.ExecutionException;
import org.json.JSONException;
import org.junit.Test;

public class ServerReachabilityTest {

    static ServerReachability reachable() {
        return new ServerReachability(() -> 0L, () -> true);
    }

    @Test
    public void onlyMissingAnswersCountAsOffline() {
        assertTrue(OfflineLibrary.unreachable(new ConnectException("refused")));
        assertTrue(OfflineLibrary.unreachable(new SocketTimeoutException("timeout")));
        assertTrue(OfflineLibrary.unreachable(new UnknownHostException("server.test")));
        assertTrue(OfflineLibrary.unreachable(new ExecutionException(new ConnectException("refused"))));
        assertTrue("a gateway with no word from the server", OfflineLibrary.unreachable(new MediaHttp.HttpException(502, "url", "")));
        assertTrue(OfflineLibrary.unreachable(new MediaHttp.HttpException(503, "url", "")));
        assertTrue(OfflineLibrary.unreachable(new MediaHttp.HttpException(504, "url", "")));
        assertFalse("Matinee answering 503 itself is an answer", OfflineLibrary.unreachable(new MediaHttp.HttpException(503, "url", "{\"error\":\"Offline\"}")));
        assertFalse("a rejected token keeps the reconnect row", OfflineLibrary.unreachable(new MediaHttp.HttpException(401, "url", "")));
        assertFalse(OfflineLibrary.unreachable(new MediaHttp.HttpException(404, "url", "")));
        assertFalse(OfflineLibrary.unreachable(new MediaHttp.HttpException(500, "url", "")));
        assertFalse("an answer that is not JSON still came from somewhere", OfflineLibrary.unreachable(new JSONException("not json")));
    }

    @Test
    public void oneFailureSkipsTheServerForTheWindowAndAnyAnswerEndsIt() {
        long[] now = {1_000};
        ServerReachability reachability = new ServerReachability(() -> now[0], () -> true);
        assertFalse(reachability.assumeOffline());
        reachability.failed();
        assertTrue(reachability.assumeOffline());
        now[0] += ServerReachability.OFFLINE_WINDOW_MS - 1;
        assertTrue(reachability.assumeOffline());
        now[0] += 1;
        assertFalse("the server gets another chance once the window is over", reachability.assumeOffline());
        reachability.failed();
        assertTrue(reachability.assumeOffline());
        reachability.answered();
        assertFalse("an answer from any request ends the window at once", reachability.assumeOffline());
    }

    @Test
    public void withoutANetworkTheServerIsSkippedBeforeAnyFailure() {
        boolean[] connected = {false};
        ServerReachability reachability = new ServerReachability(() -> 0L, () -> connected[0]);
        assertTrue(reachability.assumeOffline());
        connected[0] = true;
        assertFalse(reachability.assumeOffline());
    }

    @Test
    public void theCarHearsOfEachFlipOnce() {
        boolean[] connected = {true};
        int[] flips = {0};
        ServerReachability reachability = new ServerReachability(() -> 0L, () -> connected[0]);
        reachability.onFlip(() -> flips[0]++);
        reachability.answered();
        assertEquals(0, flips[0]);
        reachability.failed();
        reachability.failed();
        assertEquals(1, flips[0]);
        reachability.answered();
        reachability.answered();
        assertEquals(2, flips[0]);
        connected[0] = false;
        reachability.assumeOffline();
        reachability.assumeOffline();
        reachability.failed();
        assertEquals(3, flips[0]);
    }

    @Test
    public void theDownloadsAnswerOnlyWhenTheServerGaveNone() throws Exception {
        ServerReachability reachability = reachable();
        assertEquals("server", reachability.ask(() -> "server", () -> "downloads"));
        assertEquals("downloads", reachability.ask(() -> { throw new ConnectException("refused"); }, () -> "downloads"));
        MediaHttp.HttpException missing = new MediaHttp.HttpException(404, "url", "");
        assertSame(missing, assertThrows(IOException.class, () -> reachability.ask(() -> { throw missing; }, () -> "downloads")));
        ConnectException refused = new ConnectException("refused");
        assertSame("nothing downloaded surfaces the server's own failure", refused,
            assertThrows(IOException.class, () -> reachability.ask(() -> { throw refused; }, () -> null)));

        ServerReachability offline = new ServerReachability(() -> 0L, () -> true);
        offline.failed();
        assertEquals("downloads", offline.ask(() -> { throw new AssertionError("the server was asked inside the window"); }, () -> "downloads"));
    }

    @Test
    public void aRequestThatGetsNoAnswerSkipsTheServerAfterwards() throws Exception {
        int port;
        try (ServerSocket closed = new ServerSocket()) {
            closed.bind(new InetSocketAddress("127.0.0.1", 0));
            port = closed.getLocalPort();
        }
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext("http://127.0.0.1:" + port, "listener", "mtk_test", "phone", null, "null");
        ServerReachability reachability = reachable();
        ApiClient api = new ApiClient(store, reachability);
        assertThrows(IOException.class, () -> api.get("/api/car/browse"));
        assertTrue(reachability.assumeOffline());
    }
}
