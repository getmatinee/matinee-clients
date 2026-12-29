// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Delayed HTTP replies and buffering must never stop a replacement audiobook or report it as paused

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.os.Looper;
import androidx.media3.common.Player;
import androidx.media3.datasource.DataSpec;
import androidx.media3.session.MediaLibraryService.MediaLibrarySession;
import androidx.media3.session.SessionError;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.lang.reflect.Proxy;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.LooperMode;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, manifest = Config.NONE)
@LooperMode(LooperMode.Mode.PAUSED)
public class PlaybackProgressTest {

    private static final class Request {
        final JSONObject body;
        final CompletableFuture<String> response = new CompletableFuture<>();
        int status = 200;

        Request(JSONObject body) { this.body = body; }
    }

    private static final class Fixture implements AutoCloseable {
        final ServerSocket server = new ServerSocket();
        final ExecutorService worker = Executors.newSingleThreadExecutor();
        final BlockingQueue<Request> requests = new LinkedBlockingQueue<>();
        final List<String> expired = new ArrayList<>();
        final List<String> recorded = new ArrayList<>();
        final SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        final ProgressReporter reporter;
        final CompletableFuture<Void> serving;
        String attempt = "attempt-a";

        Fixture() throws Exception {
            server.bind(new InetSocketAddress("127.0.0.1", 0));
            store.putContext("http://127.0.0.1:" + server.getLocalPort(), "viewer", "mtk_test", "phone", null, null);
            reporter = new ProgressReporter(new ApiClient(store, ServerReachabilityTest.reachable()), store, worker,
                new ProgressQueue(new MemoryPreferences().prefs), new PositionMemory(new MemoryPreferences().prefs),
                (file, reason) -> expired.add(file + ":" + reason), file -> attempt,
                (track, position, watched) -> recorded.add(track.mediaFileId + "@" + position + (watched ? " watched" : "")));
            serving = CompletableFuture.runAsync(() -> {
                while (!server.isClosed()) {
                    try (Socket socket = server.accept()) {
                        socket.setSoTimeout(5000);
                        BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                        int length = 0;
                        for (String line = reader.readLine(); line != null && !line.isEmpty(); line = reader.readLine()) {
                            if (line.toLowerCase().startsWith("content-length:")) length = Integer.parseInt(line.substring(15).trim());
                        }
                        char[] body = new char[length];
                        int read = 0;
                        while (read < length) {
                            int count = reader.read(body, read, length - read);
                            if (count < 0) throw new IllegalStateException("Incomplete request");
                            read += count;
                        }
                        Request request = new Request(new JSONObject(length == 0 ? "{}" : new String(body)));
                        requests.add(request);
                        byte[] response = request.response.get(5, TimeUnit.SECONDS).getBytes(StandardCharsets.UTF_8);
                        String headers = "HTTP/1.1 " + request.status + " Response\r\nContent-Type: application/json\r\nContent-Length: " + response.length + "\r\nConnection: close\r\n\r\n";
                        socket.getOutputStream().write(headers.getBytes(StandardCharsets.UTF_8));
                        socket.getOutputStream().write(response);
                    } catch (Exception error) {
                        if (!server.isClosed()) throw new RuntimeException(error);
                    }
                }
            });
        }

        Request next() throws Exception {
            Request request = requests.poll(5, TimeUnit.SECONDS);
            if (request == null) throw new AssertionError("No progress report arrived");
            return request;
        }

        void complete(Request request, String response) throws Exception {
            request.response.complete(response);
            worker.submit(() -> {}).get(5, TimeUnit.SECONDS);
        }

        @Override
        public void close() throws Exception {
            reporter.stopPausedKeepAlive();
            server.close();
            worker.shutdownNow();
            serving.get(5, TimeUnit.SECONDS);
        }
    }

    private static Track track(String id) throws Exception {
        return Track.fromWeb(new JSONObject().put("mediaFileId", id).put("mediaType", "audiobook"));
    }

