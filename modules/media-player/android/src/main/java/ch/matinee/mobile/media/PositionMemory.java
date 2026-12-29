// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Last position this device played per account and audiobook, so a book still resumes where it stopped while the server is out of reach

package ch.matinee.mobile.media;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Iterator;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

final class PositionMemory {

    static final String PREFS = "matinee_position_memory";
    private static final String KEY_BOOKS = "books";
    static final int MAX_BOOKS = 100;

    private final SharedPreferences prefs;

    PositionMemory(Context context) {
        this(context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE));
    }

    PositionMemory(SharedPreferences prefs) {
        this.prefs = prefs;
    }

    static final class Position {
        final String mediaFileId;
        final double positionSeconds;
        final boolean watched;
        final long at;

        Position(String mediaFileId, double positionSeconds, boolean watched, long at) {
            this.mediaFileId = mediaFileId;
            this.positionSeconds = positionSeconds;
            this.watched = watched;
            this.at = at;
        }
    }

    synchronized void record(String scope, String albumId, String mediaFileId, double positionSeconds, boolean watched, long at) {
        String document = prefs.getString(KEY_BOOKS + ":" + scope, "{}");
        prefs
            .edit()
            .putString(KEY_BOOKS + ":" + scope, put(document, albumId, mediaFileId, positionSeconds, watched, at))
            .apply();
    }

    synchronized Position read(String scope, String albumId) {
        return position(prefs.getString(KEY_BOOKS + ":" + scope, "{}"), albumId);
    }

    static String put(String document, String albumId, String mediaFileId, double positionSeconds, boolean watched, long at) {
        JSONObject doc = parse(document);
        try {
            JSONObject entry = new JSONObject();
            entry.put("mediaFileId", mediaFileId);
            entry.put("positionSeconds", positionSeconds);
            entry.put("watched", watched);
            entry.put("at", at);
            doc.put(albumId, entry);
        } catch (JSONException ex) {
            return doc.toString();
        }
        List<String> books = new ArrayList<>();
        for (Iterator<String> keys = doc.keys(); keys.hasNext();) {
            books.add(keys.next());
        }
        books.sort(Comparator.comparingLong(id -> playedAt(doc, id)));
        for (String id : books.subList(0, Math.max(0, books.size() - MAX_BOOKS))) {
            doc.remove(id);
        }
        return doc.toString();
    }

    // Null when the account never played that book on this device or its row is unreadable
    static Position position(String document, String albumId) {
        JSONObject entry = parse(document).optJSONObject(albumId);
        if (entry == null) {
            return null;
        }
        String mediaFileId = entry.optString("mediaFileId");
        double positionSeconds = entry.optDouble("positionSeconds", Double.NaN);
        if (mediaFileId.isEmpty() || !Double.isFinite(positionSeconds)) {
            return null;
        }
        return new Position(mediaFileId, positionSeconds, entry.optBoolean("watched"), entry.optLong("at"));
    }

    private static long playedAt(JSONObject doc, String id) {
        JSONObject entry = doc.optJSONObject(id);
        return entry == null ? Long.MIN_VALUE : entry.optLong("at");
    }

    private static JSONObject parse(String document) {
        try {
            return new JSONObject(document == null || document.isEmpty() ? "{}" : document);
        } catch (JSONException ex) {
            return new JSONObject();
        }
    }
}
