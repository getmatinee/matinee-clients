// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Mints the signed stream URL only when a matinee://track/ source opens, so a player paused overnight gets a fresh source on play

package ch.matinee.mobile.media;

import android.net.Uri;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.ResolvingDataSource;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.Map;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;
import javax.xml.datatype.DatatypeFactory;
import org.json.JSONException;
import org.json.JSONObject;

final class StreamResolver implements ResolvingDataSource.Resolver {

    private static final String SCHEME = "matinee";
    private static final long REMINT_MARGIN_MS = 60_000;
    private static final long FALLBACK_TTL_MS = 6 * 60 * 60 * 1000L;

    static Uri trackUri(String mediaFileId) {
        return Uri.parse(SCHEME + "://track/" + mediaFileId);
    }

    // The stream ceiling is an answer, not a failure, and retrying it would only take another slot
    static final class StreamLimitException extends IOException {

        final String limit;

        StreamLimitException(String limit) {
            super("Concurrent stream limit reached");
            this.limit = limit;
        }
    }

    static final class ExpiredException extends IOException {
        final String reason;

        ExpiredException(String reason) {
            super("Playback session ended");
            this.reason = reason;
        }
    }

    // ExoPlayer never retries a FileNotFoundException, and asking again cannot bring the file back
    static final class FileGoneException extends FileNotFoundException {}

    // Only Matinee itself knows that nothing replaced the file, and a proxy in front of it answers 404 too
    static boolean fileGone(int status, String jsonBody) {
        return status == 404 && MediaHttp.rejectedForGood(status, jsonBody);
    }

    static boolean shouldRemint(long expiresAtMs, long nowMs, long marginMs) {
        return expiresAtMs <= 0 || nowMs + marginMs >= expiresAtMs;
    }

    private static final class Minted {

        final String url;
        final String sessionId;
        final String attemptId;
        final long expiresAtMs;

        Minted(String url, String sessionId, String attemptId, long expiresAtMs) {
            this.url = url;
            this.sessionId = sessionId;
            this.attemptId = attemptId;
            this.expiresAtMs = expiresAtMs;
        }
    }

    private final ApiClient api;
    private final SessionStore store;
    private final OfflineCatalog catalog;
    private final ExecutorService executor;
    private final Map<String, Minted> minted = new ConcurrentHashMap<>();
    private final Map<String, Integer> generations = new ConcurrentHashMap<>();
    private final Map<String, CompletableFuture<Minted>> pending = new ConcurrentHashMap<>();
    private volatile CompletableFuture<Void> stopping = CompletableFuture.completedFuture(null);

    StreamResolver(ApiClient api, SessionStore store, OfflineCatalog catalog, ExecutorService executor) {
        this.api = api;
        this.store = store;
        this.catalog = catalog;
        this.executor = executor;
    }

    // Empty for a downloaded file and until the first session is minted
    String attemptId(String mediaFileId) {
        Minted session = mediaFileId == null ? null : minted.get(mediaFileId);
        return session == null ? "" : session.attemptId;
    }

    CompletableFuture<String> attemptWhenReady(String mediaFileId) {
        synchronized (minted) {
            CompletableFuture<Minted> opening = pending.get(mediaFileId);
            if (opening != null) return opening.thenApply(session -> session.attemptId);
            return CompletableFuture.completedFuture(attemptId(mediaFileId));
        }
    }

    void waitForStop(CompletableFuture<Void> report) {
        stopping = CompletableFuture.allOf(stopping, report);
    }

    void afterStops(Runnable done) {
        stopping.whenComplete((ignored, error) -> done.run());
    }

    void invalidate(String mediaFileId) {
        executor.execute(retire(mediaFileId));
    }

    // Detaches now, but the caller sends its stopped report before deleting this exact session
    Runnable retire(String mediaFileId) {
        Minted session;
        synchronized (minted) {
            if (mediaFileId == null) return () -> {};
            generations.merge(mediaFileId, 1, Integer::sum);
            pending.remove(mediaFileId);
            session = minted.remove(mediaFileId);
        }
        return () -> {
            if (session != null && !session.sessionId.isEmpty()) delete(session.sessionId);
        };
    }

    void renew(String mediaFileId) {
        synchronized (minted) {
            generations.merge(mediaFileId, 1, Integer::sum);
            pending.remove(mediaFileId);
            Minted session = minted.get(mediaFileId);
            if (session != null) {
                minted.put(mediaFileId, new Minted(session.url, session.sessionId, session.attemptId, 0));
            }
        }
    }

    Runnable retireAll() {
        List<Runnable> releases = new ArrayList<>();
        synchronized (minted) {
            Set<String> files = new HashSet<>(generations.keySet());
            files.addAll(minted.keySet());
            for (String fileId : files) releases.add(retire(fileId));
        }
        return () -> releases.forEach(Runnable::run);
    }

    // Only transcode sessions carry an id, since a direct-audio answer is a bare signed URL
    private void release(Minted session) {
        if (session == null || session.sessionId.isEmpty()) {
            return;
        }
        executor.execute(() -> delete(session.sessionId));
    }

    private void delete(String sessionId) {
        try {
            api.send("/api/stream/sessions/" + sessionId, "DELETE", null, store.credentials());
        } catch (Exception ex) {
        }
    }

