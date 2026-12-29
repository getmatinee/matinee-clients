// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Failed progress reports kept per media file, newest wins, until /api/playback/state/batch accepts them

package ch.matinee.mobile.media;

import android.content.Context;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.text.ParsePosition;
import java.util.Comparator;
import java.util.Date;
import java.util.Iterator;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class ProgressQueue {

    static final String PREFS = "matinee_progress_queue";
    private static final String KEY_ENTRIES = "entries";
    static final int MAX_ENTRIES = 500;
    static final long MAX_AGE_MS = 30L * 24 * 60 * 60 * 1000;

    private final SharedPreferences prefs;

    ProgressQueue(Context context) {
        this(context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE));
    }

    // Unscoped rows have no account owner and must never be replayed
    ProgressQueue(SharedPreferences prefs) {
        this.prefs = prefs;
        if (prefs.contains(KEY_ENTRIES)) prefs.edit().remove(KEY_ENTRIES).apply();
    }

    synchronized void add(
        String scope,
        String mediaFileId,
        double positionSeconds,
        boolean watched,
        boolean paused,
        String attemptId,
        String clientTimestamp
    ) {
        String document = prefs.getString(KEY_ENTRIES + ":" + scope, "{}");
        prefs
            .edit()
            .putString(
                KEY_ENTRIES + ":" + scope,
                retained(put(document, mediaFileId, positionSeconds, watched, paused, attemptId, clientTimestamp), System.currentTimeMillis())
            )
            .apply();
    }

    synchronized String snapshot(String scope) {
        String document = retained(prefs.getString(KEY_ENTRIES + ":" + scope, "{}"), System.currentTimeMillis());
        prefs.edit().putString(KEY_ENTRIES + ":" + scope, document).apply();
        return document;
    }

    synchronized void acknowledge(String scope, String flushedDocument) {
        String document = prefs.getString(KEY_ENTRIES + ":" + scope, "{}");
        prefs.edit().putString(KEY_ENTRIES + ":" + scope, prune(document, flushedDocument)).apply();
    }

    // The server applies an entry only when its client_timestamp is newer, which makes replaying a stale batch safe
    static String put(
        String document,
        String mediaFileId,
        double positionSeconds,
        boolean watched,
        boolean paused,
        String attemptId,
        String clientTimestamp
    ) {
        JSONObject doc;
        try {
            doc = parse(document);
        } catch (JSONException ex) {
            doc = new JSONObject();
        }
        try {
            JSONObject entry = new JSONObject();
            entry.put("media_file_id", mediaFileId);
            entry.put("current_time_seconds", positionSeconds);
            entry.put("watched", watched);
            entry.put("paused", paused);
            // The attempt travels with the report, so a late flush still names that playback
            if (attemptId != null && !attemptId.isEmpty()) {
                entry.put("attempt_id", attemptId);
            }
            entry.put("client_timestamp", clientTimestamp);
            doc.put(mediaFileId, entry);
            return doc.toString();
        } catch (JSONException ex) {
            return doc.toString();
        }
    }

    // Null when nothing waits
    static String batchBody(String document) {
        try {
            JSONObject doc = parse(document);
            if (doc.length() == 0) {
                return null;
            }
            JSONArray entries = new JSONArray();
            for (Iterator<String> keys = doc.keys(); keys.hasNext();) {
                entries.put(doc.getJSONObject(keys.next()));
            }
            return new JSONObject().put("entries", entries).toString();
        } catch (JSONException ex) {
            return null;
        }
    }

    static List<String> batches(String document) {
        List<String> batches = new ArrayList<>();
        try {
            JSONObject doc = parse(document);
            JSONObject batch = new JSONObject();
            for (Iterator<String> keys = doc.keys(); keys.hasNext();) {
                String key = keys.next();
                batch.put(key, doc.getJSONObject(key));
                if (batch.length() == 200) {
                    batches.add(batch.toString());
                    batch = new JSONObject();
                }
            }
            if (batch.length() > 0) {
                batches.add(batch.toString());
            }
        } catch (JSONException ex) {
            return new ArrayList<>();
        }
        return batches;
    }

    // Oldest first, so replaying a refused batch leaves the newest position as the last one the server sees
    static List<String> singles(String document) {
        List<String> singles = new ArrayList<>();
        try {
            JSONObject doc = parse(document);
            List<String> ids = new ArrayList<>();
            for (Iterator<String> keys = doc.keys(); keys.hasNext();) {
                ids.add(keys.next());
            }
            ids.sort(Comparator.comparing(id -> doc.optJSONObject(id).optString("client_timestamp")));
            for (String id : ids) {
                singles.add(new JSONObject().put(id, doc.getJSONObject(id)).toString());
            }
        } catch (JSONException ex) {
            return new ArrayList<>();
        }
        return singles;
    }

    // Null when the document holds nothing
    static String entryBody(String singleDocument) {
        try {
            JSONObject doc = parse(singleDocument);
            Iterator<String> keys = doc.keys();
            return keys.hasNext() ? doc.getJSONObject(keys.next()).toString() : null;
        } catch (JSONException ex) {
            return null;
        }
    }

    // An entry re-queued mid-flush has a newer timestamp and stays for the next round, so nothing is lost or sent twice
    static String prune(String document, String flushedDocument) {
        try {
            JSONObject doc = parse(document);
            JSONObject flushed = parse(flushedDocument);
            JSONObject remaining = new JSONObject();
            for (Iterator<String> keys = doc.keys(); keys.hasNext();) {
                String key = keys.next();
                JSONObject entry = doc.getJSONObject(key);
                JSONObject sent = flushed.optJSONObject(key);
                if (sent == null
                    || !entry.toString().equals(sent.toString())) {
                    remaining.put(key, entry);
                }
            }
            return remaining.toString();
        } catch (JSONException ex) {
            return "{}";
        }
    }

    static String retained(String document, long nowMs) {
        try {
            JSONObject doc = parse(document);
            List<String> kept = new ArrayList<>();
            SimpleDateFormat format = timestampFormat();
            for (Iterator<String> keys = doc.keys(); keys.hasNext();) {
                String id = keys.next();
                JSONObject entry = doc.optJSONObject(id);
                if (entry == null || !id.equals(entry.optString("media_file_id"))) continue;
                double position = entry.optDouble("current_time_seconds", Double.NaN);
                if (!Double.isFinite(position) || position < 0 || !(entry.opt("watched") instanceof Boolean)) continue;
                String stamp = entry.optString("client_timestamp");
                ParsePosition cursor = new ParsePosition(0);
                Date date = format.parse(stamp, cursor);
                if (date == null || cursor.getIndex() != stamp.length() || !format.format(date).equals(stamp)) continue;
                long time = date.getTime();
                if (time < nowMs - MAX_AGE_MS || time > nowMs + 60_000) continue;
                kept.add(id);
            }
            kept.sort(Comparator.comparing(id -> doc.optJSONObject(id).optString("client_timestamp")));
            JSONObject result = new JSONObject();
            for (String id : kept.subList(Math.max(0, kept.size() - MAX_ENTRIES), kept.size())) {
                result.put(id, doc.getJSONObject(id));
            }
            return result.toString();
        } catch (JSONException ex) {
            return "{}";
        }
    }

    private static JSONObject parse(String document) throws JSONException {
        return new JSONObject(document == null || document.isEmpty() ? "{}" : document);
    }

    private static SimpleDateFormat timestampFormat() {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        format.setLenient(false);
        return format;
    }
    static String timestamp(long nowMs) {
        return timestampFormat().format(new Date(nowMs));
    }
}
