// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Same endpoint and cadence as lib/playbackProgress.ts, so the stream limit, Continue Watching and paused sessions work whichever player reports

package ch.matinee.mobile.media;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import java.util.concurrent.ExecutorService;
import org.json.JSONException;
import org.json.JSONObject;

final class ProgressReporter {

    private static final String TAG = "MatineeMedia";
    private static final long MUSIC_INTERVAL_MS = 8000;
    private static final long AUDIOBOOK_INTERVAL_MS = 2000;
    private static final long PAUSED_KEEPALIVE_MS = 10000;

    interface Listener {
        void onExpired(String mediaFileId, String reason);
    }

    // The playback a file is currently streaming under, empty where nothing was minted
    interface Attempts {
        String attemptId(String mediaFileId);
    }

    // Runs on the main thread for each report the server took, and an expired answer took none
    interface Recorded {
        void recorded(Track track, double positionSeconds, boolean watched);
    }

    static boolean shouldSend(String mediaType, long lastSaveMs, long nowMs, boolean force) {
        if (force) {
            return true;
        }
        long interval = "audiobook".equals(mediaType) ? AUDIOBOOK_INTERVAL_MS : MUSIC_INTERVAL_MS;
        return nowMs - lastSaveMs >= interval;
    }

    // Same rule as the JS reporter, where a retired file only reports its own teardown and stopped duplicates still pass
    static boolean retiredReportDropped(boolean stopped, String mediaFileId, String retiredFileId) {
        return !stopped && mediaFileId.equals(retiredFileId);
    }

    private final ApiClient api;
    private final SessionStore store;
    private final ExecutorService executor;
    private final ProgressQueue queue;
    private final PositionMemory positions;
    private final Listener listener;
    private final Attempts attempts;
    private final Recorded recorded;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private volatile long lastSaveMs = 0;
    private volatile String retiredFileId = null;
    private long generation = 0;
    private Runnable keepAlive = null;

    ProgressReporter(
        ApiClient api,
        SessionStore store,
        ExecutorService executor,
        ProgressQueue queue,
        PositionMemory positions,
        Listener listener,
        Attempts attempts,
        Recorded recorded
    ) {
        this.api = api;
        this.store = store;
        this.executor = executor;
        this.queue = queue;
        this.positions = positions;
        this.listener = listener;
        this.attempts = attempts;
        this.recorded = recorded;
    }

    void reset() {
        generation++;
        lastSaveMs = 0;
        retiredFileId = null;
    }

    void retire(String mediaFileId) {
        retiredFileId = mediaFileId;
    }

    void save(Track track, double positionSeconds, boolean paused, boolean stopped, boolean force) {
        save(track, positionSeconds, paused, stopped, force, false, track == null ? "" : attempts.attemptId(track.mediaFileId), store.credentials(), null);
    }

