// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Short-lived artwork URL token, since a car logs and caches those URLs and they must not carry the device token

package ch.matinee.mobile.media;

import java.io.IOException;
import java.util.Objects;
import java.util.concurrent.Executor;
import org.json.JSONObject;

final class AssetTokenCache {

    static final String PATH = "/api/me/asset-token";

    // Refresh lead time, so artwork URLs in a list the car keeps showing never go dead mid-drive
    static final long REFRESH_MARGIN_MS = 60 * 60_000L;

    // Applied when the server's stamp is unreadable, one hour under the token's real lifetime
    static final long FALLBACK_TTL_MS = 11 * 60 * 60_000L;

    // The one call that reaches the server, so a test can answer it without a socket
    interface Fetcher {
        String fetch() throws IOException;
    }

    static boolean shouldRefresh(long expiresAtMs, long nowMs) {
        return expiresAtMs - nowMs < REFRESH_MARGIN_MS;
    }

    private final Fetcher fetcher;
    private final Executor executor;
    private final Runnable onToken;
    // Device token the cached token was fetched under, so a user switch drops the previous user's token
    private String owner;
    private String token;
    private long expiresAtMs;
    private boolean unsupported;
    private boolean inFlight;

    // onToken runs on the executor once a fetched token is in place, so artwork built without one can be built again
    AssetTokenCache(Fetcher fetcher, Executor executor, Runnable onToken) {
        this.fetcher = fetcher;
        this.executor = executor;
        this.onToken = onToken;
    }

    // Null when the caller has to fall back to the device token
    synchronized String imageToken(String deviceToken) {
        bind(deviceToken);
        if (token == null || System.currentTimeMillis() >= expiresAtMs) {
            return null;
        }
        return token;
    }

    // Safe from the main thread and never throws
    void ensure(String deviceToken) {
        synchronized (this) {
            bind(deviceToken);
            if (unsupported || inFlight || !shouldRefresh(expiresAtMs, System.currentTimeMillis())) {
                return;
            }
            inFlight = true;
        }
        try {
            executor.execute(() -> refresh(deviceToken));
        } catch (RuntimeException ex) {
            synchronized (this) {
                inFlight = false;
            }
        }
    }

    synchronized void clear() {
        token = null;
        expiresAtMs = 0;
        unsupported = false;
    }

    private void bind(String deviceToken) {
        if (Objects.equals(deviceToken, owner)) {
            return;
        }
        owner = deviceToken;
        clear();
    }

    private void refresh(String deviceToken) {
        String fetched = null;
        long fetchedExpiresAtMs = 0;
        boolean missing = false;
        try {
            JSONObject response = new JSONObject(fetcher.fetch());
            fetched = response.getString("token");
            fetchedExpiresAtMs = StreamResolver.expiryMs(response.optString("expires_at", ""), FALLBACK_TTL_MS);
        } catch (Exception ex) {
            // 404 disables token requests until reset. Other failures can be retried
            missing = ex instanceof MediaHttp.HttpException && ((MediaHttp.HttpException) ex).status == 404;
        }
        synchronized (this) {
            inFlight = false;
            // Drops an answer fetched under another device token, or the next user would inherit it
            if (!Objects.equals(deviceToken, owner)) {
                return;
            }
            unsupported |= missing;
            if (fetched == null || fetched.isEmpty()) {
                return;
            }
            token = fetched;
            expiresAtMs = fetchedExpiresAtMs;
        }
        onToken.run();
    }
}
