// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One missing file must not stop the queue, and a queue of missing files must not spin

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.Timeline;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaLibraryService.MediaLibrarySession;
import java.io.IOException;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class MissingTracksTest {

    private static final class Queue extends Timeline {

        final int count;

        Queue(int count) { this.count = count; }

        @Override
        public int getWindowCount() { return count; }

        @Override
        public Window getWindow(int index, Window window, long projectionUs) { throw new AssertionError(); }

        @Override
        public int getPeriodCount() { return count; }

        @Override
        public Period getPeriod(int index, Period period, boolean setIds) { throw new AssertionError(); }

        @Override
        public int getIndexOfPeriod(Object uid) { throw new AssertionError(); }

        @Override
        public Object getUidOfPeriod(int index) { throw new AssertionError(); }
    }

    private static final class Deck {

        final List<MediaItem> items = new ArrayList<>();
        final List<String> calls = new ArrayList<>();
        int index;
        int repeat = Player.REPEAT_MODE_OFF;

        Deck(int index, String... fileIds) throws Exception {
            this.index = index;
            SessionStore store = new SessionStore(new MemoryPreferences().prefs);
            OfflineCatalog catalog = new OfflineCatalog(RuntimeEnvironment.getApplication());
            for (String id : fileIds) {
                items.add(MediaItems.of(Track.fromWeb(new JSONObject().put("mediaFileId", id).put("mediaType", "music")), store, catalog));
            }
        }

        ExoPlayer player() {
            return (ExoPlayer) Proxy.newProxyInstance(ExoPlayer.class.getClassLoader(), new Class<?>[]{ExoPlayer.class}, (proxy, method, args) -> {
                switch (method.getName()) {
                    case "getCurrentTimeline": return new Queue(items.size());
                    case "getMediaItemCount": return items.size();
                    case "getRepeatMode": return repeat;
                    case "getShuffleModeEnabled": return false;
                    case "getCurrentMediaItemIndex": return index;
                    case "getCurrentMediaItem": return items.get(index);
                    case "getCurrentPosition": return 60_000L;
                    case "getMediaItemAt": return items.get((int) args[0]);
                    case "seekTo":
                        index = (int) args[0];
                        calls.add("seek " + index + " at " + args[1]);
                        return null;
                    case "prepare":
                    case "pause":
                        calls.add(method.getName());
                        return null;
                    default: throw new AssertionError(method.getName());
                }
            });
        }
    }

    private static MissingTracks missing(String... fileIds) {
        MissingTracks missing = new MissingTracks();
        for (String id : fileIds) missing.add(id);
        return missing;
    }

    @Test
    public void theNextTrackWithAFileIsChosen() throws Exception {
        assertEquals(1, missing("a").next(new Deck(0, "a", "b", "c").player()));
        assertEquals(2, missing("a", "b").next(new Deck(0, "a", "b", "c").player()));
    }

    @Test
    public void onlyRepeatAllGoesBackToTheStart() throws Exception {
        Deck deck = new Deck(2, "a", "b", "c");
        assertEquals(C.INDEX_UNSET, missing("c").next(deck.player()));
        deck.repeat = Player.REPEAT_MODE_ONE;
        assertEquals(C.INDEX_UNSET, missing("c").next(deck.player()));
        deck.index = 1;
        assertEquals("repeat one leaves the missing track", 2, missing("b").next(deck.player()));
        deck.repeat = Player.REPEAT_MODE_ALL;
        deck.index = 2;
        assertEquals(0, missing("c").next(deck.player()));
        assertEquals(1, missing("c", "a").next(deck.player()));
    }

    @Test
    public void aQueueOfMissingTracksEndsOnRepeatAllToo() throws Exception {
        Deck deck = new Deck(1, "a", "b", "a");
        deck.repeat = Player.REPEAT_MODE_ALL;
        assertEquals(C.INDEX_UNSET, missing("a", "b").next(deck.player()));
        assertEquals(C.INDEX_UNSET, missing().next(new Deck(0).player()));
    }

    @Test
    public void onlyMatinees404CountsAsAMissingFile() {
        String body = "{\"error\":\"The server cannot find this file in storage\",\"code\":\"detailCommon.fileMissing\"}";
        assertTrue(StreamResolver.fileGone(404, body));
        assertFalse("a proxy in front of a stopped server", StreamResolver.fileGone(404, ""));
        assertFalse("a proxy that answers JSON of its own", StreamResolver.fileGone(404, "{\"message\":\"no route\"}"));
        assertFalse(StreamResolver.fileGone(403, body));
        assertFalse(StreamResolver.fileGone(503, body));
    }

    private MatineeMediaService service;

    @After
    public void releaseSession() {
        if (service != null) ((MediaLibrarySession) ReflectionHelpers.getField(service, "session")).release();
    }

    private Player.Listener events(Deck deck) throws Exception {
        service = Robolectric.buildService(MatineeMediaService.class).create().get();
        ExoPlayer player = deck.player();
        ReflectionHelpers.setField(service, "exoPlayer", player);
        ReflectionHelpers.setField(service, "player", new TransportPlayer(player));
        var constructor = Class.forName(MatineeMediaService.class.getName() + "$PlayerEvents").getDeclaredConstructor(MatineeMediaService.class);
        constructor.setAccessible(true);
        return (Player.Listener) constructor.newInstance(service);
    }

    private static PlaybackException failure(IOException cause) {
        return new PlaybackException("Source error", cause, PlaybackException.ERROR_CODE_IO_UNSPECIFIED);
    }

    @Test
    public void playbackMovesPastMissingTracksAndPausesWhenNoneIsLeft() throws Exception {
        Deck deck = new Deck(0, "a", "b", "c");
        Player.Listener events = events(deck);
        events.onPlayerError(failure(new StreamResolver.FileGoneException()));
        assertEquals(List.of("seek 1 at 0", "prepare"), deck.calls);
        events.onPlayerError(failure(new StreamResolver.FileGoneException()));
        deck.calls.clear();
        events.onPlayerError(failure(new StreamResolver.FileGoneException()));
        assertEquals("the last one stays where it is", List.of("pause"), deck.calls);
    }

    @Test
    public void aStreamThatIsGivenUpIsPaused() throws Exception {
        Deck deck = new Deck(0, "a", "b");
        Player.Listener events = events(deck);
        for (int attempt = 0; attempt < RetryBudget.MAX_ATTEMPTS; attempt++) events.onPlayerError(failure(new IOException("connection reset")));
        assertEquals("the retries are still waiting", List.of(), deck.calls);
        events.onPlayerError(failure(new IOException("connection reset")));
        assertEquals(List.of("pause"), deck.calls);
        deck.calls.clear();
        events.onPlayerError(failure(new StreamResolver.StreamLimitException("2")));
        assertEquals(List.of("pause"), deck.calls);
    }
}
