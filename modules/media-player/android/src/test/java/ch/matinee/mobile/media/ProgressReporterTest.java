// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for progress reports. The interval has to match lib/playbackProgress.ts

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, manifest = Config.NONE)
public class ProgressReporterTest {

    private static final long NOW = 1_800_000_000_000L;
    private static final String URL = "https://media.example/api/playback/state";
    private static final String MATINEE_ERROR = "{\"error\":\"Media file not found\"}";

    private static final class Unreachable implements AutoCloseable {
        final ExecutorService worker = Executors.newSingleThreadExecutor();
        final SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        final ProgressQueue queue = new ProgressQueue(new MemoryPreferences().prefs);
        final MemoryPreferences remembered = new MemoryPreferences();
        final PositionMemory positions = new PositionMemory(remembered.prefs);
        final ProgressReporter reporter;

        Unreachable() throws IOException {
            int port;
            try (ServerSocket closed = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
                port = closed.getLocalPort();
            }
            store.putContext("http://127.0.0.1:" + port, "listener", "mtk_test", "phone", null, null);
            reporter = new ProgressReporter(new ApiClient(store, ServerReachabilityTest.reachable()), store, worker, queue, positions, (file, reason) -> {}, file -> "",
                (track, position, watched) -> {});
        }

        String scope() {
            return store.credentials().scope();
        }

        PositionMemory.Position book(String albumId) {
            return positions.read(scope(), albumId);
        }

        @Override
        public void close() throws Exception {
            worker.shutdown();
            worker.awaitTermination(5, TimeUnit.SECONDS);
        }
    }

    private static Track track(String fileId, String mediaType, String albumId) throws JSONException {
        return Track.fromWeb(new JSONObject().put("mediaFileId", fileId).put("mediaType", mediaType).put("albumId", albumId));
    }

    @Test
    public void aBookPositionIsRememberedWhenTheServerCannotBeReached() throws Exception {
        try (Unreachable u = new Unreachable()) {
            long before = System.currentTimeMillis();
            u.reporter.save(track("chapter-3", "audiobook", "book"), 754.5, true, false, true);
            u.worker.submit(() -> {}).get(5, TimeUnit.SECONDS);
            assertTrue(new JSONObject(u.queue.snapshot(u.scope())).has("chapter-3"));
            PositionMemory.Position position = u.book("book");
            assertEquals("chapter-3", position.mediaFileId);
            assertEquals(754.5, position.positionSeconds, 0);
            assertFalse(position.watched);
            assertTrue(position.at >= before && position.at <= System.currentTimeMillis());
        }
    }

    @Test
    public void musicLeavesNoRememberedPosition() throws Exception {
        try (Unreachable u = new Unreachable()) {
            u.reporter.save(track("song", "music", "album"), 120, true, false, true);
            u.reporter.save(track("chapter-1", "audiobook", "book"), 60, true, false, true);
            assertNull(u.book("album"));
            assertEquals("chapter-1", u.book("book").mediaFileId);
        }
    }

    @Test
    public void aBookWithoutAnAlbumLeavesNoRememberedPosition() throws Exception {
        try (Unreachable u = new Unreachable()) {
            u.reporter.save(track("loose-chapter", "audiobook", ""), 60, true, false, true);
            assertTrue(u.remembered.values.isEmpty());
            u.reporter.save(track("chapter-1", "audiobook", "book"), 60, true, false, true);
            assertEquals("chapter-1", u.book("book").mediaFileId);
        }
    }

    @Test
    public void aReportTheThrottleDropsIsNotRemembered() throws Exception {
        try (Unreachable u = new Unreachable()) {
            Track chapter = track("chapter-1", "audiobook", "book");
            u.reporter.save(chapter, 60, false, false, false);
            u.reporter.save(chapter, 61, false, false, false);
            assertEquals(60, u.book("book").positionSeconds, 0);
        }
    }

    @Test
    public void aTeardownAtZeroKeepsTheRememberedPosition() throws Exception {
        try (Unreachable u = new Unreachable()) {
            Track chapter = track("chapter-1", "audiobook", "book");
            u.reporter.save(chapter, 600, true, false, true);
            u.reporter.save(chapter, 0, true, true, true);
            assertEquals(600, u.book("book").positionSeconds, 0);
        }
    }

    @Test
    public void musicReportsEveryEightSeconds() {
        assertFalse(ProgressReporter.shouldSend("music", NOW - 3000, NOW, false));
        assertTrue(ProgressReporter.shouldSend("music", NOW - 8000, NOW, false));
    }

    @Test
    public void audiobooksReportFourTimesAsOften() {
        assertTrue(ProgressReporter.shouldSend("audiobook", NOW - 3000, NOW, false));
        assertFalse(ProgressReporter.shouldSend("audiobook", NOW - 1000, NOW, false));
    }

    @Test
    public void playPauseAndTeardownAlwaysReport() {
        assertTrue(ProgressReporter.shouldSend("music", NOW, NOW, true));
    }

    @Test
    public void aPlainReportForARetiredFileIsDropped() {
        assertTrue(ProgressReporter.retiredReportDropped(false, "file-1", "file-1"));
    }

    @Test
    public void aStoppedReportPassesRetiredOrNot() {
        assertFalse(ProgressReporter.retiredReportDropped(true, "file-1", "file-1"));
        assertFalse(ProgressReporter.retiredReportDropped(true, "file-1", null));
    }

    @Test
    public void otherFilesAreUnaffectedByTheRetiredMark() {
        assertFalse(ProgressReporter.retiredReportDropped(false, "file-2", "file-1"));
    }

    // Deleted files answer 404 forever, so keeping the entry would hold every later position back for thirty days
    @Test
    public void anEntryTheServerKeepsRefusingIsDropped() {
        for (int status : new int[] {400, 403, 404, 410, 422}) {
            assertTrue("HTTP " + status, ProgressReporter.refusedForGood(new MediaHttp.HttpException(status, URL, MATINEE_ERROR)));
        }
    }

    @Test
    public void anExpiredTokenTimeoutOrRateLimitKeepsTheEntry() {
        for (int status : new int[] {401, 408, 429, 500, 503}) {
            assertFalse("HTTP " + status, ProgressReporter.refusedForGood(new MediaHttp.HttpException(status, URL, MATINEE_ERROR)));
        }
        assertFalse(ProgressReporter.refusedForGood(new IOException("Connection reset")));
    }

    // Proxies answer 404 with their own page while the server is down, and the queued positions must outlive that
    @Test
    public void aProxyErrorPageKeepsTheEntry() {
        String page = MediaHttp.jsonBody("text/html; charset=utf-8", "<html><body>404 Not Found</body></html>");
        assertFalse(ProgressReporter.refusedForGood(new MediaHttp.HttpException(404, URL, page)));
        assertFalse(ProgressReporter.refusedForGood(new MediaHttp.HttpException(404, URL, "")));
    }
}