    @Test
    public void stoppingAtZeroStillReleasesTheAttempt() throws Exception {
        try (Fixture f = new Fixture()) {
            f.reporter.save(track("a"), 0, true, true, true);
            Request stopped = f.next();
            assertTrue(stopped.body.getBoolean("stopped"));
            assertEquals(0, stopped.body.getDouble("current_time_seconds"), 0);
            assertEquals("attempt-a", stopped.body.getString("attempt_id"));
            f.complete(stopped, "{}");
        }
    }

    @Test
    public void onlyAReportTheServerTookCountsAsRecorded() throws Exception {
        try (Fixture f = new Fixture()) {
            f.reporter.save(track("a"), 40, false, false, true);
            f.complete(f.next(), "{}");
            f.reporter.save(track("a"), 48, true, false, true);
            f.complete(f.next(), "{\"status\":\"expired\",\"reason\":\"superseded\"}");
            f.reporter.save(track("a"), 60, true, true, true, true, "attempt-a", f.store.credentials(), null);
            f.complete(f.next(), "{}");
            f.reporter.save(track("b"), 56, false, false, true);
            Request refused = f.next();
            refused.status = 500;
            f.complete(refused, "{\"error\":\"Could not update playback state\"}");
            assertTrue("the car hears of it on the main thread", f.recorded.isEmpty());
            shadowOf(Looper.getMainLooper()).idle();
            assertEquals(List.of("a@40.0", "a@60.0 watched"), f.recorded);
        }
    }

    @Test
    public void anOldReplyCannotExpireARevisitedBookEvenWhenTheAttemptMatches() throws Exception {
        try (Fixture f = new Fixture()) {
            f.reporter.save(track("a"), 600, true, false, true);
            Request old = f.next();
            assertEquals("attempt-a", old.body.getString("attempt_id"));
            f.reporter.reset();
            f.reporter.reset();
            f.complete(old, "{\"status\":\"expired\",\"reason\":\"paused\"}");
            shadowOf(Looper.getMainLooper()).idle();
            assertTrue(f.expired.isEmpty());
            f.reporter.save(track("a"), 601, true, false, true);
            f.complete(f.next(), "{\"status\":\"expired\",\"reason\":\"stopped\"}");
            shadowOf(Looper.getMainLooper()).idle();
            assertEquals(List.of("a:stopped"), f.expired);
        }
    }

    @Test
    public void expiryQueuedOnTheMainThreadStillBelongsToItsAttempt() throws Exception {
        try (Fixture f = new Fixture()) {
            f.reporter.save(track("a"), 600, true, false, true);
            f.complete(f.next(), "{\"status\":\"expired\",\"reason\":\"paused\"}");
            f.attempt = "replacement-a";
            shadowOf(Looper.getMainLooper()).idle();
            assertTrue(f.expired.isEmpty());
        }
    }

    @Test
    public void aBufferingIncomingBookReportsOnlyAfterItsSourceIsReady() throws Exception {
        try (Fixture f = new Fixture()) {
            int[] state = {Player.STATE_BUFFERING};
            boolean[] play = {true};
            Track incoming = track("b");
            Player source = (Player) Proxy.newProxyInstance(Player.class.getClassLoader(), new Class<?>[]{Player.class}, (proxy, method, args) -> {
                switch (method.getName()) {
                    case "getCurrentMediaItem": return MediaItems.of(incoming, f.store, new OfflineCatalog(RuntimeEnvironment.getApplication()));
                    case "getPlaybackState": return state[0];
                    case "getPlayWhenReady": return play[0];
                    case "getPlaybackSuppressionReason": return Player.PLAYBACK_SUPPRESSION_REASON_NONE;
                    case "getCurrentPosition": return 900_000L;
                    default: throw new AssertionError(method.getName());
                }
            });
            MatineeMediaService service = new MatineeMediaService();
            ReflectionHelpers.setField(service, "player", new TransportPlayer(source));
            ReflectionHelpers.setField(service, "progress", f.reporter);
            ReflectionHelpers.callInstanceMethod(service, "reportPlayback");
            f.worker.submit(() -> {}).get(5, TimeUnit.SECONDS);
            assertTrue(f.requests.isEmpty());
            state[0] = Player.STATE_READY;
            ReflectionHelpers.callInstanceMethod(service, "reportPlayback");
            Request playing = f.next();
            assertEquals("b", playing.body.getString("media_file_id"));
            assertEquals(900, playing.body.getDouble("current_time_seconds"), 0);
            assertFalse(playing.body.getBoolean("paused"));
            f.complete(playing, "{}");
            play[0] = false;
            ReflectionHelpers.callInstanceMethod(service, "reportPlayback");
            Request paused = f.next();
            assertTrue(paused.body.getBoolean("paused"));
            f.complete(paused, "{}");
        }
    }

