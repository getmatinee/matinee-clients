// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Downloads belong to one server and account pair, and their saved posters reach the lock screen and the car without a network

package ch.matinee.mobile.media;

import static org.junit.Assert.*;

import android.content.ContentResolver;
import android.content.Context;
import android.graphics.Bitmap;
import android.net.Uri;
import androidx.media3.common.MediaItem;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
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
public class OfflineCatalogTest {
    private static final String SERVER = "https://server.test";
    private static final String OWNER = "[\"https://server.test\",\"account-a\"]";
    private static final String POSTER = "matinee/art/storage-album-1-poster.jpg";

    private final Context context = RuntimeEnvironment.getApplication();
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @After
    public void tearDown() {
        executor.shutdownNow();
    }

    @Test
    public void downloadsRequireBothTheServerAndTheAccount() throws Exception {
        SessionStore.Credentials current = new SessionStore.Credentials(SERVER, "account-a", "mtk_test", "phone");
        assertTrue(current.owns(OWNER));
        assertFalse(new SessionStore.Credentials(SERVER, "account-b", "mtk_test", "phone").owns(OWNER));
        assertFalse(new SessionStore.Credentials("https://other.test", "account-a", "mtk_test", "phone").owns(OWNER));
        assertFalse(current.owns(""));
        assertFalse(current.owns("broken"));
    }

    // FileProvider caches its roots statically, and each Robolectric test has its own files directory, so only this test resolves a poster URI
    @Test
    public void aDownloadedAlbumGivesTheSessionItsSavedPosterInsteadOfTheServerCopy() throws Exception {
        writeCatalog(true);
        SessionStore store = signedIn("account-a");
        OfflineCatalog catalog = new OfflineCatalog(context);

        Uri artwork = MediaItems.artworkUri(track("album-1"), store, catalog, 480);
        assertNotNull(artwork);
        assertEquals(ContentResolver.SCHEME_CONTENT, artwork.getScheme());
        assertEquals(context.getPackageName() + ".fileprovider", artwork.getAuthority());
        assertNotNull("the session bitmap loader reads the saved poster from disk", new ArtworkCache(context, executor, store).loadBitmap(artwork).get(5, TimeUnit.SECONDS));
        assertEquals("a video finds its item's poster through its media file", artwork, catalog.posterUriForFile("track-1", store.credentials()));
        assertNull("another account on the same catalog gets nothing", catalog.posterUri("album-1", new SessionStore.Credentials(SERVER, "account-b", "mtk_test", "phone")));
        assertEquals("switching back finds the poster again", artwork, catalog.posterUri("album-1", store.credentials()));

        Uri streamed = MediaItems.artworkUri(track("album-2"), store, catalog, 480);
        assertNotNull(streamed);
        assertTrue("an album that was not downloaded keeps the server copy", streamed.toString().startsWith(SERVER + "/api/assets"));

        MediaItem queuedBeforeTheDownload = withArtwork(MediaItems.of(track("album-1"), store, catalog), Uri.parse(SERVER + "/api/assets?path=album-1.jpg"));
        List<MediaItem> refreshed = MediaItems.withCurrentArtwork(Collections.singletonList(queuedBeforeTheDownload), store, catalog);
        assertEquals("a track queued before its album finished downloading picks up the saved poster", artwork, refreshed.get(0).mediaMetadata.artworkUri);

        Uri uncovered = MediaItems.artworkUri(track("album-2", ""), store, catalog, 480);
        assertEquals("a track with neither a download nor a server cover shows the placeholder", catalog.placeholderUri(), uncovered);
        MediaItem queuedWithoutACover = withArtwork(MediaItems.of(track("album-1"), store, catalog), uncovered);
        assertEquals("a saved poster replaces the placeholder", artwork,
            MediaItems.withCurrentArtwork(Collections.singletonList(queuedWithoutACover), store, catalog).get(0).mediaMetadata.artworkUri);
    }

