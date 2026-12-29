// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The offline queue's wire shape matches the batch endpoint and lib/offline/progressQueue.ts, and pruning never loses or double-sends a position

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.List;
import java.time.Instant;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class ProgressQueueTest {

    @Test
    public void theUnscopedQueueOfEarlierVersionsIsDroppedOnFirstLoad() {
        MemoryPreferences memory = new MemoryPreferences();
        memory.prefs.edit().putString("entries", "{\"file-1\":{}}").putString("entries:scope", "{}").apply();
        new ProgressQueue(memory.prefs);
        assertEquals(false, memory.prefs.contains("entries"));
        assertEquals(true, memory.prefs.contains("entries:scope"));
    }

    @Test
    public void largeQueuesUseBatchesOfAtMost200Entries() throws JSONException {
        String document = "{}";
        for (int i = 0; i < 450; i++) {
            document = ProgressQueue.put(document, "file-" + i, i, false, false, "", "2026-08-07T10:00:00.000Z");
        }
        List<String> batches = ProgressQueue.batches(document);
        assertEquals(3, batches.size());
        int[] sizes = {200, 200, 50};
        for (int i = 0; i < batches.size(); i++) {
            assertEquals(sizes[i], new JSONObject(ProgressQueue.batchBody(batches.get(i))).getJSONArray("entries").length());
            document = ProgressQueue.prune(document, batches.get(i));
        }
        assertEquals("{}", document);
        assertEquals(0, ProgressQueue.batches("{}").size());
    }

    // Same fallback as lib/offline/progressQueueCore.ts, so the newest position is what the server keeps
    @Test
    public void aRefusedBatchIsReplayedOldestEntryFirst() throws JSONException {
        String document = ProgressQueue.put("{}", "file-2", 20, false, false, "", "2026-08-07T10:00:02.000Z");
        document = ProgressQueue.put(document, "file-1", 10, false, false, "", "2026-08-07T10:00:01.000Z");
        List<String> singles = ProgressQueue.singles(document);
        assertEquals(2, singles.size());
        assertEquals(1, new JSONObject(singles.get(0)).length());
        assertEquals("file-1", new JSONObject(ProgressQueue.entryBody(singles.get(0))).getString("media_file_id"));
        assertEquals("file-2", new JSONObject(ProgressQueue.entryBody(singles.get(1))).getString("media_file_id"));
        String remaining = ProgressQueue.prune(document, singles.get(0));
        assertEquals(1, new JSONObject(remaining).length());
        assertEquals(true, new JSONObject(remaining).has("file-2"));
        assertEquals(0, ProgressQueue.singles("{}").size());
        assertNull(ProgressQueue.entryBody("{}"));
    }

    // The single-entry body is the entry itself, the same shape PUT /api/playback/state takes
    @Test
    public void aSingleEntryCarriesTheReportFields() throws JSONException {
        String document = ProgressQueue.put("{}", "file-1", 42.5, true, true, "", "2026-08-07T10:00:00.000Z");
        JSONObject entry = new JSONObject(ProgressQueue.entryBody(ProgressQueue.singles(document).get(0)));
        assertEquals("file-1", entry.getString("media_file_id"));
        assertEquals(42.5, entry.getDouble("current_time_seconds"), 0.0001);
        assertEquals(true, entry.getBoolean("watched"));
        assertEquals(true, entry.getBoolean("paused"));
        assertEquals("2026-08-07T10:00:00.000Z", entry.getString("client_timestamp"));
    }

    @Test
    public void entriesCarryTheBatchEndpointFields() throws JSONException {
        String document = ProgressQueue.put("{}", "file-1", 42.5, false, true, "", "2026-08-07T10:00:00.000Z");
        String body = ProgressQueue.batchBody(document);
        JSONObject entry = new JSONObject(body).getJSONArray("entries").getJSONObject(0);
        assertEquals("file-1", entry.getString("media_file_id"));
        assertEquals(42.5, entry.getDouble("current_time_seconds"), 0.0001);
        assertEquals(false, entry.getBoolean("watched"));
        assertEquals(true, entry.getBoolean("paused"));
        assertEquals("2026-08-07T10:00:00.000Z", entry.getString("client_timestamp"));
    }

    // Reports kept for days still name their playback, so the server can tell them from the one that replaced it
    @Test
    public void anEntryKeepsTheAttemptItWasRecordedUnder() throws JSONException {
        String document = ProgressQueue.put("{}", "film", 10, false, true, "attempt-1", "2026-08-07T10:00:00.000Z");
        document = ProgressQueue.put(document, "sequel", 5, false, true, "attempt-2", "2026-08-07T10:00:05.000Z");
        JSONObject doc = new JSONObject(document);
        assertEquals("attempt-1", doc.getJSONObject("film").getString("attempt_id"));
        assertEquals("attempt-2", doc.getJSONObject("sequel").getString("attempt_id"));
    }

    // Downloaded files play without a stream session, and the server still applies a report naming no attempt
    @Test
    public void anEntryWithoutAnAttemptCarriesNoField() throws JSONException {
        String document = ProgressQueue.put("{}", "film", 10, false, true, "", "2026-08-07T10:00:00.000Z");
        assertEquals(false, new JSONObject(document).getJSONObject("film").has("attempt_id"));
    }

    @Test
    public void theNewestPositionPerFileWins() throws JSONException {
        String document = ProgressQueue.put("{}", "file-1", 10, false, true, "", "2026-08-07T10:00:00.000Z");
        document = ProgressQueue.put(document, "file-1", 20, false, true, "", "2026-08-07T10:00:05.000Z");
        JSONObject body = new JSONObject(ProgressQueue.batchBody(document));
        assertEquals(1, body.getJSONArray("entries").length());
        assertEquals(20, body.getJSONArray("entries").getJSONObject(0).getDouble("current_time_seconds"), 0.0001);
    }

    @Test
    public void anEmptyQueueProducesNoBatch() {
        assertNull(ProgressQueue.batchBody("{}"));
        assertNull(ProgressQueue.batchBody(""));
        assertNull(ProgressQueue.batchBody(null));
    }

    @Test
    public void pruneDropsExactlyWhatWasFlushed() {
        String flushed = ProgressQueue.put("{}", "file-1", 10, false, true, "", "2026-08-07T10:00:00.000Z");
        assertEquals("{}", ProgressQueue.prune(flushed, flushed));
    }

    @Test
    public void aPositionQueuedMidFlushSurvivesForTheNextRound() throws JSONException {
        String flushed = ProgressQueue.put("{}", "file-1", 10, false, true, "", "2026-08-07T10:00:00.000Z");
        String current = ProgressQueue.put(flushed, "file-1", 30, false, true, "", "2026-08-07T10:00:09.000Z");
        String remaining = ProgressQueue.prune(current, flushed);
        JSONObject body = new JSONObject(ProgressQueue.batchBody(remaining));
        assertEquals(1, body.getJSONArray("entries").length());
        assertEquals(30, body.getJSONArray("entries").getJSONObject(0).getDouble("current_time_seconds"), 0.0001);
    }

    @Test
    public void retentionDropsExpiredInvalidAndExcessRows() throws JSONException {
        long now = Instant.parse("2026-09-07T10:00:00.000Z").toEpochMilli();
        String document = "{}";
        for (int i = 0; i < 502; i++) {
            document = ProgressQueue.put(document, "file-" + i, i, false, false, "",
                ProgressQueue.timestamp(now - (502 - i) * 1000));
        }
        document = ProgressQueue.put(document, "old", 1, false, false, "", "2026-07-01T00:00:00Z");
        document = ProgressQueue.put(document, "future", 1, false, false, "", "2027-07-01T00:00:00Z");
        document = ProgressQueue.put(document, "invalid", 1, false, false, "", "bad-date");
        document = ProgressQueue.put(document, "negative", -1, false, false, "", "2026-09-07T10:00:00.000Z");
        JSONObject result = new JSONObject(ProgressQueue.retained(document, now));
        assertEquals(500, result.length());
        for (String removed : List.of("old", "future", "invalid", "negative", "file-0", "file-1")) {
            assertEquals(false, result.has(removed));
        }
        assertEquals("{}", ProgressQueue.retained(document, now + ProgressQueue.MAX_AGE_MS + 1));
    }

    @Test
    public void aNewPositionWithTheSameTimestampSurvivesAcknowledgement() throws JSONException {
        String stamp = "2026-09-07T10:00:00.000Z";
        String flushed = ProgressQueue.put("{}", "file", 1, false, false, "", stamp);
        String current = ProgressQueue.put(flushed, "file", 2, false, false, "", stamp);
        assertEquals(2, new JSONObject(ProgressQueue.prune(current, flushed)).getJSONObject("file").getDouble("current_time_seconds"), 0);
    }

    @Test
    public void ownersRemainSeparateAcrossReloadAndAcknowledgement() throws JSONException {
        MemoryPreferences storage = new MemoryPreferences();
        ProgressQueue queue = new ProgressQueue(storage.prefs);
        String stamp = ProgressQueue.timestamp(System.currentTimeMillis());
        queue.add("first-server\nfirst-user", "file", 10, false, false, "", stamp);
        queue.add("second-server\nsecond-user", "file", 90, false, false, "", stamp);
        String first = queue.snapshot("first-server\nfirst-user");
        queue.acknowledge("first-server\nfirst-user", first);
        ProgressQueue reopened = new ProgressQueue(storage.prefs);
        assertEquals("{}", reopened.snapshot("first-server\nfirst-user"));
        assertEquals(90, new JSONObject(reopened.snapshot("second-server\nsecond-user")).getJSONObject("file").getDouble("current_time_seconds"), 0);
        assertEquals("{}", reopened.snapshot("unknown-owner"));
    }

    @Test
    public void aCorruptStoreDoesNotSwallowTheEntryBeingWritten() {
        String document = ProgressQueue.put("not json at all", "file-1", 12, false, true, "", "2026-01-01T00:00:00.000Z");
        assertEquals(1, ProgressQueue.batches(document).size());
        assertTrue(document.contains("file-1"));
    }
}
