// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the car lists and plays from the downloads while the server gives no answer, under the server's own ids and orders

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.net.ConnectException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class OfflineLibraryTest {

    private static final String OWNER = "[\"https://server.test\",\"account-a\"]";
    private static final SessionStore.Credentials ACCOUNT = new SessionStore.Credentials("https://server.test", "account-a", "mtk_test", "phone");
    private static final KidsPolicy NO_KIDS = KidsPolicy.parse("null");
    private static final long NOW = 1_800_000_000_000L;

    private final Set<String> missing = new HashSet<>();
    private final Map<String, PositionMemory.Position> positions = new HashMap<>();
    private SessionStore.LastPlayed last;

    private OfflineLibrary library(KidsPolicy kids, JSONObject... items) throws JSONException {
        JSONArray all = new JSONArray();
        for (JSONObject item : items) all.put(item);
        List<OfflineCatalog.Album> albums = OfflineCatalog.parse(new JSONObject().put("items", all).toString(), ACCOUNT).audio;
        return new OfflineLibrary(albums, kids, path -> !path.isEmpty() && !missing.contains(path), new OfflineLibrary.Remembered() {
            @Override
            public PositionMemory.Position position(String albumId) {
                return positions.get(albumId);
            }

            @Override
            public SessionStore.LastPlayed lastPlayed() {
                return last;
            }
        });
    }

    private static JSONObject item(String mediaType, String mediaId, String title, JSONObject detail, JSONObject... files) throws JSONException {
        JSONArray list = new JSONArray();
        for (JSONObject file : files) list.put(file);
        JSONObject item = new JSONObject().put("owner", OWNER).put("storageId", "s-" + mediaId).put("mediaId", mediaId)
            .put("mediaType", mediaType).put("title", title).put("status", "ready").put("artwork", new JSONObject()).put("files", list);
        return detail == null ? item : item.put("detail", detail);
    }

    private static JSONObject file(String id) throws JSONException {
        return new JSONObject().put("mediaFileId", id).put("localPath", path(id)).put("sizeBytes", 1).put("container", "m4a");
    }

    private static String path(String id) {
        return "matinee/media/" + id + ".m4a";
    }

    private static JSONObject serverFile(String id, Integer disc, Integer track, String title) throws JSONException {
        JSONObject file = new JSONObject().put("id", id).put("file_path", "/music/" + id + ".flac");
        if (disc != null) file.put("disc_number", disc);
        if (track != null) file.put("track_number", track);
        if (title != null) file.put("title", title);
        return file;
    }

    private static JSONObject abbeyRoad() throws JSONException {
        JSONObject detail = new JSONObject().put("album_artist", "The Beatles").put("release_date", "1969-09-26T00:00:00Z").put("library_id", "music-lib")
            .put("files", new JSONArray()
                .put(serverFile("a1", 1, 1, "Come Together").put("artist", "The Beatles").put("duration_seconds", 259).put("replaygain_track_gain", -7.5))
                .put(serverFile("a2", 1, 2, "Something"))
                .put(serverFile("a3", 1, 3, "Maxwell's Silver Hammer")));
        return item("music", "album-a", "Abbey Road", detail, file("a3"), file("a1"), file("a2")).put("libraryId", "music-lib");
    }

    private static JSONObject hobbit() throws JSONException {
        JSONObject detail = new JSONObject().put("album_artist", "J. R. R. Tolkien").put("book_number", 1).put("library_id", "books-lib")
            .put("files", new JSONArray().put(serverFile("c1", null, 1, "Chapter one")).put(serverFile("c2", null, 2, "Chapter two"))
                .put(serverFile("c3", null, 3, "Chapter three")).put(serverFile("c4", null, 4, "Chapter four")));
        return item("audiobook", "book-b", "The Hobbit", detail, file("c1"), file("c2"), file("c4")).put("libraryId", "books-lib");
    }

    private static JSONObject playlistTrack(String id, int position, String albumId, String albumTitle, String libraryId) throws JSONException {
        return file(id).put("title", "Track " + id).put("artist", "Artist " + id).put("position", position).put("albumId", albumId)
            .put("albumTitle", albumTitle).put("albumArtist", "Artist " + id).put("libraryId", libraryId);
    }

    private static JSONObject roadTrip() throws JSONException {
        return item("playlist", "pl-1", "Road trip", null,
            playlistTrack("p2", 1, "album-y", "Album Y", "kids-lib"),
            playlistTrack("p3", 2, "album-z", "Album Z", "music-lib"),
            playlistTrack("p1", 0, "album-x", "Album X", "music-lib"));
    }

    private static JSONObject favorites() throws JSONException {
        return item("playlist", "favorites", "Favorite tracks", null,
            playlistTrack("f2", 1, "album-f", "Album F", "music-lib"),
            playlistTrack("f1", 0, "album-f", "Album F", "music-lib"));
    }

    // Every id car.go lists or resolves, where favorites is its own node and a playlist id is never favorites
    private static final Pattern SERVER_IDS = Pattern.compile(
        "albums|audiobooks|playlists|recent|favorites(/[^/]+)?|artist/.+|(album|audiobook)/[^/]+(/[^/]+)?|playlist/(?!favorites(/|$))[^/]+(/[^/]+)?");

    private static List<String> tree(OfflineLibrary library, String parentId) {
        List<String> ids = new ArrayList<>();
        List<OfflineLibrary.Row> rows = library.children(parentId);
        for (OfflineLibrary.Row row : rows == null ? new ArrayList<OfflineLibrary.Row>() : rows) {
            ids.add(row.id);
            if (row.browsable) ids.addAll(tree(library, row.id));
        }
        return ids;
    }

    private static List<String> ids(List<OfflineLibrary.Row> rows) {
        List<String> ids = new ArrayList<>();
        for (OfflineLibrary.Row row : rows) ids.add(row.id);
        return ids;
    }

    private static List<String> files(QueueResolver.ResolvedQueue queue) {
        List<String> ids = new ArrayList<>();
        for (Track track : queue.tracks) ids.add(track.mediaFileId);
        return ids;
    }

    private void remember(String albumId, String fileId, double seconds, boolean watched, long at) {
        positions.put(albumId, new PositionMemory.Position(fileId, seconds, watched, at));
    }

    @Test
    public void theOfflineRootListsOnlyCategoriesHoldingDownloads() throws JSONException {
        assertEquals(Arrays.asList("albums", "playlists"), ids(library(NO_KIDS, abbeyRoad(), roadTrip()).children(BrowseTree.ROOT_ID)));
        missing.addAll(Arrays.asList(path("c1"), path("c2"), path("c4")));
        assertEquals("a book whose files are all gone holds nothing", Arrays.asList("albums"), ids(library(NO_KIDS, abbeyRoad(), hobbit()).children(BrowseTree.ROOT_ID)));
        assertNull("no downloads at all keeps the error row", library(NO_KIDS).children(BrowseTree.ROOT_ID));
        assertNull(library(NO_KIDS, item("movie", "film", "Film", null, file("v1"))).children(BrowseTree.ROOT_ID));
    }

    @Test
    public void offlineIdsUseTheServerGrammar() throws JSONException {
        OfflineLibrary library = library(NO_KIDS, abbeyRoad(), hobbit(), roadTrip());
        List<OfflineLibrary.Row> albums = library.children("albums");
        assertEquals(Arrays.asList("album/album-a"), ids(albums));
        assertTrue(albums.get(0).browsable);
        assertFalse(albums.get(0).playable);
        assertEquals("The Beatles", albums.get(0).subtitle);
        assertEquals(Arrays.asList("album/album-a/a1", "album/album-a/a2", "album/album-a/a3"), ids(library.children("album/album-a")));
        List<OfflineLibrary.Row> books = library.children("audiobooks");
        assertEquals(Arrays.asList("audiobook/book-b"), ids(books));
        assertTrue("an audiobook plays from its row as on the server", books.get(0).playable);
        assertEquals(Arrays.asList("audiobook/book-b/c1", "audiobook/book-b/c2", "audiobook/book-b/c4"), ids(library.children("audiobook/book-b")));
        assertEquals(Arrays.asList("playlist/pl-1"), ids(library.children("playlists")));
        assertEquals(Arrays.asList("playlist/pl-1/p1", "playlist/pl-1/p2", "playlist/pl-1/p3"), ids(library.children("playlist/pl-1")));
        assertEquals(Arrays.asList("album/album-a"), ids(library.children("artist/the beatles")));
        for (String kept : new String[]{"artists", "genres", "favorites", "artist/Nobody", "album/unknown", "album/album-a/a1"}) {
            assertNull(kept, library.children(kept));
        }
        for (String id : ids(library.children("album/album-a"))) {
            assertTrue(id, QueueResolver.resolvable(id));
        }
        OfflineLibrary.Row track = library.children("playlist/pl-1").get(0);
        assertEquals("Artist p1", track.subtitle);
        assertEquals("a playlist track shows the cover of its own album", "album-x", track.artworkId);
    }

    @Test
    public void downloadedFavoritesKeepTheServersFavoritesIds() throws JSONException {
        OfflineLibrary library = library(NO_KIDS, abbeyRoad(), hobbit(), roadTrip(), favorites());
        assertEquals(Arrays.asList("favorites", "playlist/pl-1"), ids(library.children("playlists")));
        assertEquals(Arrays.asList("favorites/f1", "favorites/f2"), ids(library.children("favorites")));
        assertNull(library.children("playlist/favorites"));
        assertNull(library.resolve("playlist/favorites/f2"));
        assertEquals(1, library.resolve("favorites/f2").startIndex);
        assertEquals(Arrays.asList("f1", "f2"), files(library.resolve("favorites")));
        assertEquals(Arrays.asList("favorites"), ids(library.search("favorite")));

        last = new SessionStore.LastPlayed();
        last.mediaId = "album/album-a/a1";
        List<String> every = tree(library, BrowseTree.ROOT_ID);
        every.addAll(ids(library.children("recent")));
        every.addAll(ids(library.search("track")));
        every.addAll(ids(library.search("beatles")));
        assertTrue(every.contains("favorites/f2"));
        for (String id : every) {
            assertTrue(id, SERVER_IDS.matcher(id).matches());
        }
    }

    @Test
    public void cachedDetailOrdersByDiscTrackAndTitle() throws JSONException {
        JSONObject detail = new JSONObject().put("files", new JSONArray()
            .put(serverFile("d2t1", 2, 1, "Second disc opener"))
            .put(serverFile("b-title", null, null, "B title"))
            .put(serverFile("d1t2", 1, 2, "Two"))
            .put(serverFile("a-path", null, null, null))
            .put(serverFile("d1t1", null, 1, "One")));
        OfflineLibrary library = library(NO_KIDS, item("music", "album-d", "Discs", detail,
            file("b-title"), file("d2t1"), file("a-path"), file("d1t2"), file("d1t1")));
        assertEquals(Arrays.asList("d1t1", "d1t2", "a-path", "b-title", "d2t1"), files(library.resolve("album/album-d")));
        assertEquals("an untagged file takes its title from the file name", "a-path", library.resolve("album/album-d").tracks.get(2).title);
    }

    @Test
    public void withoutDetailTheFileFieldsOrderAndNotCompletionOrder() throws JSONException {
        OfflineLibrary library = library(NO_KIDS, item("music", "album-n", "No detail", null,
            file("third").put("trackNumber", 3).put("title", "Third"),
            file("first").put("trackNumber", 1).put("title", "First"),
            file("untracked").put("title", "Zulu"),
            file("second").put("trackNumber", 2).put("title", "Second")));
        assertEquals(Arrays.asList("first", "second", "third", "untracked"), files(library.resolve("album/album-n")));
    }

    @Test
    public void aFileMissingOnDiskIsNeitherListedNorQueued() throws JSONException {
        missing.add(path("a2"));
        OfflineLibrary library = library(NO_KIDS, abbeyRoad());
        assertEquals(Arrays.asList("album/album-a/a1", "album/album-a/a3"), ids(library.children("album/album-a")));
        assertEquals(Arrays.asList("a1", "a3"), files(library.resolve("album/album-a")));
        assertEquals(Arrays.asList("a1", "a3"), files(library.resolveSearch("abbey road")));
    }

    @Test
    public void anAudiobookStartsWhereThisDeviceStopped() throws JSONException {
        remember("book-b", "c2", 754.5, false, NOW);
        QueueResolver.ResolvedQueue resolved = library(NO_KIDS, hobbit()).resolve("audiobook/book-b");
        assertEquals(Arrays.asList("c1", "c2", "c4"), files(resolved));
        assertEquals(1, resolved.startIndex);
        assertEquals(754_500, resolved.startPositionMs);
        assertTrue(resolved.tracks.get(0).isAudiobook());
        positions.clear();
        QueueResolver.ResolvedQueue fresh = library(NO_KIDS, hobbit()).resolve("audiobook/book-b");
        assertEquals("nothing remembered starts at the beginning", 0, fresh.startIndex);
        assertEquals(0, fresh.startPositionMs);
    }

    @Test
    public void aFinishedChapterStartsTheNextAtZero() throws JSONException {
        remember("book-b", "c1", 1200, true, NOW);
        QueueResolver.ResolvedQueue next = library(NO_KIDS, hobbit()).resolve("audiobook/book-b");
        assertEquals(1, next.startIndex);
        assertEquals(0, next.startPositionMs);
        remember("book-b", "c4", 900, true, NOW);
        QueueResolver.ResolvedQueue done = library(NO_KIDS, hobbit()).resolve("audiobook/book-b");
        assertEquals("a finished last chapter starts the book over", 0, done.startIndex);
        assertEquals(0, done.startPositionMs);
    }

    @Test
    public void aRememberedChapterThatIsGoneStartsTheNextDownloadedOne() throws JSONException {
        remember("book-b", "c3", 300, false, NOW);
        QueueResolver.ResolvedQueue neverDownloaded = library(NO_KIDS, hobbit()).resolve("audiobook/book-b");
        assertEquals("c4", neverDownloaded.tracks.get(neverDownloaded.startIndex).mediaFileId);
        assertEquals(0, neverDownloaded.startPositionMs);
        missing.add(path("c2"));
        remember("book-b", "c2", 300, false, NOW);
        QueueResolver.ResolvedQueue deleted = library(NO_KIDS, hobbit()).resolve("audiobook/book-b");
        assertEquals(Arrays.asList("c1", "c4"), files(deleted));
        assertEquals(1, deleted.startIndex);
        assertEquals(0, deleted.startPositionMs);
    }

    @Test
    public void aTrailingFileIdStartsThatFileAtZero() throws JSONException {
        remember("book-b", "c2", 754.5, false, NOW);
        OfflineLibrary library = library(NO_KIDS, hobbit(), abbeyRoad(), roadTrip());
        QueueResolver.ResolvedQueue chapter = library.resolve("audiobook/book-b/c4");
        assertEquals(2, chapter.startIndex);
        assertEquals(0, chapter.startPositionMs);
        assertEquals(1, library.resolve("album/album-a/a2").startIndex);
        assertEquals(2, library.resolve("playlist/pl-1/p3").startIndex);
        assertEquals("music starts at its first track", 0, library.resolve("album/album-a").startIndex);
    }

    @Test
    public void recentReplaysTheLastPlayedDownload() throws JSONException {
        JSONObject older = item("audiobook", "book-old", "Older book", null, file("o1"));
        remember("book-b", "c2", 60, false, NOW);
        remember("book-old", "o1", 30, false, NOW - 5000);
        last = new SessionStore.LastPlayed();
        last.mediaId = "album/album-a/a2";
        last.positionMs = 42_000;
        OfflineLibrary library = library(NO_KIDS, abbeyRoad(), hobbit(), older);
        QueueResolver.ResolvedQueue recent = library.resolve("recent");
        assertEquals("a2", recent.tracks.get(recent.startIndex).mediaFileId);
        assertEquals(42_000, recent.startPositionMs);
        assertEquals(Arrays.asList("audiobook/book-b", "audiobook/book-old", "album/album-a/a2"), ids(library.children("recent")));

        last.mediaId = "album/not-downloaded/x1";
        QueueResolver.ResolvedQueue fallback = library(NO_KIDS, abbeyRoad(), hobbit(), older).resolveRecent(last);
        assertEquals("the newest remembered book stands in", "c2", fallback.tracks.get(fallback.startIndex).mediaFileId);
        assertEquals(60_000, fallback.startPositionMs);
        assertEquals("an empty spoken query plays recent", files(fallback), files(library(NO_KIDS, abbeyRoad(), hobbit(), older).resolveSearch("")));
        positions.clear();
        assertNull("nothing on disk to resume", library(NO_KIDS, abbeyRoad(), hobbit(), older).resolveRecent(last));
    }

    @Test
    public void rememberedBooksLeadTheRecentListUnderContinue() throws JSONException {
        JSONObject older = item("audiobook", "book-old", "Older book", null, file("o1"));
        remember("book-old", "o1", 30, false, NOW - 5000);
        remember("book-b", "c2", 60, false, NOW);
        last = new SessionStore.LastPlayed();
        last.mediaId = "album/album-a/a2";
        List<OfflineLibrary.Row> rows = library(NO_KIDS, abbeyRoad(), hobbit(), older).children("recent");
        List<String> groups = new ArrayList<>();
        for (OfflineLibrary.Row row : rows) groups.add(row.group);
        assertEquals(Arrays.asList("audiobook/book-b", "audiobook/book-old", "album/album-a/a2"), ids(rows));
        assertEquals(Arrays.asList(BrowseTree.GROUP_CONTINUE, BrowseTree.GROUP_CONTINUE, null), groups);

        last.mediaId = "audiobook/book-old";
        assertEquals("the last played book is listed once", Arrays.asList("audiobook/book-b", "audiobook/book-old"),
            ids(library(NO_KIDS, abbeyRoad(), hobbit(), older).children("recent")));
        for (OfflineLibrary.Row row : library(NO_KIDS, abbeyRoad(), hobbit(), older).children("audiobooks")) {
            assertNull("only the recent list groups books", row.group);
        }
    }

    @Test
    public void recentFindsTheLastTrackWhereOnlyAPlaylistHoldsIt() throws JSONException {
        last = new SessionStore.LastPlayed();
        last.mediaId = "album/album-z/p3";
        last.positionMs = 81_000;
        OfflineLibrary library = library(NO_KIDS, abbeyRoad(), roadTrip(), favorites());
        QueueResolver.ResolvedQueue recent = library.resolve("recent");
        assertEquals(Arrays.asList("p1", "p2", "p3"), files(recent));
        assertEquals(2, recent.startIndex);
        assertEquals(81_000, recent.startPositionMs);
        assertEquals(Arrays.asList("playlist/pl-1/p3"), ids(library.children("recent")));

        last.mediaId = "album/album-f/f2";
        QueueResolver.ResolvedQueue favorite = library.resolveRecent(last);
        assertEquals("f2", favorite.tracks.get(favorite.startIndex).mediaFileId);
        assertEquals(81_000, favorite.startPositionMs);
        assertEquals(Arrays.asList("favorites/f2"), ids(library.children("recent")));
    }

    @Test
    public void aQueueTheDownloadsCannotFillLeavesTheServersFailure() throws Exception {
        ConnectException refused = new ConnectException("refused");
        ServerReachability reachability = ServerReachabilityTest.reachable();
        OfflineLibrary library = library(NO_KIDS, abbeyRoad());
        assertEquals(3, reachability.ask(() -> { throw refused; }, () -> library.resolve("album/album-a")).tracks.size());
        for (String mediaId : new String[]{"album/not-downloaded", "playlist/pl-1", "recent", "artists"}) {
            assertSame(mediaId, refused, assertThrows(IOException.class, () -> reachability.ask(() -> { throw refused; }, () -> library.resolve(mediaId))));
        }
        assertSame(refused, assertThrows(IOException.class, () -> reachability.ask(() -> { throw refused; }, () -> library.resolveSearch("nothing like this"))));
        assertSame(refused, assertThrows(IOException.class, () -> reachability.ask(() -> { throw refused; }, () -> library.resolveRecent(null))));
    }

    @Test
    public void anEmptySpokenRequestPlaysRecentOnlyWithoutTheServer() {
        assertEquals("recent", OfflineLibrary.requestedId("", "", () -> true));
        assertEquals("recent", OfflineLibrary.requestedId(null, "  ", () -> true));
        assertEquals("the server keeps its own answer to an empty request", "", OfflineLibrary.requestedId("", "", () -> false));
        assertEquals("a spoken query searches instead", "", OfflineLibrary.requestedId("", "abbey road", () -> true));
        assertEquals("a tap keeps its id", "album/album-a", OfflineLibrary.requestedId("album/album-a", null, () -> true));
    }

    @Test
    public void kidsModeGuardsBrowseResolveAndSearch() throws JSONException {
        KidsPolicy kids = KidsPolicy.parse("{\"active\":true,\"maxAge\":12,\"libraryIds\":[\"kids-lib\"],\"pending\":false}");
        JSONObject kidsAlbum = item("music", "album-k", "Sing along", null, file("k1").put("title", "Song")).put("libraryId", "kids-lib");
        OfflineLibrary library = library(kids, abbeyRoad(), kidsAlbum, roadTrip());
        assertEquals(Arrays.asList("album/album-k"), ids(library.children("albums")));
        assertNull(library.resolve("album/album-a"));
        assertNull(library.resolve("album/album-a/a1"));
        assertNull(library.children("album/album-a"));
        assertNull(library.search("abbey road"));
        assertNull(library.resolveSearch("come together"));
        assertEquals("playlist tracks are judged by their own library", Arrays.asList("p2"), files(library.resolve("playlist/pl-1")));
        assertTrue("an album in a kids library without a certification still plays", library.resolveSearch("sing along").tracks.size() == 1);
        assertNull("a policy never sent hides every download", library(KidsPolicy.parse(null), abbeyRoad(), kidsAlbum, roadTrip()).children(BrowseTree.ROOT_ID));
    }

    @Test
    public void aSpokenQueryMatchesTitlesAndArtistsIgnoringAccents() throws JSONException {
        JSONObject beyonce = item("music", "album-l", "Lemonade", new JSONObject().put("album_artist", "Beyoncé")
            .put("files", new JSONArray().put(serverFile("l1", 1, 1, "Formation")).put(serverFile("l2", 1, 2, "Hold Up"))), file("l2"), file("l1"));
        JSONObject deja = item("music", "album-dv", "Déjà Vu", new JSONObject().put("album_artist", "Crosby, Stills, Nash & Young")
            .put("files", new JSONArray().put(serverFile("dv1", 1, 1, "Carry On"))), file("dv1"));
        remember("book-b", "c2", 99, false, NOW);
        OfflineLibrary library = library(NO_KIDS, beyonce, deja, abbeyRoad(), hobbit());

        assertEquals(Arrays.asList("dv1"), files(library.resolveSearch("deja vu")));
        assertEquals(Arrays.asList("l1", "l2"), files(library.resolveSearch("BEYONCE")));
        assertEquals(Arrays.asList("a1"), files(library.resolveSearch("come together")));
        QueueResolver.ResolvedQueue book = library.resolveSearch("hobbit");
        assertEquals("a matching audiobook resumes", "c2", book.tracks.get(book.startIndex).mediaFileId);
        assertEquals(99_000, book.startPositionMs);
        assertNull(library.resolveSearch("nothing like this"));
        assertEquals(Arrays.asList("artist/Beyoncé", "album/album-l/l1", "album/album-l/l2"), ids(library.search("beyonce")));
        assertEquals(Arrays.asList("album/album-dv"), ids(library.search("Deja")));
        assertNull(library.search("nothing like this"));
    }

    @Test
    public void playlistTracksKeepTheirOwnAlbumAndTheirOrder() throws JSONException {
        QueueResolver.ResolvedQueue resolved = library(NO_KIDS, roadTrip()).resolve("playlist/pl-1");
        assertEquals(Arrays.asList("p1", "p2", "p3"), files(resolved));
        Track first = resolved.tracks.get(0);
        assertEquals("album-x", first.albumId);
        assertEquals("Album X", first.albumTitle);
        assertEquals("Artist p1", first.albumArtist);
        assertEquals("music", first.mediaType);
        assertEquals("album/album-x/p1", first.browseMediaId());
        assertEquals("music-lib", first.json.optString("libraryId"));
        assertEquals("kids-lib", resolved.tracks.get(1).json.optString("libraryId"));
    }

    @Test
    public void tracksCarryTheJsShapeFromTheCachedDetail() throws JSONException {
        Track track = library(NO_KIDS, abbeyRoad()).resolve("album/album-a").tracks.get(0);
        assertEquals("a1", track.mediaFileId);
        assertEquals("Come Together", track.title);
        assertEquals("The Beatles", track.artist);
        assertEquals("album-a", track.albumId);
        assertEquals("Abbey Road", track.albumTitle);
        assertEquals("The Beatles", track.albumArtist);
        assertEquals(1969, track.albumYear);
        assertEquals(259_000, track.durationMs);
        assertEquals(-7.5, track.replaygainTrackGain, 0);
        assertEquals("music-lib", track.json.optString("libraryId"));
        assertEquals(1, track.json.optInt("trackNumber"));
        assertEquals("the artist line falls back to the album artist", "The Beatles", library(NO_KIDS, abbeyRoad()).resolve("album/album-a").tracks.get(1).artist);
    }
}