    @Test
    public void aRemovedDownloadHandsItsQueuedTracksBackToTheServerCover() throws Exception {
        writeCatalog(false);
        SessionStore store = signedIn("account-a");
        OfflineCatalog catalog = new OfflineCatalog(context);
        Uri gone = Uri.parse("content://" + context.getPackageName() + ".fileprovider/offline_art/storage-album-1-poster.jpg");
        MediaItem wasLocal = withArtwork(MediaItems.of(track("album-1"), store, catalog), gone);
        MediaItem streamed = MediaItems.of(track("album-2"), store, catalog);
        MediaItem olderToken = withArtwork(streamed, Uri.parse(SERVER + "/api/assets?path=album-2.jpg&token=old"));
        MediaItem wasLocalWithoutServerCover = withArtwork(MediaItems.of(track("album-1", ""), store, catalog), gone);

        List<MediaItem> refreshed = MediaItems.withCurrentArtwork(Arrays.asList(wasLocal, streamed, olderToken, wasLocalWithoutServerCover), store, catalog);

        MediaItem back = refreshed.get(0);
        assertNotNull(back);
        assertTrue(back.mediaMetadata.artworkUri.toString().startsWith(SERVER + "/api/assets"));
        assertEquals("the stream stays the same, so the player swaps only the metadata", wasLocal.localConfiguration.uri, back.localConfiguration.uri);
        assertEquals(wasLocal.mediaId, back.mediaId);
        assertEquals("track-1", MediaItems.trackOf(back).mediaFileId);
        assertNull("an unchanged server cover stays", refreshed.get(1));
        assertNull("a rotated asset token alone never rewrites the queue", refreshed.get(2));
        assertEquals("a removed download without a server cover falls back to the placeholder", catalog.placeholderUri(),
            refreshed.get(3).mediaMetadata.artworkUri);
    }

    @Test
    public void aMissingPosterFileFallsBackToTheServerCopy() throws Exception {
        writeCatalog(false);
        assertNull(new OfflineCatalog(context).posterUri("album-1", new SessionStore.Credentials(SERVER, "account-a", "mtk_test", "phone")));
    }