    @Test
    public void sourceRenewalKeepsItsAttemptAndReturningToABookStartsANewOne() throws Exception {
        try (Fixture f = new Fixture()) {
            StreamResolver streams = new StreamResolver(new ApiClient(f.store, ServerReachabilityTest.reachable()), f.store,
                new OfflineCatalog(RuntimeEnvironment.getApplication()), f.worker);
            DataSpec source = new DataSpec(StreamResolver.trackUri("a"));
            CompletableFuture<DataSpec> first = CompletableFuture.supplyAsync(() -> resolve(streams, source));
            Request initial = f.next();
            assertFalse(initial.body.has("previous_attempt_id"));
            initial.response.complete("{\"url\":\"/audio-a\",\"attempt_id\":\"attempt-a\"}");
            first.get(5, TimeUnit.SECONDS);
            streams.renew("a");
            CompletableFuture<DataSpec> renewed = CompletableFuture.supplyAsync(() -> resolve(streams, source));
            Request renewal = f.next();
            assertEquals("attempt-a", renewal.body.getString("previous_attempt_id"));
            renewal.response.complete("{\"url\":\"/renewed-a\",\"attempt_id\":\"attempt-a\"}");
            renewed.get(5, TimeUnit.SECONDS);
            streams.retire("a").run();
            CompletableFuture<DataSpec> returned = CompletableFuture.supplyAsync(() -> resolve(streams, source));
            Request returning = f.next();
            assertFalse(returning.body.has("previous_attempt_id"));
            returning.response.complete("{\"url\":\"/fresh-a\",\"attempt_id\":\"fresh-a\"}");
            returned.get(5, TimeUnit.SECONDS);
            assertEquals("fresh-a", streams.attemptId("a"));
        }
    }

    @Test
    public void aSourceResponseAfterRetirementCannotRepopulateTheCache() throws Exception {
        try (Fixture f = new Fixture()) {
            StreamResolver streams = new StreamResolver(new ApiClient(f.store, ServerReachabilityTest.reachable()), f.store,
                new OfflineCatalog(RuntimeEnvironment.getApplication()), f.worker);
            CompletableFuture<DataSpec> old = CompletableFuture.supplyAsync(() -> resolve(streams, new DataSpec(StreamResolver.trackUri("a"))));
            Request pending = f.next();
            streams.retire("a").run();
            pending.response.complete("{\"url\":\"/old-a\",\"attempt_id\":\"old-a\"}");
            org.junit.Assert.assertThrows(java.util.concurrent.ExecutionException.class, () -> old.get(5, TimeUnit.SECONDS));
            assertEquals("", streams.attemptId("a"));
        }
    }

    private static DataSpec resolve(StreamResolver streams, DataSpec source) {
        try {
            return streams.resolveDataSpec(source);
        } catch (java.io.IOException error) {
            throw new RuntimeException(error);
        }
    }

