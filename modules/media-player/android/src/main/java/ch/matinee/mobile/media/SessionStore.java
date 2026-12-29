// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sole reader and writer of the media layer's credentials and resumption row, so there is one answer to "are we signed in"

package ch.matinee.mobile.media;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.json.JSONArray;

public final class SessionStore {

    static final String PREFS = "matinee_media_session";

    private static final String KEY_BASE_URL = "base_url";
    private static final String KEY_USER_ID = "user_id";
    private static final String KEY_TOKEN = "token";
    private static final String KEY_DEVICE_ID = "device_id";
    private static final String KEY_QUALITY = "stream_quality";
    private static final String KEY_VOLUME_LEVELING = "volume_leveling";
    private static final String KEY_LAST_MEDIA_ID = "last_media_id";
    private static final String KEY_LAST_FILE_ID = "last_file_id";
    private static final String KEY_LAST_TITLE = "last_title";
    private static final String KEY_LAST_ARTIST = "last_artist";
    private static final String KEY_LAST_ARTWORK = "last_artwork";
    private static final String KEY_LAST_POSITION = "last_position_ms";
    static final String KEY_KIDS = "kids_policy";

    // Session JWTs live for a day, and a car reconnecting after that would fail every request without saying why
    static boolean isDeviceToken(String token) {
        return token != null && token.startsWith("mtk_");
    }

    // The resumption row only needs a coarse position, so it is rewritten on a track change or after this much play
    static final long REMEMBER_STEP_MS = 30_000;

    static boolean rememberWorthy(String fileId, String lastFileId, long positionMs, long lastPositionMs) {
        if (!fileId.equals(lastFileId)) {
            return true;
        }
        return Math.abs(positionMs - lastPositionMs) >= REMEMBER_STEP_MS;
    }

    private final SharedPreferences prefs;

    private static final List<Runnable> accountListeners = new CopyOnWriteArrayList<>();

    // Runs on the writer's thread after every stored context or cleared token, which the download queue uses to drop another account's jobs
    public static void onAccountChanged(Runnable listener) {
        accountListeners.add(listener);
    }

    private static void accountChanged() {
        for (Runnable listener : accountListeners) {
            listener.run();
        }
    }

    // Attached by the service, which owns the executor, and shared process-wide so a queue the app hands over carries the same asset token
    private static volatile AssetTokenCache assetTokens;