    @Test
    public void theAudioFieldsSurviveCatalogParsing() throws Exception {
        JSONObject album = new JSONObject().put("owner", OWNER).put("mediaId", "album-1").put("mediaType", "music").put("title", "Abbey Road")
            .put("libraryId", "music-lib").put("certificationAge", JSONObject.NULL).put("posterUrl", "/api/assets/abbey.jpg")
            .put("artwork", new JSONObject().put("poster", "matinee/art/album-1.jpg"))
            .put("detail", new JSONObject().put("album_artist", "The Beatles").put("release_date", "1969-09-26T00:00:00Z").put("certification_age", 16)
                .put("files", new JSONArray().put(new JSONObject().put("id", "t1").put("title", "Come Together").put("artist", "The Beatles")
                    .put("track_number", 1).put("disc_number", 2).put("file_path", "/music/01.flac").put("duration_seconds", 259)
                    .put("replaygain_track_gain", -7.5).put("replaygain_album_gain", -8.25))))
            .put("files", new JSONArray().put(new JSONObject().put("mediaFileId", "t1").put("localPath", "matinee/media/t1.m4a").put("title", "Catalog title")));
        JSONObject book = new JSONObject().put("owner", OWNER).put("mediaId", "book-1").put("mediaType", "audiobook").put("title", "The Hobbit")
            .put("detail", new JSONObject().put("book_number", 2.5).put("library_id", "books-lib").put("certification_age", 6))
            .put("files", new JSONArray().put(new JSONObject().put("mediaFileId", "c1").put("localPath", "matinee/media/c1.m4a")
                .put("title", "Chapter one").put("artist", "Narrator").put("trackNumber", 4).put("discNumber", 1).put("durationSeconds", 600)));
        JSONObject playlist = new JSONObject().put("owner", OWNER).put("mediaId", "favorites").put("mediaType", "playlist").put("title", "Favorites")
            .put("artwork", new JSONObject())
            .put("covers", new JSONObject().put("album-x", "matinee/art/cover-x.jpg").put("album-1", "matinee/art/cover-1.jpg"))
            .put("detail", new JSONObject().put("playlist", new JSONObject().put("id", "favorites")).put("tracks", new JSONArray()
                .put(new JSONObject().put("media_file_id", "p0").put("track_title", "Server title").put("album_id", "album-x"))
                .put(new JSONObject().put("media_file_id", "p1").put("track_title", "Other").put("poster_url", "/api/assets/x.jpg"))))
            .put("files", new JSONArray().put(new JSONObject().put("mediaFileId", "p1").put("localPath", "matinee/media/p1.m4a")
                .put("position", 1).put("albumId", "album-x").put("albumTitle", "Album X").put("albumArtist", "Band X").put("libraryId", "kids-lib")
                .put("discNumber", 1).put("trackNumber", 7)));
        SessionStore.Credentials owner = new SessionStore.Credentials(SERVER, "account-a", "mtk_test", "phone");
        OfflineCatalog.Snapshot snapshot = OfflineCatalog.parse(catalogJson(album, book, playlist), owner);
        assertEquals(3, snapshot.audio.size());

        OfflineCatalog.Album music = snapshot.audio.get(0);
        assertEquals("album-1", music.mediaId);
        assertEquals("music", music.mediaType);
        assertEquals("Abbey Road", music.title);
        assertEquals("The Beatles", music.albumArtist);
        assertEquals(1969, music.year);
        assertEquals("music-lib", music.libraryId);
        assertNull("a certification the item stored as null wins over the detail", music.certificationAge);
        assertEquals("/api/assets/abbey.jpg", music.posterUrl);
        assertEquals("matinee/art/album-1.jpg", music.posterPath);
        OfflineCatalog.AlbumFile track = music.files.get(0);
        assertEquals("t1", track.mediaFileId);
        assertEquals("matinee/media/t1.m4a", track.localPath);
        assertEquals("the cached server answer wins over the catalog entry", "Come Together", track.title);
        assertEquals("The Beatles", track.artist);
        assertEquals(Integer.valueOf(1), track.track);
        assertEquals(Integer.valueOf(2), track.disc);
        assertEquals("/music/01.flac", track.filePath);
        assertEquals(259, track.duration, 0);
        assertEquals(-7.5, track.trackGain, 0);
        assertEquals(-8.25, track.albumGain, 0);

        OfflineCatalog.Album audiobook = snapshot.audio.get(1);
        assertEquals(2.5, audiobook.bookNumber, 0);
        assertEquals("older items carry their library only in the detail", "books-lib", audiobook.libraryId);
        assertEquals(Integer.valueOf(6), audiobook.certificationAge);
        OfflineCatalog.AlbumFile chapter = audiobook.files.get(0);
        assertEquals("without a detail the catalog fields stand", "Chapter one", chapter.title);
        assertEquals("Narrator", chapter.artist);
        assertEquals(Integer.valueOf(4), chapter.track);
        assertEquals(Integer.valueOf(1), chapter.disc);
        assertEquals(600, chapter.duration, 0);

        OfflineCatalog.Album favorites = snapshot.audio.get(2);
        assertEquals("playlist", favorites.mediaType);
        assertEquals("favorites", favorites.mediaId);
        assertEquals("only downloaded playlist tracks are its files", 1, favorites.files.size());
        OfflineCatalog.AlbumFile entry = favorites.files.get(0);
        assertEquals("Other", entry.title);
        assertEquals(Integer.valueOf(1), entry.position);
        assertEquals("album-x", entry.albumId);
        assertEquals("Album X", entry.albumTitle);
        assertEquals("Band X", entry.albumArtist);
        assertEquals("kids-lib", entry.libraryId);
        assertEquals("/api/assets/x.jpg", entry.posterUrl);
        assertEquals("a playlist's covers fill in for albums with no poster of their own", "matinee/art/cover-x.jpg", snapshot.posters.get("album-x"));
        assertEquals("a cover never replaces a downloaded album's own poster", "matinee/art/album-1.jpg", snapshot.posters.get("album-1"));
    }

    // Untagged chapters all carry the title of the book, so only the file path tells them apart
    @Test
    public void untaggedChaptersAreNamedAndOrderedByTheirFilePath() throws Exception {
        JSONObject book = new JSONObject().put("owner", OWNER).put("mediaId", "book-1").put("mediaType", "audiobook").put("title", "The Hobbit")
            .put("detail", new JSONObject().put("title", "The Hobbit").put("files", new JSONArray()
                .put(new JSONObject().put("id", "c1").put("file_path", "/books/hobbit/01_An_Unexpected_Party.mp3"))
                .put(new JSONObject().put("id", "c2").put("file_path", "/books/hobbit/02_Roast_Mutton.mp3"))))
            .put("files", new JSONArray()
                .put(new JSONObject().put("mediaFileId", "c2").put("localPath", "matinee/media/c2.m4a").put("title", "The Hobbit"))
                .put(new JSONObject().put("mediaFileId", "c1").put("localPath", "matinee/media/c1.m4a").put("title", "The Hobbit")));
        OfflineCatalog.Album album = OfflineCatalog.parse(catalogJson(book), new SessionStore.Credentials(SERVER, "account-a", "mtk_test", "phone")).audio.get(0);
        List<String> order = new ArrayList<>();
        List<String> titles = new ArrayList<>();
        for (OfflineCatalog.AlbumFile file : OfflineLibrary.playOrder(album)) {
            order.add(file.mediaFileId);
            titles.add(OfflineLibrary.track(album, file).title);
        }
        assertEquals(Arrays.asList("c1", "c2"), order);
        assertEquals(Arrays.asList("01 An Unexpected Party", "02 Roast Mutton"), titles);
    }

