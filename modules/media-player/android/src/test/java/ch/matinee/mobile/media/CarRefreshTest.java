// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The car hears that a list changed only while media3 keeps its subscription, and its refetch must not get the cached copy back

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNotSame;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.os.Bundle;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaLibraryService.MediaLibrarySession;
import androidx.media3.session.MediaSession;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class CarRefreshTest {

    private final Context context = RuntimeEnvironment.getApplication();

    private BrowseTree emptyTree() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        ServerReachability reachability = ServerReachabilityTest.reachable();
        return new BrowseTree(context, store, new ApiClient(store, reachability), reachability, new OfflineCatalog(context),
            new PositionMemory(new MemoryPreferences().prefs));
    }

    private static MediaLibrarySession.Callback callback(BrowseTree tree) throws Exception {
        MatineeMediaService service = new MatineeMediaService();
        ReflectionHelpers.setField(service, "browseTree", tree);
        var constructor = Class.forName(MatineeMediaService.class.getName() + "$LibraryCallback").getDeclaredConstructor(MatineeMediaService.class);
        constructor.setAccessible(true);
        return (MediaLibrarySession.Callback) constructor.newInstance(service);
    }

    @Test
    public void theCarStaysSubscribedToTheRootAndEveryCategoryWithNothingCached() throws Exception {
        MediaLibrarySession.Callback callback = callback(emptyTree());
        MediaSession.ControllerInfo car = MediaSession.ControllerInfo.createTestOnlyControllerInfo("com.google.android.projection.gearhead", 0, 0,
            MediaSession.ControllerInfo.LEGACY_CONTROLLER_VERSION, MediaSession.ControllerInfo.LEGACY_CONTROLLER_INTERFACE_VERSION, false, Bundle.EMPTY);
        List<String> nodes = new ArrayList<>(BrowseTree.CATEGORY_TITLES.keySet());
        nodes.add(BrowseTree.ROOT_ID);
        for (String node : nodes) {
            assertEquals(node, LibraryResult.RESULT_SUCCESS, callback.onSubscribe(null, car, node, null).get(5, TimeUnit.SECONDS).resultCode);
            MediaItem item = callback.onGetItem(null, car, node).get(5, TimeUnit.SECONDS).value;
            assertNotNull(node, item);
            assertTrue(node, item.mediaMetadata.isBrowsable);
        }
        assertEquals(context.getString(R.string.media_browse_recent), String.valueOf(emptyTree().item(BrowseTree.RECENT_ID).mediaMetadata.title));
        assertNull("other rows still come from a cached list", emptyTree().item("album/album-1"));
    }

    @Test
    public void aChangedListIsDroppedFromTheCacheBeforeTheCarHearsOfIt() throws Exception {
        String base = OfflineCatalogTest.closedServer();
        BrowseTree tree = OfflineCatalogTest.offlineTree(context, base, new PositionMemory(new MemoryPreferences().prefs), "album/album-1/t1",
            OfflineCatalogTest.download(context, base, "album-1", "music", "t1"));
        List<MediaItem> shown = tree.children(BrowseTree.RECENT_ID);
        assertSame("the cache answers within its window", shown, tree.children(BrowseTree.RECENT_ID));
        assertNotNull(tree.item("album/album-1/t1"));
        List<String> told = new ArrayList<>();
        tree.changed(BrowseTree.RECENT_ID, parentId -> {
            assertNull("the list is gone from the cache when the car is told", tree.item("album/album-1/t1"));
            told.add(parentId);
        });
        assertEquals(List.of(BrowseTree.RECENT_ID), told);
        assertNotSame("the car's refetch builds the list again", shown, tree.children(BrowseTree.RECENT_ID));
    }

    // Switching account or kids mode leaves no list the car subscribed to on the rows it showed before
    @Test
    public void anAccountChangeTellsTheCarOfEveryListItFetched() throws Exception {
        String base = OfflineCatalogTest.closedServer();
        BrowseTree tree = OfflineCatalogTest.offlineTree(context, base, new PositionMemory(new MemoryPreferences().prefs), null,
            OfflineCatalogTest.download(context, base, "album-1", "music", "t1"));
        tree.children(BrowseTree.ROOT_ID);
        List<MediaItem> albums = tree.children("albums");
        tree.children("album/album-1");
        List<String> told = new ArrayList<>();
        tree.clearCache(told::add);
        assertEquals(List.of("root", "albums", "album/album-1"), told);
        assertNotSame("the car's refetch builds the list again", albums, tree.children("albums"));
        told.clear();
        tree.clearCache(told::add);
        assertEquals("the root always hears of it, even when only a list below it was fetched", List.of("root", "albums"), told);
    }

    @Test
    public void anEndedOrClearedQueueCountsAsStoppedPlayback() throws Exception {
        Track track = Track.fromWeb(new JSONObject().put("mediaFileId", "t1").put("albumId", "album-1").put("mediaType", "music"));
        MediaItem current = MediaItems.of(track, new SessionStore(new MemoryPreferences().prefs), new OfflineCatalog(context));
        int[] state = {Player.STATE_READY};
        MediaItem[] item = {current};
        Player player = (Player) Proxy.newProxyInstance(Player.class.getClassLoader(), new Class<?>[]{Player.class}, (proxy, method, args) -> {
            switch (method.getName()) {
                case "getPlaybackState": return state[0];
                case "getCurrentMediaItem": return item[0];
                default: throw new AssertionError(method.getName());
            }
        });
        List<Runnable> due = new ArrayList<>();
        RecentRefresh refresh = new RecentRefresh((task, delayMs) -> due.add(task), () -> {});
        refresh.follow(player);
        assertEquals(1, due.size());
        due.remove(0).run();
        state[0] = Player.STATE_BUFFERING;
        refresh.follow(player);
        assertTrue("buffering the same track is no change", due.isEmpty());
        state[0] = Player.STATE_ENDED;
        refresh.follow(player);
        assertEquals("the ended queue still names its last track", 1, due.size());
        due.remove(0).run();
        state[0] = Player.STATE_READY;
        refresh.follow(player);
        due.remove(0).run();
        state[0] = Player.STATE_IDLE;
        item[0] = null;
        refresh.follow(player);
        assertEquals("a cleared queue stops playback", 1, due.size());
    }
}
