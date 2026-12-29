// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Whether the car should wait on the server at all, since every request to a server that is gone costs a connect timeout

package ch.matinee.mobile.media;

import java.io.IOException;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;
import org.json.JSONException;

final class ServerReachability {

    static final long OFFLINE_WINDOW_MS = 30_000;
    private static final String ASSUMED_OFFLINE = "Server assumed unreachable";

    interface ServerCall<T> {
        T run() throws IOException, JSONException;
    }

    interface Fallback<T> {
        T run() throws IOException, JSONException;
    }

    private final LongSupplier clock;
    private final BooleanSupplier hasNetwork;
    private long offlineUntil;
    private boolean offline;
    private volatile Runnable onFlip = () -> {};

    ServerReachability(LongSupplier clock, BooleanSupplier hasNetwork) {
        this.clock = clock;
        this.hasNetwork = hasNetwork;
    }

    // Runs on the thread that saw the verdict change
    void onFlip(Runnable listener) {
        onFlip = listener;
    }

    void answered() {
        boolean flipped;
        synchronized (this) {
            flipped = offline;
            offline = false;
            offlineUntil = 0;
        }
        if (flipped) onFlip.run();
    }

    void failed() {
        boolean flipped;
        synchronized (this) {
            flipped = !offline;
            offline = true;
            offlineUntil = clock.getAsLong() + OFFLINE_WINDOW_MS;
        }
        if (flipped) onFlip.run();
    }

    boolean assumeOffline() {
        boolean connected = hasNetwork.getAsBoolean();
        boolean flipped = false;
        boolean skip;
        synchronized (this) {
            if (!connected && !offline) {
                offline = true;
                flipped = true;
            }
            skip = !connected || clock.getAsLong() < offlineUntil;
        }
        if (flipped) onFlip.run();
        return skip;
    }

    // The asset token fetch runs ahead of every browse on the browse thread, so inside the window it fails at once
    AssetTokenCache.Fetcher skipWhileOffline(AssetTokenCache.Fetcher server) {
        return () -> {
            if (assumeOffline()) throw new IOException(ASSUMED_OFFLINE);
            return server.fetch();
        };
    }

    // Null from the fallback means the downloads hold nothing for this request, which surfaces the server's own failure
    <T> T ask(ServerCall<T> server, Fallback<T> fallback) throws IOException, JSONException {
        IOException failure;
        if (assumeOffline()) {
            failure = new IOException(ASSUMED_OFFLINE);
        } else {
            try {
                return server.run();
            } catch (IOException ex) {
                if (!OfflineLibrary.unreachable(ex)) throw ex;
                failure = ex;
            }
        }
        T answer = fallback.run();
        if (answer == null) throw failure;
        return answer;
    }
}