    // The download keeps no place for a track the playlist dropped or the server marked unavailable, and such a track plays last as on the phone and in CarPlay
    @Test
    public void aPlaylistTrackWithoutAPlacePlaysLast() throws Exception {
        JSONObject playlist = new JSONObject().put("owner", OWNER).put("mediaId", "pl-1").put("mediaType", "playlist").put("title", "Mix")
            .put("detail", new JSONObject().put("playlist", new JSONObject().put("id", "pl-1")).put("tracks", new JSONArray()
                .put(new JSONObject().put("media_file_id", "p1").put("track_title", "One"))
                .put(new JSONObject().put("media_file_id", "held").put("track_title", "Held").put("unavailable", true))
                .put(new JSONObject().put("media_file_id", "p2").put("track_title", "Two"))))
            .put("files", new JSONArray()
                .put(new JSONObject().put("mediaFileId", "p1").put("localPath", "matinee/media/p1.m4a").put("position", 0))
                .put(new JSONObject().put("mediaFileId", "held").put("localPath", "matinee/media/held.m4a"))
                .put(new JSONObject().put("mediaFileId", "p2").put("localPath", "matinee/media/p2.m4a").put("position", 1)));
        OfflineCatalog.Album album = OfflineCatalog.parse(catalogJson(playlist), new SessionStore.Credentials(SERVER, "account-a", "mtk_test", "phone")).audio.get(0);
        List<String> order = new ArrayList<>();
        for (OfflineCatalog.AlbumFile file : OfflineLibrary.playOrder(album)) order.add(file.mediaFileId);
        assertEquals(Arrays.asList("p1", "p2", "held"), order);
    }

    @Test
    public void videosAreLeftOut() throws Exception {
        JSONObject film = new JSONObject().put("owner", OWNER).put("mediaId", "film-1").put("mediaType", "movie").put("title", "Film")
            .put("files", new JSONArray().put(new JSONObject().put("mediaFileId", "v1").put("localPath", "matinee/media/v1.mp4")));
        OfflineCatalog.Snapshot snapshot = OfflineCatalog.parse(catalogJson(film), new SessionStore.Credentials(SERVER, "account-a", "mtk_test", "phone"));
        assertTrue(snapshot.audio.isEmpty());
        assertEquals("the video still plays from disk", "matinee/media/v1.mp4", snapshot.files.get("v1"));
    }

    @Test
    public void anotherAccountSeesNothing() throws Exception {
        writeCatalog(false);
        OfflineCatalog catalog = new OfflineCatalog(context);
        assertEquals(1, catalog.audio(new SessionStore.Credentials(SERVER, "account-a", "mtk_test", "phone")).size());
        assertTrue(catalog.audio(new SessionStore.Credentials(SERVER, "account-b", "mtk_test", "phone")).isEmpty());
        assertTrue(catalog.audio(new SessionStore.Credentials("https://other.test", "account-a", "mtk_test", "phone")).isEmpty());
        assertTrue(catalog.audio(null).isEmpty());
    }

    @Test
    public void theCatalogIsReadAgainOnlyWhenItsModificationTimeMoves() throws Exception {
        SessionStore.Credentials owner = new SessionStore.Credentials(SERVER, "account-a", "mtk_test", "phone");
        File file = new File(context.getFilesDir(), OfflineCatalog.CATALOG_PATH);
        file.getParentFile().mkdirs();
        long stamp = 1_700_000_000_000L;
        Files.write(file.toPath(), catalogJson(titled("First")).getBytes(StandardCharsets.UTF_8));
        assertTrue(file.setLastModified(stamp));
        OfflineCatalog catalog = new OfflineCatalog(context);
        assertEquals("First", catalog.audio(owner).get(0).title);
        Files.write(file.toPath(), catalogJson(titled("Second")).getBytes(StandardCharsets.UTF_8));
        assertTrue(file.setLastModified(stamp));
        assertEquals("First", catalog.audio(owner).get(0).title);
        assertTrue(file.setLastModified(stamp + 2000));
        assertEquals("Second", catalog.audio(owner).get(0).title);
    }

