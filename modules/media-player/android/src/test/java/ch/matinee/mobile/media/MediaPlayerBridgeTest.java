// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Bridge state payload, queue landing and the Capacitor session hand-over, where isPlaying survives a buffering dip and a restored queue comes back paused

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import androidx.media3.common.Player;
import expo.modules.core.arguments.MapArguments;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class MediaPlayerBridgeTest {

    @Test
    public void expiryReasonsReachTheApp() {
        for (String reason : new String[]{"stopped", "superseded", "paused"}) {
            Map<String, Object> error = MediaPlayerBridge.errorPayload("expired", null, reason);
            assertEquals("expired", error.get("kind"));
            assertEquals(reason, error.get("reason"));
            assertFalse(error.containsKey("limit"));
        }
        assertEquals("2", MediaPlayerBridge.errorPayload("limit", "2", null).get("limit"));
    }

    private static Map<String, Object> payload(boolean playWhenReady, int playbackState, double positionSeconds) {
        return MediaPlayerBridge.statePayload(
            playWhenReady,
            playbackState,
            0,
            positionSeconds,
            180,
            Player.REPEAT_MODE_OFF,
            false,
            "off"
        );
    }

    @Test
    public void aBufferingDipDoesNotFlipThePlayButton() {
        Map<String, Object> state = payload(true, Player.STATE_BUFFERING, 12);
        assertEquals(true, state.get("isPlaying"));
        assertEquals(true, state.get("loading"));
    }

    @Test
    public void readyAndPausedReadAsTheyAre() {
        assertEquals(true, payload(true, Player.STATE_READY, 12).get("isPlaying"));
        assertEquals(false, payload(true, Player.STATE_READY, 12).get("loading"));
        assertEquals(false, payload(false, Player.STATE_READY, 12).get("isPlaying"));
    }

    @Test
    public void identicalStatesShareOneFingerprintAndAMovedPositionDoesNot() {
        String first = payload(true, Player.STATE_BUFFERING, 12).toString();
        String second = payload(true, Player.STATE_BUFFERING, 12).toString();
        assertEquals(first, second);
        assertNotEquals(first, payload(true, Player.STATE_BUFFERING, 13).toString());
    }

    @Test
    public void repeatModesMapToTheWireNames() {
        assertEquals("off", MediaPlayerBridge.repeatModeName(Player.REPEAT_MODE_OFF));
        assertEquals("all", MediaPlayerBridge.repeatModeName(Player.REPEAT_MODE_ALL));
        assertEquals("one", MediaPlayerBridge.repeatModeName(Player.REPEAT_MODE_ONE));
    }

    @Test
    public void anAppBuiltShuffleReportsItsDisplayModeNotThePlayerFlag() {
        assertEquals("album", MediaPlayerBridge.shuffleModeName(false, "album"));
        assertEquals("off", MediaPlayerBridge.shuffleModeName(false, "off"));
    }

    @Test
    public void aHeadUnitShuffleReportsAsAll() {
        assertEquals("all", MediaPlayerBridge.shuffleModeName(true, "off"));
    }

    private static List<Track> tracks(String... fileIds) throws JSONException {
        List<Track> tracks = new ArrayList<>();
        for (String fileId : fileIds) {
            JSONObject json = new JSONObject();
            json.put("mediaFileId", fileId);
            tracks.add(Track.fromWeb(json));
        }
        return tracks;
    }

    @Test
    public void aRestoredQueueLandsPausedOnTheSavedPositionEvenOverTheSameEntry() throws JSONException {
        MediaPlayerBridge.QueueLoad load = MediaPlayerBridge.QueueLoad.of("f2", tracks("f1", "f2", "f3"), 1, 73.25, true);
        assertEquals(MediaPlayerBridge.QueueLoad.Mode.REPLACE, load.mode);
        assertEquals(1, load.startIndex);
        assertEquals(73250, load.startPositionMs);
        assertTrue(load.paused);
    }

    @Test
    public void aQueueBuiltAroundThePlayingEntryOnlyReordersIt() throws JSONException {
        MediaPlayerBridge.QueueLoad load = MediaPlayerBridge.QueueLoad.of("f2", tracks("f1", "f2", "f3"), 1, 0, false);
        assertEquals(MediaPlayerBridge.QueueLoad.Mode.REORDER, load.mode);
        assertFalse(load.paused);
    }

    @Test
    public void aDifferentEntryReplacesTheTimelineAndKeepsThePlayIntent() throws JSONException {
        MediaPlayerBridge.QueueLoad load = MediaPlayerBridge.QueueLoad.of("f9", tracks("f1", "f2"), 5, -3, false);
        assertEquals(MediaPlayerBridge.QueueLoad.Mode.REPLACE, load.mode);
        assertEquals(1, load.startIndex);
        assertEquals(0, load.startPositionMs);
        assertFalse(load.paused);
    }

    @Test
    public void bridgedTracksKeepEveryFieldAndDropEntriesWithoutAFile() {
        Map<String, Object> first = new HashMap<>();
        first.put("mediaFileId", "f1");
        first.put("trackTitle", "One");
        first.put("trackNumber", 3.0);
        Map<String, Object> nameless = new HashMap<>();
        nameless.put("trackTitle", "No file");
        List<Track> tracks = MediaPlayerBridge.tracksOf(Arrays.asList(first, nameless, null));
        assertEquals(1, tracks.size());
        assertEquals("f1", tracks.get(0).mediaFileId);
        Map<String, Object> back = JsonValues.toMap(tracks.get(0).json);
        assertEquals("One", back.get("trackTitle"));
        assertEquals(3.0, back.get("trackNumber"));
    }

    @Test
    public void repeatWireNamesRoundTrip() {
        for (String mode : new String[]{"off", "all", "one"}) {
            assertEquals(mode, MediaPlayerBridge.repeatModeName(MediaPlayerBridge.repeatModeOf(mode)));
        }
        assertEquals(Player.REPEAT_MODE_OFF, MediaPlayerBridge.repeatModeOf("bogus"));
    }

    @Test
    public void theCapacitorDeviceSessionCarriesOver() {
        MemoryPreferences memory = new MemoryPreferences();
        memory.values.put("base_url", "https://server.test");
        memory.values.put("user_id", "user");
        memory.values.put("token", "mtk_device");
        memory.values.put("device_id", "device-1");
        Map<String, Object> session = MediaPlayerBridge.legacySession(new SessionStore(memory.prefs));
        assertEquals("https://server.test", session.get("baseUrl"));
        assertEquals("user", session.get("userId"));
        assertEquals("mtk_device", session.get("token"));
        assertEquals("device-1", session.get("deviceId"));
    }

    @Test
    public void aSessionTokenThatIsNoDeviceTokenIsRefused() {
        MemoryPreferences memory = new MemoryPreferences();
        memory.values.put("base_url", "https://server.test");
        memory.values.put("user_id", "user");
        memory.values.put("token", "eyJhbGciOiJIUzI1NiJ9.session");
        assertNull(MediaPlayerBridge.legacySession(new SessionStore(memory.prefs)));
    }

    @Test
    public void theInstallationIdCarriesOverWithoutAUsableSession() {
        MemoryPreferences memory = new MemoryPreferences();
        memory.values.put("base_url", "https://server.test");
        memory.values.put("user_id", "user");
        memory.values.put("token", "eyJhbGciOiJIUzI1NiJ9.session");
        memory.values.put("device_id", "device-1");
        Map<String, Object> session = MediaPlayerBridge.legacySession(new SessionStore(memory.prefs));
        assertEquals("device-1", session.get("deviceId"));
        assertEquals("", session.get("token"));
        assertEquals("", session.get("baseUrl"));
        assertEquals("", session.get("userId"));
    }

    @Test
    public void noLegacySessionWithoutAnAccountOrAToken() {
        MemoryPreferences memory = new MemoryPreferences();
        assertNull(MediaPlayerBridge.legacySession(new SessionStore(memory.prefs)));
        memory.values.put("base_url", "https://server.test");
        memory.values.put("token", "mtk_device");
        assertNull(MediaPlayerBridge.legacySession(new SessionStore(memory.prefs)));
    }

    @Test
    public void aRememberedPositionReachesOnlyTheAccountThatPlayedIt() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        PositionMemory positions = new PositionMemory(new MemoryPreferences().prefs);
        assertNull(MediaPlayerBridge.rememberedPosition(store, positions, "book"));
        store.putContext("https://server.test", "listener", "mtk_device", "device-1", "original", null);
        positions.record(store.credentials().scope(), "book", "chapter-3", 754.5, true, 1_800_000_000_000L);
        Map<String, Object> remembered = MediaPlayerBridge.rememberedPosition(store, positions, "book");
        assertEquals(Arrays.asList("mediaFileId", "positionSeconds", "watched", "at"), new ArrayList<>(remembered.keySet()));
        assertEquals("chapter-3", remembered.get("mediaFileId"));
        assertEquals(754.5, remembered.get("positionSeconds"));
        assertEquals(true, remembered.get("watched"));
        assertEquals(1_800_000_000_000.0, remembered.get("at"));
        assertNull(MediaPlayerBridge.rememberedPosition(store, positions, "other-book"));
        store.putContext("https://server.test", "someone-else", "mtk_other", "device-1", "original", null);
        assertNull(MediaPlayerBridge.rememberedPosition(store, positions, "book"));
    }

    private static Map<String, Object> sessionContext() {
        Map<String, Object> context = new HashMap<>();
        context.put("baseUrl", "https://server.test");
        context.put("userId", "child");
        context.put("token", "mtk_child");
        context.put("deviceId", "device-1");
        context.put("quality", "original");
        context.put("volumeLeveling", false);
        return context;
    }

    @Test
    public void aKidsPolicyWithoutAnAgeLimitReachesTheStore() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        Map<String, Object> kids = new HashMap<>();
        kids.put("active", true);
        kids.put("maxAge", null);
        kids.put("libraryIds", new ArrayList<>(Collections.singletonList("kids-lib")));
        kids.put("pending", false);
        Map<String, Object> context = sessionContext();
        context.put("kids", kids);
        MediaPlayerBridge.putSessionContext(store, new MapArguments(context));
        assertEquals("mtk_child", store.token());
        assertFalse(store.volumeLeveling());
        assertTrue(store.kids().allows("music", "kids-lib", null));
        assertFalse(store.kids().allows("music", "adult-lib", null));
        assertFalse("no age limit admits no rated video", store.kids().allows("movie", "kids-lib", 6));
    }

    @Test
    public void aKidsKeySentAsNullIsNoPolicyAndOneNeverSentHidesEverything() {
        SessionStore unsent = new SessionStore(new MemoryPreferences().prefs);
        MediaPlayerBridge.putSessionContext(unsent, new MapArguments(sessionContext()));
        assertTrue(unsent.kids().pending);
        SessionStore none = new SessionStore(new MemoryPreferences().prefs);
        Map<String, Object> context = sessionContext();
        context.put("kids", null);
        MediaPlayerBridge.putSessionContext(none, new MapArguments(context));
        assertFalse(none.kids().pending);
        assertTrue(none.kids().allows("movie", "adult-lib", 18));
        context.put("token", "");
        MediaPlayerBridge.putSessionContext(none, new MapArguments(context));
        assertEquals("an empty token signs the media layer out", "", none.token());
    }

    @Test
    public void anEmptyQueueClears() throws JSONException {
        assertEquals(MediaPlayerBridge.QueueLoad.Mode.CLEAR, MediaPlayerBridge.QueueLoad.of(null, Collections.emptyList(), 0, 10, true).mode);
    }
}
