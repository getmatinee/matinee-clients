// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Download end, auth retry, failure reason and original-transfer rules, which the iOS engine has to match

package ch.matinee.mobile.downloads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import ch.matinee.mobile.media.MediaHttp;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.util.Arrays;
import java.util.Collections;
import org.json.JSONException;
import org.junit.Test;

public class DownloadCoreTest {

    private static final String MATINEE_ERROR = "{\"error\":\"Media not found\"}";

    @Test
    public void onlyTheNextRenderIsPreparedWhileAFileTransfers() {
        DownloadJob original = new DownloadJob();
        original.id = "original";
        original.needsPolling = false;
        DownloadJob cancelled = new DownloadJob();
        cancelled.id = "cancelled";
        cancelled.needsPolling = true;
        cancelled.prepareUrl = "https://host.test/api/downloads/prepare";
        cancelled.cancelRequested = true;
        DownloadJob next = new DownloadJob();
        next.id = "next";
        next.needsPolling = true;
        next.prepareUrl = "https://host.test/api/downloads/prepare";
        DownloadJob later = new DownloadJob();
        later.id = "later";
        later.needsPolling = true;
        later.prepareUrl = "https://host.test/api/downloads/prepare";
        java.util.List<DownloadJob> targets =
            DownloadCore.prepareAheadTargets(java.util.Arrays.asList(original, cancelled, next, later));
        assertEquals(1, targets.size());
        assertEquals("next", targets.get(0).id);
    }

    @Test
    public void aRetryOfTheSameDownloadKeepsItsPartFile() {
        DownloadJob interrupted = new DownloadJob();
        interrupted.downloadUrl = "https://host.test/api/media-files/f1/download?max_height=720";
        interrupted.validator = "Tue, 10 Nov 2026 10:00:00 GMT";
        DownloadJob retry = new DownloadJob();
        retry.downloadUrl = interrupted.downloadUrl;
        assertEquals(interrupted.validator, DownloadCore.carriedValidator(interrupted, retry));
        assertEquals(4096, DownloadCore.resumeOffset(4096, DownloadCore.carriedValidator(interrupted, retry)));
    }

    @Test
    public void anotherQualityStartsAgainFromTheFirstByte() {
        DownloadJob interrupted = new DownloadJob();
        interrupted.downloadUrl = "https://host.test/api/media-files/f1/download?max_height=720";
        interrupted.validator = "Tue, 10 Nov 2026 10:00:00 GMT";
        DownloadJob retry = new DownloadJob();
        retry.downloadUrl = "https://host.test/api/media-files/f1/download?max_height=480";
        assertEquals("", DownloadCore.carriedValidator(interrupted, retry));
        assertEquals(0, DownloadCore.resumeOffset(4096, DownloadCore.carriedValidator(interrupted, retry)));
    }

    @Test
    public void anExpiredTokenAndThrottlingAreRetriedLater() {
        for (int code : new int[] {401, 408, 429}) {
            assertFalse("HTTP " + code, MediaHttp.rejectedForGood(code, MATINEE_ERROR));
        }
    }

    @Test
    public void otherClientErrorsEndTheJob() {
        for (int code : new int[] {400, 403, 404, 409, 410, 422}) {
            assertTrue("HTTP " + code, MediaHttp.rejectedForGood(code, MATINEE_ERROR));
        }
        assertFalse(MediaHttp.rejectedForGood(200, MATINEE_ERROR));
        assertFalse(MediaHttp.rejectedForGood(503, MATINEE_ERROR));
    }

    // Reverse proxies in front of a stopped server answer 404 with their own page, and that must not end a download for good
    @Test
    public void aProxyErrorPageKeepsTheJobRetryable() {
        assertFalse(MediaHttp.rejectedForGood(404, MediaHttp.jsonBody("text/html", "<html>404 Not Found</html>")));
        assertFalse(MediaHttp.rejectedForGood(404, MediaHttp.jsonBody(null, MATINEE_ERROR)));
        assertFalse(MediaHttp.rejectedForGood(404, MediaHttp.jsonBody("application/json", "{\"message\":\"no route\"}")));
        assertTrue(MediaHttp.rejectedForGood(404, MediaHttp.jsonBody("application/json; charset=utf-8", MATINEE_ERROR)));
    }