    @Test
    public void aServerThatGivesNoAnswerListsTheDownloadsAndKeepsThemForGetItem() throws Exception {
        int port;
        try (ServerSocket closed = new ServerSocket()) {
            closed.bind(new InetSocketAddress("127.0.0.1", 0));
            port = closed.getLocalPort();
        }
        String base = "http://127.0.0.1:" + port;
        File media = new File(context.getFilesDir(), "matinee/media/t1.m4a");
        media.getParentFile().mkdirs();
        Files.write(media.toPath(), new byte[]{1, 2, 3});
        JSONObject album = new JSONObject().put("owner", new JSONArray().put(base).put("account-a").toString()).put("mediaId", "album-1")
            .put("mediaType", "music").put("title", "Abbey Road").put("artwork", new JSONObject())
            .put("files", new JSONArray().put(new JSONObject().put("mediaFileId", "t1").put("localPath", "matinee/media/t1.m4a").put("title", "Come Together")));
        File catalogFile = new File(context.getFilesDir(), OfflineCatalog.CATALOG_PATH);
        catalogFile.getParentFile().mkdirs();
        Files.write(catalogFile.toPath(), catalogJson(album).getBytes(StandardCharsets.UTF_8));

        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext(base, "account-a", "mtk_test", "phone", null, null);
        ServerReachability reachability = ServerReachabilityTest.reachable();
        BrowseTree tree = new BrowseTree(context, store, new ApiClient(store, reachability), reachability, new OfflineCatalog(context),
            new PositionMemory(new MemoryPreferences().prefs));
        assertThrows("downloads stay hidden until the app says which kids mode applies", IOException.class, () -> tree.children(BrowseTree.ROOT_ID));

        store.putContext(base, "account-a", "mtk_test", "phone", null, "null");
        List<MediaItem> root = tree.children(BrowseTree.ROOT_ID);
        assertEquals(1, root.size());
        assertEquals("albums", root.get(0).mediaId);
        assertEquals(context.getString(R.string.media_browse_offline_group), groupTitle(root.get(0)));
        assertTrue(reachability.assumeOffline());
        assertSame("the car's follow-up item lookup finds the offline row", root.get(0), tree.item("albums"));
        List<String> tracks = new ArrayList<>();
        for (MediaItem item : tree.children("album/album-1")) tracks.add(item.mediaId);
        assertEquals(Arrays.asList("album/album-1/t1"), tracks);
        assertThrows("a node the downloads cannot answer keeps the error row", IOException.class, () -> tree.children("artists"));
    }

    @Test
    public void theOfflineRootUsesTheNormalCategoryLabels() throws Exception {
        String base = closedServer();
        BrowseTree tree = offlineTree(context, base, new PositionMemory(new MemoryPreferences().prefs), null, download(context, base, "album-1", "music", "t1"),
            download(context, base, "book-1", "audiobook", "c1"), download(context, base, "pl-1", "playlist", "p1"));
        List<String> titles = new ArrayList<>();
        for (MediaItem category : tree.children(BrowseTree.ROOT_ID)) titles.add(String.valueOf(category.mediaMetadata.title));
        assertEquals(Arrays.asList(context.getString(R.string.media_browse_albums), context.getString(R.string.media_browse_audiobooks),
            context.getString(R.string.media_browse_playlists)), titles);
    }

    @Test
    public void offlineRecentBooksShowUnderContinueListeningAndOtherDownloadsUnderOffline() throws Exception {
        String base = closedServer();
        PositionMemory positions = new PositionMemory(new MemoryPreferences().prefs);
        positions.record(new SessionStore.Credentials(base, "account-a", "mtk_test", "phone").scope(), "book-1", "c1", 30, false, 1000);
        BrowseTree tree = offlineTree(context, base, positions, "album/album-1/t1",
            download(context, base, "album-1", "music", "t1"), download(context, base, "book-1", "audiobook", "c1"));
        List<MediaItem> recent = tree.children(BrowseTree.RECENT_ID);
        assertEquals("audiobook/book-1", recent.get(0).mediaId);
        assertEquals(context.getString(R.string.media_browse_group_continue), groupTitle(recent.get(0)));
        assertEquals("album/album-1/t1", recent.get(1).mediaId);
        assertEquals(context.getString(R.string.media_browse_offline_group), groupTitle(recent.get(1)));
        assertEquals(context.getString(R.string.media_browse_offline_group), groupTitle(tree.children("audiobooks").get(0)));
    }