    // after runs on the executor once the report attempt is over, so the stop path frees the stream sessions behind its own report
    void save(
        Track track,
        double positionSeconds,
        boolean paused,
        boolean stopped,
        boolean force,
        boolean watched,
        String attemptId,
        SessionStore.Credentials session,
        Runnable after
    ) {
        if (track == null || track.mediaFileId.isEmpty() || (positionSeconds <= 0 && !stopped)) {
            runAfter(after);
            return;
        }
        final String fileId = track.mediaFileId;
        if (retiredReportDropped(stopped, fileId, retiredFileId)) {
            runAfter(after);
            return;
        }
        long now = System.currentTimeMillis();
        if (!shouldSend(track.mediaType, lastSaveMs, now, force)) {
            runAfter(after);
            return;
        }
        lastSaveMs = now;
        if (stopped) {
            retiredFileId = fileId;
        }
        final long reportGeneration = generation;
        final JSONObject body = new JSONObject();
        try {
            body.put("media_file_id", fileId);
            body.put("current_time_seconds", positionSeconds);
            // Outside an explicit verdict the server derives watched from the file's duration and its threshold
            body.put("watched", watched);
            body.put("paused", paused);
            body.put("stopped", stopped);
            // Downloaded files play without a session, and a report naming no attempt still applies
            if (!attemptId.isEmpty()) {
                body.put("attempt_id", attemptId);
            }
        } catch (JSONException ex) {
            runAfter(after);
            return;
        }
        // Recorded before the call and whatever it returns, so the app still knows where a book stopped while the server is out of reach
        if (track.isAudiobook() && !track.albumId.isEmpty() && session != null && positionSeconds > 0) {
            positions.record(session.scope(), track.albumId, fileId, positionSeconds, watched, now);
        }
        executor.execute(() -> {
            try {
                try {
                    String response = api.send("/api/playback/state", "PUT", body.toString(), session);
                    flushNow();
                    JSONObject answer = new JSONObject(response);
                    if (!"expired".equals(answer.optString("status"))) {
                        handler.post(() -> recorded.recorded(track, positionSeconds, watched));
                    } else if (!stopped) {
                        String reason = answer.optString("reason");
                        handler.post(() -> {
                            if (generation != reportGeneration || fileId.equals(retiredFileId)
                                || !attemptId.equals(attempts.attemptId(fileId))) return;
                            listener.onExpired(fileId, reason);
                        });
                    }
                } catch (Exception ex) {
                    Log.w(TAG, "Progress report failed", ex);
                    if (session != null) {
                        queue.add(session.scope(), fileId, positionSeconds, watched, paused, attemptId, ProgressQueue.timestamp(now));
                    }
                }
            } finally {
                if (after != null) {
                    after.run();
                }
            }
        });
    }

    void flushQueued() {
        executor.execute(this::flushNow);
    }

    private void flushNow() {
        SessionStore.Credentials session = store.credentials();
        if (session == null) return;
        String snapshot = queue.snapshot(session.scope());
        for (String batch : ProgressQueue.batches(snapshot)) {
            String body = ProgressQueue.batchBody(batch);
            if (body == null) {
                return;
            }
            try {
                api.send("/api/playback/state/batch", "POST", body, session);
            } catch (Exception ex) {
                if (!refusedForGood(ex) || !flushOneByOne(session, batch)) {
                    return;
                }
                continue;
            }
            queue.acknowledge(session.scope(), batch);
        }
    }

    // Drops the entries the server keeps refusing, so one undeliverable report cannot hold up the rest
    private boolean flushOneByOne(SessionStore.Credentials session, String batch) {
        for (String single : ProgressQueue.singles(batch)) {
            String body = ProgressQueue.entryBody(single);
            if (body == null) {
                continue;
            }
            try {
                api.send("/api/playback/state", "PUT", body, session);
            } catch (Exception ex) {
                if (!refusedForGood(ex)) {
                    return false;
                }
            }
            queue.acknowledge(session.scope(), single);
        }
        return true;
    }

    // False for a failure the server never answered, such as a dropped connection
    static boolean refusedForGood(Exception ex) {
        if (!(ex instanceof MediaHttp.HttpException)) {
            return false;
        }
        MediaHttp.HttpException http = (MediaHttp.HttpException) ex;
        return MediaHttp.rejectedForGood(http.status, http.body);
    }

    private void runAfter(Runnable after) {
        if (after != null) {
            executor.execute(after);
        }
    }

    // Nothing ticks while paused, so this keeps the row from ageing out of the active-streams window
    void startPausedKeepAlive(String mediaFileId, Runnable tick) {
        stopPausedKeepAlive();
        keepAlive = new Runnable() {
            @Override
            public void run() {
                if (mediaFileId.equals(retiredFileId)) {
                    stopPausedKeepAlive();
                    return;
                }
                tick.run();
                handler.postDelayed(this, PAUSED_KEEPALIVE_MS);
            }
        };
        handler.postDelayed(keepAlive, PAUSED_KEEPALIVE_MS);
    }

    void stopPausedKeepAlive() {
        if (keepAlive != null) {
            handler.removeCallbacks(keepAlive);
            keepAlive = null;
        }
    }
}
