// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Single exit for the media layer's server calls, where a rejected token is dropped so browsing turns into a reconnect row

package ch.matinee.mobile.media;

import java.io.IOException;

final class ApiClient {

    private final SessionStore store;
    private final ServerReachability reachability;

    ApiClient(SessionStore store, ServerReachability reachability) {
        this.store = store;
        this.reachability = reachability;
    }

    boolean isReady() {
        return store.isReady();
    }

    String get(String path) throws IOException {
        return send(path, "GET", null, store.credentials());
    }

    String send(String path, String method, String jsonBody, SessionStore.Credentials session) throws IOException {
        SessionStore.Credentials current = store.credentials();
        if (session == null || current == null || !session.scope().equals(current.scope())) {
            throw new IOException("No server session available");
        }
        String body;
        try {
            body = MediaHttp.send(
                session.baseUrl + path,
                method,
                MediaHttp.headers(session.token, session.deviceId, "application/json"),
                jsonBody
            );
        } catch (IOException ex) {
            if (ex instanceof MediaHttp.HttpException && ((MediaHttp.HttpException) ex).status == 401) {
                store.clearToken(session);
            }
            if (OfflineLibrary.unreachable(ex)) {
                reachability.failed();
            }
            throw ex;
        }
        reachability.answered();
        return body;
    }
}