    private static String groupTitle(MediaItem item) {
        return item.mediaMetadata.extras == null ? null : item.mediaMetadata.extras.getString("android.media.browse.CONTENT_STYLE_GROUP_TITLE_HINT");
    }

    static String closedServer() throws IOException {
        try (ServerSocket closed = new ServerSocket()) {
            closed.bind(new InetSocketAddress("127.0.0.1", 0));
            return "http://127.0.0.1:" + closed.getLocalPort();
        }
    }

    static JSONObject download(Context context, String base, String mediaId, String mediaType, String fileId) throws Exception {
        String path = "matinee/media/" + fileId + ".m4a";
        File media = new File(context.getFilesDir(), path);
        media.getParentFile().mkdirs();
        Files.write(media.toPath(), new byte[]{1, 2, 3});
        return new JSONObject().put("owner", new JSONArray().put(base).put("account-a").toString()).put("mediaId", mediaId)
            .put("mediaType", mediaType).put("title", mediaId).put("artwork", new JSONObject())
            .put("files", new JSONArray().put(new JSONObject().put("mediaFileId", fileId).put("localPath", path)));
    }

    static BrowseTree offlineTree(Context context, String base, PositionMemory positions, String lastPlayed, JSONObject... downloads) throws Exception {
        File catalogFile = new File(context.getFilesDir(), OfflineCatalog.CATALOG_PATH);
        catalogFile.getParentFile().mkdirs();
        Files.write(catalogFile.toPath(), catalogJson(downloads).getBytes(StandardCharsets.UTF_8));
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext(base, "account-a", "mtk_test", "phone", null, "null");
        store.rememberPlayed(lastPlayed, null, null, null, null, 0);
        ServerReachability reachability = ServerReachabilityTest.reachable();
        return new BrowseTree(context, store, new ApiClient(store, reachability), reachability, new OfflineCatalog(context), positions);
    }

    private static JSONObject titled(String title) throws Exception {
        return new JSONObject().put("owner", OWNER).put("mediaId", "album-1").put("mediaType", "music").put("title", title)
            .put("files", new JSONArray().put(new JSONObject().put("mediaFileId", "t1").put("localPath", "matinee/media/t1.m4a")));
    }

    private static String catalogJson(JSONObject... items) throws Exception {
        JSONArray list = new JSONArray();
        for (JSONObject item : items) list.put(item);
        return new JSONObject().put("items", list).toString();
    }

    private void writeCatalog(boolean withPosterFile) throws Exception {
        File poster = new File(context.getFilesDir(), POSTER);
        poster.getParentFile().mkdirs();
        if (withPosterFile) {
            Bitmap image = Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888);
            ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
            image.compress(Bitmap.CompressFormat.JPEG, 90, jpeg);
            try (FileOutputStream out = new FileOutputStream(poster)) {
                out.write(jpeg.toByteArray());
            }
        } else {
            poster.delete();
        }
        String json = "{\"items\":[{\"owner\":" + JSONObject.quote(OWNER) + ",\"mediaId\":\"album-1\",\"mediaType\":\"music\","
            + "\"artwork\":{\"poster\":\"" + POSTER + "\"},\"files\":[{\"mediaFileId\":\"track-1\",\"localPath\":\"matinee/media/t1.m4a\"}]}]}";
        File catalog = new File(context.getFilesDir(), "matinee/catalog.json");
        catalog.getParentFile().mkdirs();
        Files.write(catalog.toPath(), json.getBytes(StandardCharsets.UTF_8));
    }

    private static MediaItem withArtwork(MediaItem item, Uri artwork) {
        return item.buildUpon().setMediaMetadata(item.mediaMetadata.buildUpon().setArtworkUri(artwork).build()).build();
    }

    private static SessionStore signedIn(String userId) {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        store.putContext(SERVER, userId, "mtk_test", "phone", null, null);
        return store;
    }

    private static Track track(String albumId) throws Exception {
        return track(albumId, SERVER + "/api/assets?path=" + albumId + ".jpg");
    }

    static Track track(String albumId, String posterUrl) throws Exception {
        return Track.fromWeb(new JSONObject()
            .put("mediaFileId", "track-1")
            .put("title", "Track")
            .put("albumId", albumId)
            .put("posterUrl", posterUrl));
    }
}