    @Override
    @OptIn(markerClass = UnstableApi.class)
    public DataSpec resolveDataSpec(DataSpec dataSpec) throws IOException {
        if (!SCHEME.equals(dataSpec.uri.getScheme())) {
            return dataSpec;
        }
        String fileId = dataSpec.uri.getLastPathSegment();
        if (fileId == null || fileId.isEmpty()) {
            throw new IOException("Malformed track uri " + dataSpec.uri);
        }
        File local = catalog.localFile(fileId, store.credentials());
        if (local != null) {
            return dataSpec.withUri(Uri.fromFile(local));
        }
        Minted session;
        int generation;
        CompletableFuture<Minted> opening;
        CompletableFuture<Void> outgoing;
        boolean owner = false;
        synchronized (minted) {
            session = minted.get(fileId);
            generation = generations.computeIfAbsent(fileId, ignored -> 0);
            if (session != null && !shouldRemint(session.expiresAtMs, System.currentTimeMillis(), REMINT_MARGIN_MS)) {
                return dataSpec.withUri(Uri.parse(session.url));
            }
            opening = pending.get(fileId);
            if (opening == null) {
                opening = new CompletableFuture<>();
                pending.put(fileId, opening);
                owner = true;
            }
            outgoing = stopping;
        }
        if (owner) {
            try {
                await(outgoing);
                if (generation != generations.getOrDefault(fileId, 0)) throw new IOException("Playback source replaced");
                Minted previous = session;
                session = mint(fileId, previous == null ? "" : previous.attemptId);
                synchronized (minted) {
                    if (generation == generations.getOrDefault(fileId, 0)) minted.put(fileId, session);
                }
                opening.complete(session);
                if (previous != null && !previous.sessionId.equals(session.sessionId)) release(previous);
            } catch (IOException error) {
                opening.completeExceptionally(error);
                throw error;
            } finally {
                synchronized (minted) { pending.remove(fileId, opening); }
            }
        } else {
            session = await(opening);
        }
        if (generation != generations.getOrDefault(fileId, 0)) {
            release(session);
            throw new IOException("Playback source replaced");
        }
        return dataSpec.withUri(Uri.parse(session.url));
    }

    private static <T> T await(CompletableFuture<T> future) throws IOException {
        try {
            return future.get(15, TimeUnit.SECONDS);
        } catch (Exception error) {
            if (error instanceof InterruptedException) Thread.currentThread().interrupt();
            if (error.getCause() instanceof IOException) throw (IOException) error.getCause();
            throw new IOException("Playback source did not finish", error);
        }
    }

    private Minted mint(String fileId, String previousAttemptId) throws IOException {
        JSONObject request = new JSONObject();
        try {
            request.put("media_file_id", fileId);
            request.put("quality", store.quality());
            if (!previousAttemptId.isEmpty()) request.put("previous_attempt_id", previousAttemptId);
        } catch (JSONException ex) {
            throw new IOException("Unable to build stream request", ex);
        }
        String body;
        try {
            body = api.send("/api/stream/sessions", "POST", request.toString(), store.credentials());
        } catch (MediaHttp.HttpException ex) {
            if (ex.status == 409) {
                try {
                    JSONObject response = new JSONObject(ex.body);
                    if ("expired".equals(response.optString("status"))) {
                        throw new ExpiredException(response.optString("reason", "ended"));
                    }
                } catch (JSONException ignored) {
                }
            }
            if (fileGone(ex.status, ex.body)) {
                throw new FileGoneException();
            }
            String limit = streamLimit(ex);
            if (limit != null) {
                throw new StreamLimitException(limit);
            }
            throw ex;
        }
        try {
            JSONObject response = new JSONObject(body);
            String url = response.optString("url", "");
            if (url.isEmpty()) {
                throw new IOException("Stream session carried no url");
            }
            // Direct-audio sessions answer with a path rooted at /api
            if (!url.startsWith("http")) {
                url = store.baseUrl() + url;
            }
            return new Minted(
                url,
                response.optString("session_id", ""),
                response.optString("attempt_id", ""),
                expiryMs(response.optString("expires_at", ""), FALLBACK_TTL_MS)
            );
        } catch (JSONException ex) {
            throw new IOException("Malformed stream session", ex);
        }
    }

    private static String streamLimit(MediaHttp.HttpException ex) {
        if (ex.status != 429) {
            return null;
        }
        try {
            JSONObject error = new JSONObject(ex.body);
            if ("player.streamLimitReached".equals(error.optString("code"))) {
                return error.optString("limit", "");
            }
        } catch (JSONException ignored) {
        }
        return "";
    }

    // RFC 3339 with the server's own offset, so it is parsed as a calendar rather than assumed UTC
    static long expiryMs(String expiresAt, long fallbackTtlMs) {
        if (expiresAt != null && !expiresAt.isEmpty()) {
            try {
                return DatatypeFactory.newInstance()
                    .newXMLGregorianCalendar(expiresAt)
                    .toGregorianCalendar()
                    .getTimeInMillis();
            } catch (Exception ignored) {
            }
        }
        return System.currentTimeMillis() + fallbackTtlMs;
    }
}