    @Test
    public void stoppingAnOpeningSourceWaitsForItsAttemptAndKeepsItsRequestedPosition() throws Exception {
        try (Fixture f = new Fixture()) {
            StreamResolver streams = new StreamResolver(new ApiClient(f.store, ServerReachabilityTest.reachable()), f.store,
                new OfflineCatalog(RuntimeEnvironment.getApplication()), f.worker);
            MatineeMediaService service = new MatineeMediaService();
            ReflectionHelpers.setField(service, "streams", streams);
            ReflectionHelpers.setField(service, "progress", f.reporter);
            ReflectionHelpers.setField(service, "store", f.store);
            ReflectionHelpers.setField(service, "executor", f.worker);
            CompletableFuture<DataSpec> old = CompletableFuture.supplyAsync(() -> resolve(streams, new DataSpec(StreamResolver.trackUri("a"))));
            Request mint = f.next();
            ReflectionHelpers.callInstanceMethod(service, "stopTrack",
                ReflectionHelpers.ClassParameter.from(Track.class, track("a")),
                ReflectionHelpers.ClassParameter.from(long.class, 600_000L),
                ReflectionHelpers.ClassParameter.from(boolean.class, false));
            CompletableFuture<DataSpec> incoming = CompletableFuture.supplyAsync(() -> resolve(streams, new DataSpec(StreamResolver.trackUri("b"))));
            mint.response.complete("{\"url\":\"/a\",\"attempt_id\":\"pending-a\"}");
            org.junit.Assert.assertThrows(java.util.concurrent.ExecutionException.class, () -> old.get(5, TimeUnit.SECONDS));
            shadowOf(Looper.getMainLooper()).idle();
            Request stopped = f.next();
            assertEquals("a", stopped.body.getString("media_file_id"));
            assertEquals("pending-a", stopped.body.getString("attempt_id"));
            assertEquals(600, stopped.body.getDouble("current_time_seconds"), 0);
            assertTrue(stopped.body.getBoolean("stopped"));
            assertFalse(incoming.isDone());
            stopped.response.complete("{}");
            Request next = f.next();
            assertEquals("b", next.body.getString("media_file_id"));
            next.response.complete("{\"url\":\"/b\",\"attempt_id\":\"b\"}");
            incoming.get(5, TimeUnit.SECONDS);
        }
    }

    @Test
    public void aFailedCarSearchReturnsAnErrorInsteadOfReportingZeroResults() throws Exception {
        try (Fixture f = new Fixture()) {
            MatineeMediaService service = new MatineeMediaService();
            ReflectionHelpers.setField(service, "browseExecutor", f.worker);
            ServerReachability reachability = ServerReachabilityTest.reachable();
            ReflectionHelpers.setField(service, "browseTree", new BrowseTree(RuntimeEnvironment.getApplication(), f.store,
                new ApiClient(f.store, reachability), reachability, new OfflineCatalog(RuntimeEnvironment.getApplication()),
                new PositionMemory(new MemoryPreferences().prefs)));
            var constructor = Class.forName(MatineeMediaService.class.getName() + "$LibraryCallback").getDeclaredConstructor(MatineeMediaService.class);
            constructor.setAccessible(true);
            MediaLibrarySession.Callback callback = (MediaLibrarySession.Callback) constructor.newInstance(service);
            var result = callback.onSearch(null, null, "book", null);
            Request request = f.next();
            request.status = 503;
            request.response.complete("{\"error\":\"Offline\"}");
            assertEquals(SessionError.ERROR_IO, result.get(5, TimeUnit.SECONDS).resultCode);
        }
    }

    @Test
    public void aNewSourceWaitsForTheOutgoingStopReport() throws Exception {
        try (Fixture f = new Fixture()) {
            StreamResolver streams = new StreamResolver(new ApiClient(f.store, ServerReachabilityTest.reachable()), f.store,
                new OfflineCatalog(RuntimeEnvironment.getApplication()), f.worker);
            CompletableFuture<Void> stopped = new CompletableFuture<>();
            streams.waitForStop(stopped);
            CountDownLatch started = new CountDownLatch(1);
            CompletableFuture<DataSpec> incoming = CompletableFuture.supplyAsync(() -> {
                started.countDown();
                return resolve(streams, new DataSpec(StreamResolver.trackUri("b")));
            });
            assertTrue(started.await(5, TimeUnit.SECONDS));
            assertEquals(null, f.requests.poll(100, TimeUnit.MILLISECONDS));
            stopped.complete(null);
            Request request = f.next();
            request.response.complete("{\"url\":\"/b\",\"attempt_id\":\"b\"}");
            incoming.get(5, TimeUnit.SECONDS);
        }
    }
}