    @Test
    public void everyFailureCarriesTheReasonTheAppShows() {
        assertEquals(DownloadJob.REASON_STORAGE_FULL, DownloadCore.failureReason(new DownloadCore.StorageFullException("full")));
        assertEquals(DownloadJob.REASON_NETWORK, DownloadCore.failureReason(new IOException("Connection reset")));
        assertEquals(DownloadJob.REASON_NETWORK, DownloadCore.failureReason(new DownloadCore.NetworkLostException("offline")));
        assertEquals(DownloadJob.REASON_AUTH, DownloadCore.failureReason(new DownloadCore.AuthFailedException("401")));
        assertEquals(DownloadJob.REASON_SERVER,
            DownloadCore.failureReason(new DownloadCore.ServerException("HTTP 502", DownloadJob.REASON_SERVER)));
        assertEquals(DownloadJob.REASON_SERVER,
            DownloadCore.failureReason(new DownloadCore.NonRetryableException("HTTP 404", DownloadJob.REASON_SERVER)));
        assertEquals(DownloadJob.REASON_RENDER_FAILED,
            DownloadCore.failureReason(new DownloadCore.NonRetryableException("render failed", DownloadJob.REASON_RENDER_FAILED)));
        assertEquals(DownloadJob.REASON_SERVER, DownloadCore.failureReason(new JSONException("not json")));
        assertEquals(DownloadJob.REASON_INTERRUPTED, DownloadCore.failureReason(new IllegalStateException("odd")));
        assertEquals("metered", DownloadCore.failureReason(new DownloadCore.MeteredException("Waiting for Wi-Fi")));
    }

    // Servers that answered get retried by the app, and only a lost or a ruled out network waits for the next network on its own
    @Test
    public void onlyALostOrAMeteredNetworkWaitsForTheNetwork() {
        assertTrue(DownloadCore.parksForNetwork(DownloadJob.REASON_NETWORK));
        assertTrue(DownloadCore.parksForNetwork(DownloadJob.REASON_METERED));
        for (String reason : new String[] {DownloadJob.REASON_SERVER, DownloadJob.REASON_AUTH, DownloadJob.REASON_STORAGE_FULL,
            DownloadJob.REASON_RENDER_FAILED, DownloadJob.REASON_INTERRUPTED, null}) {
            assertFalse(String.valueOf(reason), DownloadCore.parksForNetwork(reason));
        }
    }

    @Test
    public void withWifiOnlyAMeteredNetworkCountsAsNoNetwork() {
        assertTrue(DownloadCore.allowed(true, true, true));
        assertFalse(DownloadCore.allowed(true, false, true));
        assertFalse(DownloadCore.allowed(false, true, true));
    }

    @Test
    public void withoutWifiOnlyEveryNetworkWithInternetCounts() {
        assertTrue(DownloadCore.allowed(true, true, false));
        assertTrue(DownloadCore.allowed(true, false, false));
        assertFalse(DownloadCore.allowed(false, true, false));
    }

    @Test
    public void queuedJobsParkWithTheOneThatLostTheNetwork() {
        DownloadJob queued = new DownloadJob();
        queued.state = DownloadJob.STATE_QUEUED;
        DownloadJob alreadyParked = new DownloadJob();
        alreadyParked.state = DownloadJob.STATE_DEFERRED;
        DownloadJob cancelled = new DownloadJob();
        cancelled.state = DownloadJob.STATE_CANCELLED;
        assertEquals(Collections.singletonList(queued), DownloadCore.parksAlongside(Arrays.asList(queued, alreadyParked, cancelled)));
    }

    @Test
    public void aDownloadLargerThanTheFreeSpaceIsStorageFull() {
        assertTrue(DownloadCore.outOfSpace(1_000, 1_001));
        assertFalse(DownloadCore.outOfSpace(1_001, 1_001));
        assertFalse("an unknown size", DownloadCore.outOfSpace(0, 0));
        assertFalse("an unknown size", DownloadCore.outOfSpace(0, -1));
    }