    public SessionStore(Context context) {
        this(context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE));
    }

    SessionStore(SharedPreferences prefs) {
        this.prefs = prefs;
    }

    static void useAssetTokens(AssetTokenCache cache) {
        assetTokens = cache;
    }

    // Null when only the device token is available
    String imageToken() {
        AssetTokenCache cache = assetTokens;
        return cache != null ? cache.imageToken(token()) : null;
    }

    void ensureAssetToken() {
        AssetTokenCache cache = assetTokens;
        if (cache != null) {
            cache.ensure(token());
        }
    }

    // Runs on the main thread when the account or its token changes. The preferences only hold the listener weakly
    SharedPreferences.OnSharedPreferenceChangeListener watchAccount(Runnable onChange) {
        SharedPreferences.OnSharedPreferenceChangeListener listener = (changed, key) -> {
            if (key == null || KEY_USER_ID.equals(key) || KEY_BASE_URL.equals(key) || KEY_TOKEN.equals(key) || KEY_KIDS.equals(key)) {
                onChange.run();
            }
        };
        prefs.registerOnSharedPreferenceChangeListener(listener);
        return listener;
    }

    void unwatchAccount(SharedPreferences.OnSharedPreferenceChangeListener listener) {
        prefs.unregisterOnSharedPreferenceChangeListener(listener);
    }

    boolean isReady() {
        return credentials() != null;
    }

    static final class Credentials {
        final String baseUrl;
        final String userId;
        final String token;
        final String deviceId;

        Credentials(String baseUrl, String userId, String token, String deviceId) {
            this.baseUrl = baseUrl;
            this.userId = userId;
            this.token = token;
            this.deviceId = deviceId;
        }

        boolean owns(String encoded) {
            try {
                JSONArray owner = new JSONArray(encoded);
                return owner.length() == 2 && baseUrl.equals(owner.getString(0)) && userId.equals(owner.getString(1));
            } catch (Exception ignored) {
                return false;
            }
        }

        String scope() {
            return baseUrl + "\n" + userId;
        }
    }

    // Downloads belong to the account, not the device token, which a rejected car request drops while the app session stays valid
    public boolean ownsAccount(String owner) {
        synchronized (SessionStore.class) {
            String userId = prefs.getString(KEY_USER_ID, "");
            if (baseUrl().isEmpty() || userId.isEmpty()) return false;
            return new Credentials(baseUrl(), userId, "", "").owns(owner);
        }
    }

    Credentials credentials() {
        synchronized (SessionStore.class) {
            String userId = prefs.getString(KEY_USER_ID, "");
            if (baseUrl().isEmpty() || userId.isEmpty() || token().isEmpty()) return null;
            return new Credentials(baseUrl(), userId, token(), deviceId());
        }
    }

    String baseUrl() {
        return prefs.getString(KEY_BASE_URL, "");
    }

    String token() {
        return prefs.getString(KEY_TOKEN, "");
    }

    String deviceId() {
        return prefs.getString(KEY_DEVICE_ID, "");
    }

    String quality() {
        return prefs.getString(KEY_QUALITY, "original");
    }

    // Mirrors the account setting so a car queue started with the app closed levels as the app would, on by default like a fresh account
    boolean volumeLeveling() {
        return prefs.getBoolean(KEY_VOLUME_LEVELING, true);
    }

    void putVolumeLeveling(boolean enabled) {
        prefs.edit().putBoolean(KEY_VOLUME_LEVELING, enabled).apply();
    }

    // kids is the JSON text of the context's kids value, and null when the context carried no such key
    void putContext(String baseUrl, String userId, String token, String deviceId, String quality, String kids) {
        synchronized (SessionStore.class) {
            SharedPreferences.Editor editor = prefs.edit();
            String trimmed = baseUrl == null ? baseUrl() : baseUrl.replaceAll("/+$", "");
            if (!trimmed.equals(baseUrl()) || (userId != null && !userId.equals(prefs.getString(KEY_USER_ID, "")))) {
                clearSignedOut(editor);
            }
            if (userId != null) editor.putString(KEY_USER_ID, userId);
            if (baseUrl != null) {
                editor.putString(KEY_BASE_URL, trimmed);
            }
            if (isDeviceToken(token)) {
                editor.putString(KEY_TOKEN, token);
            }
            if (deviceId != null && !deviceId.isEmpty()) {
                editor.putString(KEY_DEVICE_ID, deviceId);
            }
            putQuality(editor, quality);
            if (kids != null) {
                editor.putString(KEY_KIDS, kids);
            }
            editor.apply();
        }
        accountChanged();
    }

    KidsPolicy kids() {
        return KidsPolicy.parse(prefs.getString(KEY_KIDS, null));
    }

    void putQuality(String quality) {
        SharedPreferences.Editor editor = prefs.edit();
        putQuality(editor, quality);
        editor.apply();
    }

    private void putQuality(SharedPreferences.Editor editor, String quality) {
        if (quality != null && !quality.isEmpty()) {
            editor.putString(KEY_QUALITY, quality);
        }
    }

    // null expected is a sign-out that forgets the account, while a rejected token keeps it so its downloads carry on
    void clearToken(Credentials expected) {
        synchronized (SessionStore.class) {
            Credentials current = credentials();
            if (expected != null && (current == null || !expected.scope().equals(current.scope()) || !expected.token.equals(current.token))) return;
            AssetTokenCache cache = assetTokens;
            if (cache != null) {
                cache.clear();
            }
            SharedPreferences.Editor editor = prefs.edit();
            (expected == null ? clearSignedOut(editor) : clearRejected(editor)).apply();
        }
        accountChanged();
    }

    static SharedPreferences.Editor clearSignedOut(SharedPreferences.Editor editor) {
        return clearRejected(editor).remove(KEY_USER_ID).remove(KEY_KIDS);
    }

    // The resumption row goes with the token, or the system media card keeps offering a signed-out user's last title
    static SharedPreferences.Editor clearRejected(SharedPreferences.Editor editor) {
        return editor
            .remove(KEY_TOKEN)
            .remove(KEY_LAST_MEDIA_ID)
            .remove(KEY_LAST_FILE_ID)
            .remove(KEY_LAST_TITLE)
            .remove(KEY_LAST_ARTIST)
            .remove(KEY_LAST_ARTWORK)
            .remove(KEY_LAST_POSITION);
    }

    void rememberPlayed(String mediaId, String fileId, String title, String artist, String artworkUrl, long positionMs) {
        if (mediaId == null || mediaId.isEmpty()) {
            return;
        }
        prefs
            .edit()
            .putString(KEY_LAST_MEDIA_ID, mediaId)
            .putString(KEY_LAST_FILE_ID, fileId != null ? fileId : "")
            .putString(KEY_LAST_TITLE, title != null ? title : "")
            .putString(KEY_LAST_ARTIST, artist != null ? artist : "")
            .putString(KEY_LAST_ARTWORK, artworkUrl != null ? artworkUrl : "")
            .putLong(KEY_LAST_POSITION, Math.max(positionMs, 0))
            .apply();
    }

    LastPlayed lastPlayed() {
        String mediaId = prefs.getString(KEY_LAST_MEDIA_ID, "");
        if (mediaId.isEmpty()) {
            return null;
        }
        LastPlayed played = new LastPlayed();
        played.mediaId = mediaId;
        played.title = prefs.getString(KEY_LAST_TITLE, "");
        played.artist = prefs.getString(KEY_LAST_ARTIST, "");
        played.artworkUrl = prefs.getString(KEY_LAST_ARTWORK, "");
        played.positionMs = prefs.getLong(KEY_LAST_POSITION, 0);
        return played;
    }

    static final class LastPlayed {

        String mediaId;
        String title;
        String artist;
        String artworkUrl;
        long positionMs;
    }
}
