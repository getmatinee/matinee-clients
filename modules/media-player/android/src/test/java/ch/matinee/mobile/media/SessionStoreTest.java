// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The resumption-row write throttle that spares SharedPreferences a write per second, and the keys a sign-out takes with it

package ch.matinee.mobile.media;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.Test;

public class SessionStoreTest {

    private static final class RecordingEditor implements SharedPreferences.Editor {

        final List<String> removed = new ArrayList<>();

        @Override
        public SharedPreferences.Editor remove(String key) {
            removed.add(key);
            return this;
        }

        @Override
        public SharedPreferences.Editor putString(String key, String value) {
            return this;
        }

        @Override
        public SharedPreferences.Editor putStringSet(String key, Set<String> values) {
            return this;
        }

        @Override
        public SharedPreferences.Editor putInt(String key, int value) {
            return this;
        }

        @Override
        public SharedPreferences.Editor putLong(String key, long value) {
            return this;
        }

        @Override
        public SharedPreferences.Editor putFloat(String key, float value) {
            return this;
        }

        @Override
        public SharedPreferences.Editor putBoolean(String key, boolean value) {
            return this;
        }

        @Override
        public SharedPreferences.Editor clear() {
            return this;
        }

        @Override
        public boolean commit() {
            return true;
        }

        @Override
        public void apply() {
        }
    }

    @Test
    public void signingOutDropsTheTokenAndTheResumptionRow() {
        RecordingEditor editor = new RecordingEditor();
        SessionStore.clearSignedOut(editor);
        assertTrue(editor.removed.contains("token"));
        assertTrue(editor.removed.contains("last_media_id"));
        assertTrue(editor.removed.contains("last_title"));
        assertTrue(editor.removed.contains("last_artist"));
        assertTrue(editor.removed.contains("last_artwork"));
    }

    @Test
    public void signingOutKeepsTheOriginAndTheDeviceSettings() {
        RecordingEditor editor = new RecordingEditor();
        SessionStore.clearSignedOut(editor);
        assertFalse(editor.removed.contains("base_url"));
        assertFalse(editor.removed.contains("device_id"));
        assertFalse(editor.removed.contains("stream_quality"));
        assertFalse(editor.removed.contains("volume_leveling"));
    }

    @Test
    public void aTrackChangeAlwaysWrites() {
        assertTrue(SessionStore.rememberWorthy("file-2", "file-1", 0, 500_000));
        assertTrue(SessionStore.rememberWorthy("file-1", null, 0, 0));
    }

    @Test
    public void ordinaryTickerSecondsDoNotWrite() {
        assertFalse(SessionStore.rememberWorthy("file-1", "file-1", 31_000, 30_000));
    }

    @Test
    public void aFullStepOfPlayedTimeWrites() {
        assertTrue(SessionStore.rememberWorthy("file-1", "file-1", 60_000, 30_000));
    }

    @Test
    public void aBackwardsSeekPastTheStepWritesToo() {
        assertTrue(SessionStore.rememberWorthy("file-1", "file-1", 0, 45_000));
    }

    @Test
    public void credentialSnapshotsStayWithTheirOwnerAndLateRejectionKeepsTheReplacement() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext("https://first.test/", "first-user", "mtk_first", "device", "original", null);
        SessionStore.Credentials first = store.credentials();
        store.putContext("https://second.test", "second-user", "mtk_second", "device", "original", null);
        store.clearToken(first);
        assertEquals("https://first.test", first.baseUrl);
        assertEquals("first-user", first.userId);
        assertEquals("mtk_first", first.token);
        assertEquals("mtk_second", store.credentials().token);
        store.clearToken(null);
        assertNull(store.credentials());
    }

    // Car requests answered 401 drop only the device token, so the account's downloads keep running
    @Test
    public void aRejectedTokenKeepsTheAccountAndSigningOutDropsIt() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext("https://server.test", "user", "mtk_car", "device", "original", null);
        String owner = "[\"https://server.test\",\"user\"]";
        store.clearToken(store.credentials());
        assertNull(store.credentials());
        assertTrue(store.ownsAccount(owner));
        assertFalse(store.ownsAccount("[\"https://server.test\",\"other\"]"));
        store.clearToken(null);
        assertFalse(store.ownsAccount(owner));
    }

    @Test
    public void everyStoredContextAndSignOutReachesTheAccountListeners() {
        int[] calls = {0};
        SessionStore.onAccountChanged(() -> calls[0]++);
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext("https://server.test", "user", "mtk_device", "device", "original", null);
        assertEquals(1, calls[0]);
        store.clearToken(null);
        assertEquals(2, calls[0]);
    }

    @Test
    public void signOutAndAnAccountSwitchForgetTheKidsPolicy() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        String kids = "{\"active\":true,\"maxAge\":6,\"libraryIds\":[\"kids-lib\"],\"pending\":false}";
        store.putContext("https://server.test", "child", "mtk_child", "device", "original", kids);
        assertTrue(store.kids().allows("music", "kids-lib", null));
        assertFalse(store.kids().allows("music", "adult-lib", null));
        store.clearToken(store.credentials());
        assertTrue("a rejected token keeps the account and its kids mode", store.kids().active);
        store.clearToken(null);
        assertTrue(store.kids().pending);
        store.putContext("https://server.test", "child", "mtk_child", "device", "original", kids);
        store.putContext("https://server.test", "parent", "mtk_parent", "device", "original", null);
        assertTrue("the next account never inherits the last one's policy", store.kids().pending);
        store.putContext("https://server.test", "child", "mtk_child", "device", "original", kids);
        store.putContext("https://server.test", "parent", "mtk_parent", "device", "original", "null");
        assertTrue(store.kids().allows("movie", "adult-lib", 18));
    }

    @Test
    public void changingOwnerCannotAdoptAnOldDeviceTokenWhenTheNewTokenIsInvalid() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext("https://server.test", "first-user", "mtk_first", "device", "original", null);
        store.putContext("https://server.test", "second-user", "invalid-jwt", "device", "original", null);
        assertNull(store.credentials());
    }
}
