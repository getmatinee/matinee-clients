// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Which browse ids a play command may send to /api/car/resolve, and what its answer turns into

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class QueueResolverTest {

    @Test
    public void playableKindsResolve() {
        assertTrue(QueueResolver.resolvable("recent"));
        assertTrue(QueueResolver.resolvable("favorites"));
        assertTrue(QueueResolver.resolvable("favorites/8e6a"));
        assertTrue(QueueResolver.resolvable("album/8e6a"));
        assertTrue(QueueResolver.resolvable("album/8e6a/1c2d"));
        assertTrue(QueueResolver.resolvable("audiobook/8e6a"));
        assertTrue(QueueResolver.resolvable("playlist/8e6a"));
    }

    @Test
    public void browsableOnlyNodesAndPseudoRowsDoNot() {
        assertFalse(QueueResolver.resolvable("root"));
        assertFalse(QueueResolver.resolvable("albums"));
        assertFalse(QueueResolver.resolvable("playlists"));
        assertFalse(QueueResolver.resolvable("audiobooks"));
        assertFalse(QueueResolver.resolvable("recent-root"));
        assertFalse(QueueResolver.resolvable("error"));
        assertFalse(QueueResolver.resolvable("reconnect"));
        assertFalse(QueueResolver.resolvable(""));
        assertFalse(QueueResolver.resolvable(null));
    }

    private static JSONObject response(int startIndex, int rows, String mediaType) throws JSONException {
        JSONArray tracks = new JSONArray();
        for (int i = 0; i < rows; i++) {
            JSONObject row = new JSONObject();
            row.put("media_file_id", "file-" + i);
            row.put("track_title", "Chapter " + i);
            row.put("album_id", "album-1");
            row.put("album_title", "Album");
            tracks.put(row);
        }
        JSONObject response = new JSONObject();
        response.put("media_type", mediaType);
        response.put("start_index", startIndex);
        response.put("start_time_seconds", 42.5);
        response.put("tracks", tracks);
        return response;
    }

    @Test
    public void theResumePositionSurvivesTheRoundTripInMilliseconds() throws JSONException {
        QueueResolver.ResolvedQueue resolved = QueueResolver.parse(response(2, 5, "audiobook"));
        assertEquals(5, resolved.tracks.size());
        assertEquals(2, resolved.startIndex);
        assertEquals(42500, resolved.startPositionMs);
        assertTrue(resolved.tracks.get(0).isAudiobook());
    }

    @Test
    public void aStartIndexOutsideTheListFallsBackToTheBeginning() throws JSONException {
        assertEquals(0, QueueResolver.parse(response(9, 3, "music")).startIndex);
        assertEquals(0, QueueResolver.parse(response(-1, 3, "music")).startIndex);
    }

    @Test
    public void anEmptyAnswerIsAnEmptyQueue() throws JSONException {
        JSONObject response = new JSONObject();
        response.put("media_type", "music");
        response.put("tracks", new JSONArray());
        QueueResolver.ResolvedQueue resolved = QueueResolver.parse(response);
        assertTrue(resolved.tracks.isEmpty());
        assertEquals(0, resolved.startIndex);
        assertEquals(0, resolved.startPositionMs);
    }
}