    @Test
    public void enospcIsRecognisedWhereverItSits() {
        assertTrue(DownloadCore.noSpaceLeft(new IOException("write failed: ENOSPC (No space left on device)")));
        assertTrue(DownloadCore.noSpaceLeft(new IOException("write failed", new IOException("No space left on device"))));
        assertFalse(DownloadCore.noSpaceLeft(new IOException("Connection reset by peer")));
        assertFalse(DownloadCore.noSpaceLeft(new IOException()));
    }

    @Test
    public void aDiskErrorIsNeitherStorageFullNorANetworkFailure() {
        long plenty = 10L * 1024 * 1024 * 1024;
        assertNull(DownloadCore.writeFailureReason(new IOException("write failed: EIO (I/O error)"), plenty, 1_000));
        assertNull(DownloadCore.writeFailureReason(new FileNotFoundException("open failed: EROFS (Read-only file system)"), plenty, 1_000));
        assertEquals(DownloadJob.REASON_STORAGE_FULL,
            DownloadCore.writeFailureReason(new IOException("write failed: ENOSPC (No space left on device)"), plenty, 1_000));
        assertEquals(DownloadJob.REASON_STORAGE_FULL, DownloadCore.writeFailureReason(new IOException("write failed"), 999, 1_000));
        Exception disk = new DownloadCore.StorageErrorException("Could not write the download to storage");
        assertFalse("retried as a dropped connection", disk instanceof IOException);
        assertTrue("goes back to the app", disk instanceof DownloadCore.NonRetryableException);
        assertNull(DownloadCore.failureReason(disk));
        assertFalse(DownloadCore.parksForNetwork(DownloadCore.failureReason(disk)));
    }

    // The render wait is four hours, and a server out of reach must park long before that like a broken transfer does
    @Test
    public void aServerOutOfReachWhilePreparingParksWithinMinutes() {
        assertFalse(DownloadCore.pollGivesUpOnServer(0));
        assertFalse(DownloadCore.pollGivesUpOnServer(DownloadCore.UNREACHABLE_MAX_MS - 1));
        assertTrue(DownloadCore.pollGivesUpOnServer(DownloadCore.UNREACHABLE_MAX_MS));
        assertTrue(DownloadCore.UNREACHABLE_MAX_MS <= 2 * 60_000);
        for (IOException e : new IOException[] {new ConnectException("connect timed out"), new SocketTimeoutException("timeout")}) {
            assertEquals(DownloadJob.REASON_NETWORK, DownloadCore.failureReason(e));
            assertTrue(DownloadCore.parksForNetwork(DownloadCore.failureReason(e)));
        }
    }

    // The poll runs its unreachable timer on every failure that is not a ServerException
    @Test
    public void aProxyWithoutItsServerCountsAsOutOfReachWhileABusyServerDoesNot() {
        String busy = MediaHttp.jsonBody("application/json", "{\"error\":\"Server is busy\",\"code\":\"player.serverBusy\"}");
        String page = MediaHttp.jsonBody("text/html", "<html>502 Bad Gateway</html>");
        for (int code : new int[] {502, 503, 504}) {
            IOException down = DownloadCore.unexpectedAnswer(code, page, "HTTP " + code);
            assertFalse("HTTP " + code, down instanceof DownloadCore.ServerException);
            assertEquals(DownloadJob.REASON_NETWORK, DownloadCore.failureReason(down));
        }
        assertTrue(DownloadCore.unexpectedAnswer(503, busy, "busy") instanceof DownloadCore.ServerException);
        assertTrue(DownloadCore.unexpectedAnswer(500, page, "broken") instanceof DownloadCore.ServerException);
    }

