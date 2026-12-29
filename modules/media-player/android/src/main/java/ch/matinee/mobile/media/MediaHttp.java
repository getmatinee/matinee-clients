// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Shared HTTP plumbing for the browse tree, the player, artwork loading and the downloader

package ch.matinee.mobile.media;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

public final class MediaHttp {

    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 15_000;

    private MediaHttp() {}

    // Carries the status so callers can tell a revoked token from a server that is merely down, and the body only when it was JSON
    static final class HttpException extends IOException {

        final int status;
        final String body;

        HttpException(int status, String url, String body) {
            super("HTTP " + status + " for " + url);
            this.status = status;
            this.body = body != null ? body : "";
        }
    }

    // Same rule as permanentRejection in matinee-web/lib/offline/progressQueueCore.ts
    public static boolean rejectedForGood(int status, String jsonBody) {
        if (status < 400 || status >= 500 || status == 401 || status == 408 || status == 429) {
            return false;
        }
        return isServerRefusal(jsonBody);
    }

    // Gateway errors without Matinee's own JSON error come from a proxy whose server is down, while a busy server answers 503 itself
    public static boolean gatewayDown(int status, String jsonBody) {
        return status >= 502 && status <= 504 && !isServerRefusal(jsonBody);
    }

    private static boolean isServerRefusal(String jsonBody) {
        if (jsonBody == null) {
            return false;
        }
        try {
            return new JSONObject(jsonBody).opt("error") instanceof String;
        } catch (JSONException ex) {
            return false;
        }
    }

    // Empty unless the answer was declared as JSON, since a proxy error page is never the server speaking
    public static String jsonBody(String contentType, String body) {
        if (contentType == null || body == null || !contentType.trim().toLowerCase(Locale.ROOT).startsWith("application/json")) {
            return "";
        }
        return body;
    }

    // The server pins kids mode and the "who is playing" view to the device id, and a car session without it shows up as a second device
    static Map<String, String> headers(String token, String deviceId, String accept) {
        Map<String, String> headers = new HashMap<>();
        if (token != null && !token.isEmpty()) {
            headers.put("Authorization", "Bearer " + token);
        }
        if (deviceId != null && !deviceId.isEmpty()) {
            headers.put("X-Matinee-Device", deviceId);
        }
        if (accept != null && !accept.isEmpty()) {
            headers.put("Accept", accept);
        }
        return headers;
    }

    public static HttpURLConnection open(String url, String method, Map<String, String> headers,
                                         int connectTimeoutMs, int readTimeoutMs) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(connectTimeoutMs);
        connection.setReadTimeout(readTimeoutMs);
        connection.setInstanceFollowRedirects(true);
        if (headers != null) {
            for (Map.Entry<String, String> entry : headers.entrySet()) {
                connection.setRequestProperty(entry.getKey(), entry.getValue());
            }
        }
        return connection;
    }

    public static byte[] readAll(InputStream inputStream) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[16 * 1024];
        int read;
        while ((read = inputStream.read(chunk)) != -1) {
            buffer.write(chunk, 0, read);
        }
        return buffer.toByteArray();
    }

    static byte[] get(String url, Map<String, String> headers) throws IOException {
        HttpURLConnection connection = open(url, "GET", headers, CONNECT_TIMEOUT_MS, READ_TIMEOUT_MS);
        try {
            int status = connection.getResponseCode();
            if (status >= 400) {
                throw new HttpException(status, url, jsonBody(connection.getContentType(), readError(connection)));
            }
            try (InputStream inputStream = connection.getInputStream()) {
                return readAll(inputStream);
            }
        } finally {
            connection.disconnect();
        }
    }

    static String send(String url, String method, Map<String, String> headers, String jsonBody) throws IOException {
        Map<String, String> all = headers != null ? new HashMap<>(headers) : new HashMap<String, String>();
        if (jsonBody != null) {
            all.put("Content-Type", "application/json");
        }
        HttpURLConnection connection = open(url, method, all, CONNECT_TIMEOUT_MS, READ_TIMEOUT_MS);
        try {
            if (jsonBody != null) {
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(jsonBody.getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            if (status >= 400) {
                throw new HttpException(status, url, jsonBody(connection.getContentType(), readError(connection)));
            }
            try (InputStream inputStream = connection.getInputStream()) {
                return new String(readAll(inputStream), StandardCharsets.UTF_8);
            }
        } finally {
            connection.disconnect();
        }
    }

    public static String readError(HttpURLConnection connection) {
        try (InputStream errorStream = connection.getErrorStream()) {
            if (errorStream == null) {
                return "";
            }
            return new String(readAll(errorStream), StandardCharsets.UTF_8);
        } catch (IOException ex) {
            return "";
        }
    }
}
