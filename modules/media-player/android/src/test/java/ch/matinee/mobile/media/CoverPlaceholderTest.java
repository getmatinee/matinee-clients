// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The car, the notification and Bluetooth show the bundled Matinee cover where a track, album or row has none or its cover fails to load

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.ContentResolver;
import android.content.Context;
import android.graphics.Bitmap;
import android.net.Uri;
import androidx.media3.common.MediaItem;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class CoverPlaceholderTest {

    private static final String SERVER = "https://server.test";

    private final Context context = RuntimeEnvironment.getApplication();
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @After
    public void tearDown() {
        SessionStore.useAssetTokens(null);
        executor.shutdownNow();
    }

    private static SessionStore signedIn() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext(SERVER, "account-a", "mtk_test", "phone", null, null);
        return store;
    }

    private static MediaItem withArtwork(MediaItem item, Uri artwork) {
        return item.buildUpon().setMediaMetadata(item.mediaMetadata.buildUpon().setArtworkUri(artwork).build()).build();
    }

    @Test
    public void theServerCoverWinsOverThePlaceholderAndNoCoverAtAllGivesThePlaceholder() throws Exception {
        SessionStore store = signedIn();
        OfflineCatalog catalog = new OfflineCatalog(context);
        Uri placeholder = catalog.placeholderUri();

        assertEquals(SERVER + "/covers/a.jpg", MediaItems.artworkUri(OfflineCatalogTest.track("album-1", SERVER + "/covers/a.jpg"), store, catalog, 480).toString());
        assertEquals("a track without a poster", placeholder, MediaItems.of(OfflineCatalogTest.track("album-1", ""), store, catalog).mediaMetadata.artworkUri);
        assertEquals("a server path before the asset token arrived", placeholder,
            MediaItems.artworkUri(OfflineCatalogTest.track("album-1", "/api/assets?path=a.jpg"), store, catalog, 480));
    }

    @Test
    public void thePlaceholderIsAResourceAddressAnyAppCanOpenWithoutAGrant() throws Exception {
        Uri placeholder = new OfflineCatalog(context).placeholderUri();
        assertEquals(ContentResolver.SCHEME_ANDROID_RESOURCE, placeholder.getScheme());
        assertEquals(context.getPackageName(), placeholder.getAuthority());
        assertEquals("named rather than numbered, so a remembered address survives the next build", Arrays.asList("drawable", "cover_placeholder"),
            placeholder.getPathSegments());
        try (InputStream in = context.getContentResolver().openInputStream(placeholder)) {
            assertNotNull(in);
            assertTrue(in.read() >= 0);
        }
    }

    @Test
    public void theSessionBitmapLoaderReadsThePlaceholderAndFallsBackToItWhenACoverFails() throws Exception {
        SessionStore store = signedIn();
        ArtworkCache artwork = new ArtworkCache(context, executor, store);
        Bitmap placeholder = artwork.loadBitmap(new OfflineCatalog(context).placeholderUri()).get(5, TimeUnit.SECONDS);
        assertNotNull(placeholder);

        Uri unreachable = Uri.parse(OfflineCatalogTest.closedServer() + "/api/assets?path=a.jpg");
        Bitmap fallback = artwork.loadBitmap(unreachable).get(5, TimeUnit.SECONDS);
        assertNotNull("a cover that cannot load shows the placeholder rather than nothing", fallback);
        assertEquals(placeholder.getWidth(), fallback.getWidth());
        assertEquals(placeholder.getHeight(), fallback.getHeight());
    }

    @Test
    public void aCoverThatArrivesLaterReplacesThePlaceholderAndNothingElseRewritesTheQueue() throws Exception {
        SessionStore store = signedIn();
        OfflineCatalog catalog = new OfflineCatalog(context);
        Uri placeholder = catalog.placeholderUri();
        MediaItem stillUncovered = MediaItems.of(OfflineCatalogTest.track("album-1", ""), store, catalog);
        MediaItem coverArrived = withArtwork(MediaItems.of(OfflineCatalogTest.track("album-2", SERVER + "/covers/b.jpg"), store, catalog), placeholder);
        MediaItem tokenLost = withArtwork(MediaItems.of(OfflineCatalogTest.track("album-3", "/api/assets?path=c.jpg"), store, catalog),
            Uri.parse(SERVER + "/api/assets?path=c.jpg&w=480&token=old"));

        List<MediaItem> refreshed = MediaItems.withCurrentArtwork(Arrays.asList(stillUncovered, coverArrived, tokenLost), store, catalog);

        assertNull("a placeholder that stays a placeholder leaves the queue alone", refreshed.get(0));
        assertNotNull(refreshed.get(1));
        assertEquals(SERVER + "/covers/b.jpg", refreshed.get(1).mediaMetadata.artworkUri.toString());
        assertEquals("only the metadata changes", coverArrived.localConfiguration.uri, refreshed.get(1).localConfiguration.uri);
        assertNull("a server cover never gives way to the placeholder because the asset token is missing", refreshed.get(2));
    }

    @Test
    public void aTrackQueuedBeforeTheAssetTokenGetsItsServerCoverWhenTheTokenArrives() throws Exception {
        SessionStore store = signedIn();
        OfflineCatalog catalog = new OfflineCatalog(context);
        MediaItem queued = MediaItems.of(OfflineCatalogTest.track("album-1", "/api/assets?path=a.jpg"), store, catalog);
        assertEquals(catalog.placeholderUri(), queued.mediaMetadata.artworkUri);

        List<MediaItem> refreshed = new ArrayList<>();
        SessionStore.useAssetTokens(new AssetTokenCache(() -> "{\"token\":\"asset-1\",\"expires_at\":\"soon\"}", Runnable::run,
            () -> refreshed.addAll(MediaItems.withCurrentArtwork(Collections.singletonList(queued), store, catalog))));
        store.ensureAssetToken();

        assertEquals(1, refreshed.size());
        assertNotNull("the arriving token rewrites the item that shows the placeholder", refreshed.get(0));
        assertEquals(SERVER + "/api/assets?path=a.jpg&w=480&token=asset-1", refreshed.get(0).mediaMetadata.artworkUri.toString());
    }

    @Test
    public void onlyAlbumsAudiobooksPlaylistsAndTracksShowThePlaceholder() {
        Object[][] cases = {
            {"album/a1", true},
            {"album/a1/t1", true},
            {"audiobook/b1", true},
            {"audiobook/b1/c1", true},
            {"playlist/p1", true},
            {"playlist/p1/t1", true},
            {"favorites", true},
            {"favorites/t1", true},
            {"artist/Abba", false},
            {"genre/g1", false},
            {"albums", false},
            {"playlists", false},
            {"audiobooks", false},
            {"recent", false},
            {"root", false},
        };
        for (Object[] row : cases) {
            assertEquals((String) row[0], row[1], BrowseTree.showsCover((String) row[0]));
        }
    }

    @Test
    public void serverRowsWithoutACoverShowThePlaceholderButCategoriesArtistsAndGenresDoNot() throws Exception {
        SessionStore store = signedIn();
        ServerReachability reachability = ServerReachabilityTest.reachable();
        OfflineCatalog catalog = new OfflineCatalog(context);
        BrowseTree tree = new BrowseTree(context, store, new ApiClient(store, reachability), reachability, catalog,
            new PositionMemory(new MemoryPreferences().prefs));
        JSONArray rows = new JSONArray()
            .put(new JSONObject().put("id", "favorites").put("key", "favorites").put("title", "Favorite tracks").put("browsable", true))
            .put(new JSONObject().put("id", "album/a1").put("title", "Uncovered").put("browsable", true))
            .put(new JSONObject().put("id", "album/a2").put("title", "Covered").put("poster_url", SERVER + "/covers/a2.jpg").put("browsable", true))
            .put(new JSONObject().put("id", "artist/Abba").put("title", "Abba").put("browsable", true))
            .put(new JSONObject().put("id", "genre/g1").put("title", "Pop").put("browsable", true))
            .put(new JSONObject().put("id", "favorites/t1").put("title", "Song").put("playable", true))
            .put(new JSONObject().put("id", "audiobook/b1").put("title", "Book").put("poster_url", JSONObject.NULL).put("playable", true));
        Map<String, Uri> artwork = new HashMap<>();
        for (MediaItem item : tree.parse(new JSONObject().put("items", rows).toString())) {
            artwork.put(item.mediaId, item.mediaMetadata.artworkUri);
        }
        Uri placeholder = catalog.placeholderUri();
        assertNull("a category keeps its tab without a picture", artwork.get("favorites"));
        assertEquals(placeholder, artwork.get("album/a1"));
        assertEquals(SERVER + "/covers/a2.jpg", String.valueOf(artwork.get("album/a2")));
        assertNull("an artist keeps what it shows today", artwork.get("artist/Abba"));
        assertNull(artwork.get("genre/g1"));
        assertEquals(placeholder, artwork.get("favorites/t1"));
        assertEquals(placeholder, artwork.get("audiobook/b1"));

        assertNull("the category the car looks up by id has no picture either", tree.item("favorites").mediaMetadata.artworkUri);
        assertEquals("the album the playing track links to", placeholder, tree.browsable("album/a1", "Uncovered", "").mediaMetadata.artworkUri);
        assertNull(tree.browsable("artist/Abba", "Abba", null).mediaMetadata.artworkUri);
    }

    @Test
    public void downloadedRowsWithoutASavedPosterShowThePlaceholderButTheirCategoriesDoNot() throws Exception {
        String base = OfflineCatalogTest.closedServer();
        BrowseTree tree = OfflineCatalogTest.offlineTree(context, base, new PositionMemory(new MemoryPreferences().prefs), null,
            OfflineCatalogTest.download(context, base, "album-1", "music", "t1"),
            OfflineCatalogTest.download(context, base, "favorites", "playlist", "p1"));
        Uri placeholder = new OfflineCatalog(context).placeholderUri();

        List<MediaItem> root = tree.children(BrowseTree.ROOT_ID);
        assertFalse(root.isEmpty());
        for (MediaItem category : root) {
            assertNull(category.mediaId, category.mediaMetadata.artworkUri);
        }
        assertEquals(placeholder, tree.children("albums").get(0).mediaMetadata.artworkUri);
        assertEquals(placeholder, tree.children("album/album-1").get(0).mediaMetadata.artworkUri);
        MediaItem favorites = tree.children("playlists").get(0);
        assertEquals("favorites", favorites.mediaId);
        assertEquals(placeholder, favorites.mediaMetadata.artworkUri);
    }
}
