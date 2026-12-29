// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Turns one browse id or spoken search into the queue the player starts on, with the server owning the id grammar and resume rule

package ch.matinee.mobile.media;

import java.io.IOException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class QueueResolver {

    static final class ResolvedQueue {

        final List<Track> tracks;
        final int startIndex;
        final long startPositionMs;

        ResolvedQueue(List<Track> tracks, int startIndex, long startPositionMs) {
            this.tracks = tracks;
            this.startIndex = startIndex;
            this.startPositionMs = startPositionMs;
        }
    }

    private final ApiClient api;

    QueueResolver(ApiClient api) {
        this.api = api;
    }

    // The id kinds /api/car/resolve plays, since asking about a category node or pseudo row earns a 400
    static boolean resolvable(String mediaId) {
        if (mediaId == null || mediaId.isEmpty()) {
            return false;
        }
        int slash = mediaId.indexOf('/');
        String kind = slash < 0 ? mediaId : mediaId.substring(0, slash);
        switch (kind) {
            case "recent":
            case "favorites":
            case "playlist":
            case "album":
            case "audiobook":
                return true;
            default:
                return false;
        }
    }

    ResolvedQueue byMediaId(String mediaId) throws IOException, JSONException {
        return resolve("id=" + URLEncoder.encode(mediaId, "UTF-8"));
    }

    ResolvedQueue bySearch(String query) throws IOException, JSONException {
        return resolve("id=search&q=" + URLEncoder.encode(query, "UTF-8"));
    }

    private ResolvedQueue resolve(String query) throws IOException, JSONException {
        return parse(new JSONObject(api.get("/api/car/resolve?" + query)));
    }

    // Out-of-range start indexes fall back to the beginning rather than leave the player pointing at nothing
    static ResolvedQueue parse(JSONObject response) throws JSONException {
        String mediaType = response.optString("media_type", "music");
        JSONArray rows = response.optJSONArray("tracks");
        List<Track> tracks = new ArrayList<>();
        for (int i = 0; rows != null && i < rows.length(); i++) {
            Track track = Track.fromCarRow(rows.getJSONObject(i), mediaType);
            if (track != null) {
                tracks.add(track);
            }
        }
        int startIndex = response.optInt("start_index", 0);
        if (startIndex < 0 || startIndex >= tracks.size()) {
            startIndex = 0;
        }
        return new ResolvedQueue(tracks, startIndex, Math.round(response.optDouble("start_time_seconds", 0) * 1000));
    }
}