    // Headers never reach the disk, so a job restored after process death cannot restart before the app supplies them
    @Test
    public void onlyAParkedJobWithHeadersWatchesTheNetwork() {
        DownloadJob parked = new DownloadJob();
        parked.state = DownloadJob.STATE_DEFERRED;
        parked.headers.put("Authorization", "Bearer mtk_token");
        DownloadJob restored = new DownloadJob();
        restored.state = DownloadJob.STATE_DEFERRED;
        DownloadJob failed = new DownloadJob();
        failed.state = DownloadJob.STATE_FAILED;
        failed.headers.put("Authorization", "Bearer mtk_token");
        assertTrue(DownloadCore.watchesNetwork(Arrays.asList(restored, parked), false));
        assertFalse(DownloadCore.watchesNetwork(Arrays.asList(restored, failed), false));
        assertFalse(DownloadCore.watchesNetwork(Collections.<DownloadJob>emptyList(), false));
    }

    // Android 15 kills an app that starts a dataSync service again before the user brought it to the foreground
    @Test
    public void nothingWatchesTheNetworkOnceTheDataSyncBudgetIsSpent() {
        DownloadJob parked = new DownloadJob();
        parked.state = DownloadJob.STATE_DEFERRED;
        parked.headers.put("Authorization", "Bearer mtk_token");
        assertFalse(DownloadCore.watchesNetwork(Collections.singletonList(parked), true));
    }

    @Test
    public void theReasonSurvivesProcessDeath() throws JSONException {
        DownloadJob job = new DownloadJob();
        job.id = "f1";
        job.mediaId = "m1";
        job.downloadUrl = "https://host.test/api/media-files/f1/download";
        job.destDir = "/data/media";
        job.reason = DownloadJob.REASON_STORAGE_FULL;
        assertEquals(DownloadJob.REASON_STORAGE_FULL, DownloadJob.fromJson(job.toJson()).reason);
        job.reason = null;
        assertFalse(job.toJson().has("reason"));
        assertEquals(null, DownloadJob.fromJson(job.toJson()).reason);
    }

    @Test
    public void onlyAnUnauthorizedAnswerCountsAsAnAuthFailure() {
        assertTrue(DownloadCore.authFailure(401));
        for (int code : new int[] {403, 404, 429, 500}) {
            assertFalse("HTTP " + code, DownloadCore.authFailure(code));
        }
    }

    // Without a bound the poll leg retries an expired token for four hours under a wake lock
    @Test
    public void repeatedAuthFailuresEndTheJobInsteadOfPolling() {
        assertFalse(DownloadCore.authRetryExhausted(1));
        assertTrue(DownloadCore.authRetryExhausted(DownloadCore.AUTH_ATTEMPT_LIMIT));
        assertTrue(DownloadCore.authRetryExhausted(DownloadCore.AUTH_ATTEMPT_LIMIT + 1));
        assertTrue("a bound of " + DownloadCore.AUTH_ATTEMPT_LIMIT + " attempts is not a bound",
            DownloadCore.AUTH_ATTEMPT_LIMIT <= 3);
    }

    @Test
    public void aFileWithoutARenderIsTransferredAsItIs() {
        assertTrue(DownloadCore.transfersOriginal("none", null));
        assertTrue(DownloadCore.transfersOriginal("none", ""));
        assertFalse(DownloadCore.transfersOriginal("none", "https://server.test/api/downloads/prepare"));
        assertFalse(DownloadCore.transfersOriginal("processing", null));
        assertFalse(DownloadCore.transfersOriginal("failed", ""));
    }

    // Without a validator a part file could be spliced onto a render the server replaced
    @Test
    public void aPartFileIsOnlyExtendedUnderAValidator() {
        assertEquals(0, DownloadCore.resumeOffset(4096, ""));
        assertEquals(0, DownloadCore.resumeOffset(4096, null));
        assertEquals(4096, DownloadCore.resumeOffset(4096, "Mon, 21 Sep 2026 10:00:00 GMT"));
    }

    @Test
    public void aStrongETagWinsOverTheDateAndAWeakOneIsNotAValidator() {
        assertEquals("\"abc\"", DownloadCore.validatorOf("\"abc\"", "Mon, 21 Sep 2026 10:00:00 GMT"));
        assertEquals("Mon, 21 Sep 2026 10:00:00 GMT", DownloadCore.validatorOf("W/\"abc\"", "Mon, 21 Sep 2026 10:00:00 GMT"));
        assertEquals("", DownloadCore.validatorOf(null, null));
    }
}
