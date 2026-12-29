// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Idle notification rules, where "Downloads finished" may only appear when nothing was left behind

package ch.matinee.mobile.downloads;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.SharedPreferences;
import java.lang.reflect.Proxy;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class DownloadServiceTest {

    private static SharedPreferences strings(Map<String, String> values) {
        return (SharedPreferences) Proxy.newProxyInstance(
            SharedPreferences.class.getClassLoader(), new Class<?>[] {SharedPreferences.class}, (proxy, method, args) -> {
                if (method.getName().equals("getString")) return values.getOrDefault(args[0], (String) args[1]);
                throw new UnsupportedOperationException(method.getName());
            });
    }

    private static List<String> run(String... states) {
        return Arrays.asList(states);
    }

    private static DownloadJob job(String id, String state, String reason) {
        DownloadJob job = new DownloadJob();
        job.id = id;
        job.state = state;
        job.reason = reason;
        return job;
    }

    @Test
    public void everyJobDoneCountsAsFinished() {
        assertArrayEquals(new int[] {2, 0}, DownloadService.idleOutcome(run(DownloadJob.STATE_COMPLETED, DownloadJob.STATE_COMPLETED)));
    }

    @Test
    public void failedAndParkedJobsCountAsUnfinished() {
        assertArrayEquals(new int[] {1, 2}, DownloadService.idleOutcome(
            run(DownloadJob.STATE_COMPLETED, DownloadJob.STATE_FAILED, DownloadJob.STATE_DEFERRED)));
    }

    // Cancelling is the user's own choice and never reads as a download that could not finish
    @Test
    public void aCancelledJobCountsAsNeither() {
        assertArrayEquals(new int[] {0, 0}, DownloadService.idleOutcome(run(DownloadJob.STATE_CANCELLED)));
    }

    // The app takes a failed job over at once, so the closing notification counts the run and not what is still listed
    @Test
    public void aFailureTheAppAlreadyTookOverStillBlocksFinished() {
        Map<String, String> outcome = new HashMap<>();
        DownloadCore.recordOutcome(outcome, job("a", DownloadJob.STATE_COMPLETED, null));
        DownloadCore.recordOutcome(outcome, job("b", DownloadJob.STATE_FAILED, null));
        assertArrayEquals(new int[] {1, 1}, DownloadService.idleOutcome(outcome.values()));
    }

    @Test
    public void aParkedJobThatResumedAndFinishedCountsAsFinished() {
        Map<String, String> outcome = new HashMap<>();
        DownloadCore.recordOutcome(outcome, job("a", DownloadJob.STATE_DEFERRED, null));
        DownloadCore.recordOutcome(outcome, job("a", DownloadJob.STATE_COMPLETED, null));
        assertArrayEquals(new int[] {1, 0}, DownloadService.idleOutcome(outcome.values()));
    }

    // The setting holds the job back, so a run that ends waiting for Wi-Fi reports no failure, while a lost network still counts
    @Test
    public void aJobWaitingForWifiIsNoFailure() {
        Map<String, String> outcome = new HashMap<>();
        DownloadCore.recordOutcome(outcome, job("a", DownloadJob.STATE_DEFERRED, DownloadJob.REASON_METERED));
        DownloadCore.recordOutcome(outcome, job("poster", DownloadJob.STATE_DEFERRED, DownloadJob.REASON_METERED));
        assertArrayEquals(new int[] {0, 0}, DownloadService.idleOutcome(outcome.values()));
        DownloadCore.recordOutcome(outcome, job("b", DownloadJob.STATE_DEFERRED, DownloadJob.REASON_NETWORK));
        assertArrayEquals(new int[] {0, 1}, DownloadService.idleOutcome(outcome.values()));
    }

    @Test
    public void aJobCancelledAfterFailingLeavesTheRun() {
        Map<String, String> outcome = new HashMap<>();
        DownloadCore.recordOutcome(outcome, job("a", DownloadJob.STATE_FAILED, null));
        DownloadCore.recordOutcome(outcome, job("a", DownloadJob.STATE_CANCELLED, null));
        assertArrayEquals(new int[] {0, 0}, DownloadService.idleOutcome(outcome.values()));
    }

    // Android 15 counts the waiting time against the six hour dataSync budget, so the hold ends on its own
    @Test
    public void theNetworkHoldEndsAfterItsLimit() {
        assertTrue("no hold yet", DownloadService.holdsForNetwork(0, 5_000_000));
        assertTrue(DownloadService.holdsForNetwork(1_000, 1_000 + DownloadService.HOLD_MAX_MS - 1));
        assertFalse(DownloadService.holdsForNetwork(1_000, 1_000 + DownloadService.HOLD_MAX_MS));
    }

    @Test
    public void theIncompleteBodyNamesHowManyDidNotFinish() {
        SharedPreferences english = strings(new HashMap<>());
        assertEquals("1 download could not finish.", DownloadService.incompleteBody(english, 1));
        assertEquals("3 downloads could not finish.", DownloadService.incompleteBody(english, 3));
    }

    @Test
    public void theIncompleteBodyUsesTheSyncedTranslation() {
        Map<String, String> german = new HashMap<>();
        german.put("incompleteBody", "{count} Downloads konnten nicht abgeschlossen werden.");
        assertEquals("4 Downloads konnten nicht abgeschlossen werden.", DownloadService.incompleteBody(strings(german), 4));
    }

    // The user asked for no poster, so one that waits for the network is no unfinished download
    @Test
    public void artworkNeverCountsInTheRun() {
        Map<String, String> outcome = new HashMap<>();
        DownloadJob poster = job("poster", DownloadJob.STATE_DEFERRED, DownloadJob.REASON_NETWORK);
        poster.artwork = true;
        DownloadJob still = job("still", DownloadJob.STATE_FAILED, null);
        still.artwork = true;
        DownloadJob backdrop = job("backdrop", DownloadJob.STATE_COMPLETED, null);
        backdrop.artwork = true;
        DownloadCore.recordOutcome(outcome, job("film", DownloadJob.STATE_COMPLETED, null));
        DownloadCore.recordOutcome(outcome, poster);
        DownloadCore.recordOutcome(outcome, still);
        DownloadCore.recordOutcome(outcome, backdrop);
        assertArrayEquals(new int[] {1, 0}, DownloadService.idleOutcome(outcome.values()));
    }

    @Test
    public void theArtworkMarkSurvivesARestart() throws Exception {
        DownloadJob poster = job("poster", DownloadJob.STATE_DEFERRED, DownloadJob.REASON_NETWORK);
        poster.mediaId = "m";
        poster.downloadUrl = "https://server.test/poster.jpg";
        poster.destDir = "/art";
        poster.artwork = true;
        assertTrue(DownloadJob.fromJson(poster.toJson()).artwork);
    }
}
