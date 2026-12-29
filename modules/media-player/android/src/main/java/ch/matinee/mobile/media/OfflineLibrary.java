// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The car catalog built from this account's downloads when the server gives no answer, under the server's ids so resolve keeps one grammar

package ch.matinee.mobile.media;

import java.io.IOException;
import java.text.Collator;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;
import org.json.JSONException;
import org.json.JSONObject;

final class OfflineLibrary {

    interface Remembered {
        PositionMemory.Position position(String albumId);

        SessionStore.LastPlayed lastPlayed();
    }

    // artworkId names the item whose saved poster shows. group is a section key from the server
    static final class Row {
        final String id;
        final String title;
        final String subtitle;
        final String artworkId;
        final boolean playable;
        final boolean browsable;
        final String group;

        Row(String id, String title, String subtitle, String artworkId, boolean playable, boolean browsable, String group) {
            this.id = id;
            this.title = title;
            this.subtitle = subtitle == null || subtitle.isEmpty() ? null : subtitle;
            this.artworkId = artworkId;
            this.playable = playable;
            this.browsable = browsable;
            this.group = group;
        }
    }

    // index counts only the files that are queued
    static final class Start {
        final int index;
        final long positionMs;

        Start(int index, long positionMs) {
            this.index = index;
            this.positionMs = positionMs;
        }
    }

    private static final Start BEGINNING = new Start(0, 0);
    private static final String FAVORITES = "favorites";

    private final List<OfflineCatalog.Album> albums;
    private final KidsPolicy kids;
    private final Predicate<String> onDisk;
    private final Remembered remembered;
    private final Collator collator = Collator.getInstance();
    private final Map<OfflineCatalog.Album, List<OfflineCatalog.AlbumFile>> queues = new IdentityHashMap<>();

    OfflineLibrary(List<OfflineCatalog.Album> albums, KidsPolicy kids, Predicate<String> onDisk, Remembered remembered) {
        this.albums = albums;
        this.kids = kids;
        this.onDisk = onDisk;
        this.remembered = remembered;
    }

    static OfflineLibrary of(SessionStore store, OfflineCatalog catalog, PositionMemory positions) {
        SessionStore.Credentials credentials = store.credentials();
        return new OfflineLibrary(catalog.audio(credentials), store.kids(), catalog::onDisk, new Remembered() {
            @Override
            public PositionMemory.Position position(String albumId) {
                return credentials == null ? null : positions.read(credentials.scope(), albumId);
            }

            @Override
            public SessionStore.LastPlayed lastPlayed() {
                return store.lastPlayed();
            }
        });
    }

    // Any answer, even an error, means the server is there. Only a request that got none, or a gateway with no word from Matinee, does not
    static boolean unreachable(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof MediaHttp.HttpException) {
                MediaHttp.HttpException http = (MediaHttp.HttpException) cause;
                return (http.status == 502 || http.status == 503 || http.status == 504) && http.body.isEmpty();
            }
            if (cause instanceof IOException) {
                return true;
            }
        }
        return false;
    }

    // Null when the downloads hold nothing for this node, which keeps the error row
    List<Row> children(String parentId) {
        if (parentId == null) {
            return null;
        }
        switch (parentId) {
            case BrowseTree.ROOT_ID:
                return nonEmpty(categories());
            case "albums":
                return nonEmpty(itemRows(sorted("music")));
            case "audiobooks":
                return nonEmpty(itemRows(sorted("audiobook")));
            case "playlists":
                return nonEmpty(itemRows(sorted("playlist")));
            case BrowseTree.RECENT_ID:
                return nonEmpty(recentRows());
            default:
                break;
        }
        if (parentId.startsWith("artist/")) {
            return nonEmpty(itemRows(byArtist(words(parentId.substring("artist/".length())))));
        }
        Target target = Target.parse(parentId);
        OfflineCatalog.Album album = target != null && target.fileId == null ? find(target) : null;
        return album == null ? null : nonEmpty(trackRows(target.kind, album));
    }

    // Items whose title matches come first, then the artists, then single tracks
    List<Row> search(String query) {
        List<String> words = words(query);
        if (words.isEmpty()) {
            return null;
        }
        List<Row> rows = new ArrayList<>();
        for (OfflineCatalog.Album album : ordered()) {
            if (matches(album.title, words)) {
                rows.add(itemRow(album, null));
            }
        }
        Set<String> artists = new HashSet<>();
        for (OfflineCatalog.Album album : sorted("music")) {
            if (matches(album.albumArtist, words) && artists.add(String.join(" ", words(album.albumArtist)))) {
                rows.add(new Row("artist/" + album.albumArtist, album.albumArtist, null, album.mediaId, false, true, null));
            }
        }
        for (Hit hit : trackHits(words)) {
            rows.add(trackRow(kindOf(hit.album), hit.album, hit.file));
        }
        return nonEmpty(rows);
    }

    // Null when nothing downloaded and allowed matches the id, which leaves the server's own failure standing
    QueueResolver.ResolvedQueue resolve(String mediaId) {
        if ("recent".equals(mediaId)) {
            return resolveRecent(remembered.lastPlayed());
        }
        Target target = Target.parse(mediaId);
        return target == null ? null : found(resolve(target));
    }

    // An empty spoken request asks for anything, which without the server means what played last
    static String requestedId(String mediaId, String spoken, BooleanSupplier offline) {
        if (spoken != null && spoken.trim().isEmpty() && offline.getAsBoolean()) {
            return "recent";
        }
        return mediaId == null ? "" : mediaId;
    }

    // An empty query plays recent. A matching title wins over an artist, and an artist over single tracks
    QueueResolver.ResolvedQueue resolveSearch(String query) {
        List<String> words = words(query);
        if (words.isEmpty()) {
            return resolveRecent(remembered.lastPlayed());
        }
        String phrase = String.join(" ", words);
        OfflineCatalog.Album best = null;
        for (OfflineCatalog.Album album : ordered()) {
            if (!matches(album.title, words)) continue;
            if (String.join(" ", words(album.title)).equals(phrase)) {
                best = album;
                break;
            }
            if (best == null) best = album;
        }
        if (best != null) {
            return found(resolve(new Target(kindOf(best), best.mediaId, null)));
        }
        List<Track> tracks = new ArrayList<>();
        for (OfflineCatalog.Album album : sorted("music")) {
            if (matches(album.albumArtist, words)) {
                addTracks(tracks, album, queue(album));
            }
        }
        if (tracks.isEmpty()) {
            for (Hit hit : trackHits(words)) {
                addTracks(tracks, hit.album, Collections.singletonList(hit.file));
            }
        }
        return found(new QueueResolver.ResolvedQueue(tracks, 0, 0));
    }

    // The last played download, or else the audiobook this device played most recently
    QueueResolver.ResolvedQueue resolveRecent(SessionStore.LastPlayed last) {
        Target target = held(last);
        if (target != null) {
            QueueResolver.ResolvedQueue played = resolve(target);
            if (!played.tracks.isEmpty()) {
                Track start = played.tracks.get(played.startIndex);
                if (target.fileId != null && !start.isAudiobook() && start.mediaFileId.equals(target.fileId)) {
                    return new QueueResolver.ResolvedQueue(played.tracks, played.startIndex, Math.max(0, last.positionMs));
                }
                return played;
            }
        }
        for (OfflineCatalog.Album book : rememberedBooks()) {
            QueueResolver.ResolvedQueue resumed = resolve(new Target("audiobook", book.mediaId, null));
            if (!resumed.tracks.isEmpty()) {
                return resumed;
            }
        }
        return null;
    }

    // Tracks played from a playlist are remembered under their album, so a playlist holding the file stands in for an album never downloaded
    private Target held(SessionStore.LastPlayed last) {
        Target target = last == null ? null : Target.parse(last.mediaId);
        if (target == null || target.fileId == null) {
            return target;
        }
        OfflineCatalog.Album album = find(target);
        if (album != null && indexOf(queue(album), target.fileId) >= 0) {
            return target;
        }
        for (OfflineCatalog.Album playlist : sorted("playlist")) {
            if (indexOf(queue(playlist), target.fileId) >= 0) {
                return new Target("playlist", playlist.mediaId, target.fileId);
            }
        }
        return target;
    }

    // Playlists keep the order they were saved in, and everything else follows sortAlbumFiles in src/albumFiles.ts
    static List<OfflineCatalog.AlbumFile> playOrder(OfflineCatalog.Album album) {
        List<OfflineCatalog.AlbumFile> files = new ArrayList<>(album.files);
        if (album.isPlaylist()) {
            files.sort(Comparator.comparingInt(file -> file.position == null ? Integer.MAX_VALUE : file.position));
            return files;
        }
        Collator collator = Collator.getInstance();
        files.sort((a, b) -> {
            int disc = Integer.compare(a.disc == null ? 1 : a.disc, b.disc == null ? 1 : b.disc);
            if (disc != 0) return disc;
            int track = Integer.compare(a.track == null ? 9999 : a.track, b.track == null ? 9999 : b.track);
            if (track != 0) return track;
            return collator.compare(a.title.isEmpty() ? a.filePath : a.title, b.title.isEmpty() ? b.filePath : b.title);
        });
        return files;
    }

    // order is the whole book and queued the chapters that can play. A finished or missing chapter moves on to the next one
    static Start audiobookStart(List<OfflineCatalog.AlbumFile> order, PositionMemory.Position remembered, Predicate<OfflineCatalog.AlbumFile> queued) {
        if (remembered == null) {
            return BEGINNING;
        }
        int at = -1;
        for (int i = 0; i < order.size() && at < 0; i++) {
            if (order.get(i).mediaFileId.equals(remembered.mediaFileId)) at = i;
        }
        if (at < 0) {
            return BEGINNING;
        }
        boolean resumes = !remembered.watched && queued.test(order.get(at));
        int index = 0;
        for (int i = 0; i < order.size(); i++) {
            if (!queued.test(order.get(i))) continue;
            if (i == at && resumes) {
                return new Start(index, Math.round(Math.max(0, remembered.positionSeconds) * 1000));
            }
            if (i > at) {
                return new Start(index, 0);
            }
            index++;
        }
        return BEGINNING;
    }

    // The JS track shape, so the app adopts a queue the car built offline like any other
    static Track track(OfflineCatalog.Album album, OfflineCatalog.AlbumFile file) {
        boolean playlist = album.isPlaylist();
        String albumTitle = playlist ? file.albumTitle : album.title;
        String albumArtist = albumArtistOf(album, file);
        JSONObject json = new JSONObject();
        try {
            json.put("mediaFileId", file.mediaFileId);
            json.put("trackTitle", trackTitle(file, albumTitle));
            putText(json, "artist", artistOf(album, file));
            json.putOpt("trackNumber", file.track);
            json.putOpt("discNumber", file.disc);
            json.put("albumId", playlist ? file.albumId : album.mediaId);
            json.put("albumTitle", albumTitle);
            putText(json, "albumArtist", albumArtist);
            if (!playlist && album.year > 0) {
                json.put("albumYear", album.year);
            }
            putText(json, "posterUrl", playlist ? file.posterUrl : album.posterUrl);
            putText(json, "libraryId", playlist ? file.libraryId : first(album.libraryId, file.libraryId));
            json.putOpt("durationSeconds", file.duration);
            json.put("mediaType", playlist ? "music" : album.mediaType);
            json.putOpt("replaygainTrackGain", file.trackGain);
            json.putOpt("replaygainAlbumGain", file.albumGain);
        } catch (JSONException ex) {
            return null;
        }
        return Track.fromWeb(json);
    }

    private QueueResolver.ResolvedQueue resolve(Target target) {
        OfflineCatalog.Album album = find(target);
        if (album == null) {
            return empty();
        }
        List<OfflineCatalog.AlbumFile> queued = queue(album);
        Start start = BEGINNING;
        if (target.fileId != null) {
            for (int i = 0; i < queued.size(); i++) {
                if (queued.get(i).mediaFileId.equals(target.fileId)) start = new Start(i, 0);
            }
        } else if ("audiobook".equals(album.mediaType)) {
            Set<OfflineCatalog.AlbumFile> playing = Collections.newSetFromMap(new IdentityHashMap<>());
            playing.addAll(queued);
            start = audiobookStart(playOrder(album), remembered.position(album.mediaId), playing::contains);
        }
        List<Track> tracks = new ArrayList<>();
        addTracks(tracks, album, queued);
        return new QueueResolver.ResolvedQueue(tracks, Math.min(start.index, Math.max(0, tracks.size() - 1)), start.positionMs);
    }

    private static void addTracks(List<Track> tracks, OfflineCatalog.Album album, List<OfflineCatalog.AlbumFile> files) {
        for (OfflineCatalog.AlbumFile file : files) {
            Track track = track(album, file);
            if (track != null) {
                tracks.add(track);
            }
        }
    }

    private List<Row> categories() {
        List<Row> rows = new ArrayList<>();
        for (String category : new String[]{"albums", "audiobooks", "playlists"}) {
            String mediaType = "albums".equals(category) ? "music" : "audiobooks".equals(category) ? "audiobook" : "playlist";
            if (!sorted(mediaType).isEmpty()) {
                rows.add(new Row(category, null, null, null, false, true, null));
            }
        }
        return rows;
    }

    // Books this device remembers lead under continue, the way the server lists started books, and the last played download follows
    private List<Row> recentRows() {
        List<Row> rows = new ArrayList<>();
        Set<String> listed = new HashSet<>();
        for (OfflineCatalog.Album book : rememberedBooks()) {
            rows.add(itemRow(book, BrowseTree.GROUP_CONTINUE));
            listed.add(book.mediaId);
        }
        Target target = held(remembered.lastPlayed());
        OfflineCatalog.Album album = target == null ? null : find(target);
        if (album != null && !listed.contains(album.mediaId) && (target.fileId == null || indexOf(queue(album), target.fileId) >= 0)) {
            rows.add(new Row(target.mediaId(), album.title, album.albumArtist, artworkOf(album), true, false, null));
        }
        return rows;
    }

    private List<OfflineCatalog.Album> rememberedBooks() {
        Map<OfflineCatalog.Album, Long> playedAt = new LinkedHashMap<>();
        for (OfflineCatalog.Album book : sorted("audiobook")) {
            PositionMemory.Position position = remembered.position(book.mediaId);
            if (position != null) {
                playedAt.put(book, position.at);
            }
        }
        List<OfflineCatalog.Album> books = new ArrayList<>(playedAt.keySet());
        books.sort((a, b) -> Long.compare(playedAt.get(b), playedAt.get(a)));
        return books;
    }

    private List<Row> itemRows(List<OfflineCatalog.Album> items) {
        List<Row> rows = new ArrayList<>();
        for (OfflineCatalog.Album album : items) {
            rows.add(itemRow(album, null));
        }
        return rows;
    }

    // Audiobooks play from their row and resume, the way the server lists them
    private Row itemRow(OfflineCatalog.Album album, String group) {
        boolean book = "audiobook".equals(album.mediaType);
        return new Row(new Target(kindOf(album), album.mediaId, null).mediaId(), album.title, album.albumArtist, artworkOf(album), book, !book, group);
    }

    private List<Row> trackRows(String kind, OfflineCatalog.Album album) {
        List<Row> rows = new ArrayList<>();
        for (OfflineCatalog.AlbumFile file : queue(album)) {
            rows.add(trackRow(kind, album, file));
        }
        return rows;
    }

    private Row trackRow(String kind, OfflineCatalog.Album album, OfflineCatalog.AlbumFile file) {
        String albumTitle = album.isPlaylist() ? file.albumTitle : album.title;
        String artwork = album.isPlaylist() && !file.albumId.isEmpty() ? file.albumId : album.mediaId;
        String id = new Target(kind, album.mediaId, file.mediaFileId).mediaId();
        return new Row(id, trackTitle(file, albumTitle), first(file.artist, albumTitle), artwork, true, false, null);
    }

    // Playlists without a saved poster of their own show the cover of the first track's album
    private String artworkOf(OfflineCatalog.Album album) {
        if (!album.isPlaylist() || !album.posterPath.isEmpty()) {
            return album.mediaId;
        }
        List<OfflineCatalog.AlbumFile> queued = queue(album);
        return queued.isEmpty() || queued.get(0).albumId.isEmpty() ? album.mediaId : queued.get(0).albumId;
    }

    private List<OfflineCatalog.Album> byArtist(List<String> name) {
        List<OfflineCatalog.Album> matching = new ArrayList<>();
        String wanted = String.join(" ", name);
        for (OfflineCatalog.Album album : sorted("music")) {
            if (!wanted.isEmpty() && String.join(" ", words(album.albumArtist)).equals(wanted)) {
                matching.add(album);
            }
        }
        return matching;
    }

    private static final class Hit {
        final OfflineCatalog.Album album;
        final OfflineCatalog.AlbumFile file;

        Hit(OfflineCatalog.Album album, OfflineCatalog.AlbumFile file) {
            this.album = album;
            this.file = file;
        }
    }

    private List<Hit> trackHits(List<String> words) {
        List<Hit> hits = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (OfflineCatalog.Album album : ordered()) {
            for (OfflineCatalog.AlbumFile file : queue(album)) {
                if (matches(trackTitle(file, "") + " " + artistOf(album, file), words) && seen.add(file.mediaFileId)) {
                    hits.add(new Hit(album, file));
                }
            }
        }
        return hits;
    }

    private List<OfflineCatalog.Album> ordered() {
        List<OfflineCatalog.Album> all = new ArrayList<>(sorted("music"));
        all.addAll(sorted("audiobook"));
        all.addAll(sorted("playlist"));
        return all;
    }

    // Albums and playlists by title, audiobooks by their number in the series first, as the server lists them
    private List<OfflineCatalog.Album> sorted(String mediaType) {
        List<OfflineCatalog.Album> matching = new ArrayList<>();
        for (OfflineCatalog.Album album : albums) {
            if (mediaType.equals(album.mediaType) && !queue(album).isEmpty()) {
                matching.add(album);
            }
        }
        Comparator<OfflineCatalog.Album> byTitle = (a, b) -> collator.compare(a.title, b.title);
        if ("audiobook".equals(mediaType)) {
            matching.sort(Comparator.<OfflineCatalog.Album>comparingDouble(a -> a.bookNumber == null ? 999999 : a.bookNumber).thenComparing(byTitle));
        } else {
            matching.sort(byTitle);
        }
        return matching;
    }

    private OfflineCatalog.Album find(Target target) {
        for (OfflineCatalog.Album album : albums) {
            if (album.mediaId.equals(target.id) && album.isPlaylist() == "playlist".equals(target.kind) && !queue(album).isEmpty()) {
                return album;
            }
        }
        return null;
    }

    // Files on disk that kids mode allows, in play order, looked up once per request since each check touches the disk
    private List<OfflineCatalog.AlbumFile> queue(OfflineCatalog.Album album) {
        List<OfflineCatalog.AlbumFile> cached = queues.get(album);
        if (cached != null) {
            return cached;
        }
        List<OfflineCatalog.AlbumFile> files = new ArrayList<>();
        boolean albumAllowed = album.isPlaylist() || kids.allows(album.mediaType, album.libraryId, album.certificationAge);
        for (OfflineCatalog.AlbumFile file : albumAllowed ? playOrder(album) : Collections.<OfflineCatalog.AlbumFile>emptyList()) {
            if (album.isPlaylist() && !kids.allows("music", file.libraryId, null)) continue;
            if (onDisk.test(file.localPath)) {
                files.add(file);
            }
        }
        queues.put(album, files);
        return files;
    }

    private static int indexOf(List<OfflineCatalog.AlbumFile> files, String mediaFileId) {
        for (int i = 0; i < files.size(); i++) {
            if (files.get(i).mediaFileId.equals(mediaFileId)) return i;
        }
        return -1;
    }

    private static String albumArtistOf(OfflineCatalog.Album album, OfflineCatalog.AlbumFile file) {
        return album.isPlaylist() ? file.albumArtist : first(album.albumArtist, file.albumArtist);
    }

    private static String artistOf(OfflineCatalog.Album album, OfflineCatalog.AlbumFile file) {
        return first(file.artist, albumArtistOf(album, file));
    }

    private static String kindOf(OfflineCatalog.Album album) {
        return album.isPlaylist() ? "playlist" : "audiobook".equals(album.mediaType) ? "audiobook" : "album";
    }

    // The file name stands in for a missing tag the way trackTitleFromFile does it in src/albumFiles.ts
    private static String trackTitle(OfflineCatalog.AlbumFile file, String albumTitle) {
        if (!file.title.isEmpty()) {
            return file.title;
        }
        if (!file.filePath.isEmpty()) {
            String base = file.filePath.substring(file.filePath.lastIndexOf('/') + 1);
            return base.replaceAll("\\.[^.]+$", "").replace('_', ' ');
        }
        return albumTitle;
    }

    // Case and accents never decide a match, so a spoken "Beyonce" finds "Beyoncé"
    static List<String> words(String text) {
        List<String> words = new ArrayList<>();
        if (text == null) {
            return words;
        }
        String folded = Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT);
        for (String word : folded.split("[^\\p{L}\\p{N}]+")) {
            if (!word.isEmpty()) words.add(word);
        }
        return words;
    }

    private static boolean matches(String text, List<String> words) {
        String folded = String.join(" ", words(text));
        for (String word : words) {
            if (!folded.contains(word)) return false;
        }
        return !folded.isEmpty();
    }

    private static String first(String preferred, String fallback) {
        return preferred == null || preferred.isEmpty() ? fallback : preferred;
    }

    private static void putText(JSONObject json, String key, String value) throws JSONException {
        if (value != null && !value.isEmpty()) {
            json.put(key, value);
        }
    }

    private static List<Row> nonEmpty(List<Row> rows) {
        return rows.isEmpty() ? null : rows;
    }

    private static QueueResolver.ResolvedQueue empty() {
        return new QueueResolver.ResolvedQueue(new ArrayList<>(), 0, 0);
    }

    private static QueueResolver.ResolvedQueue found(QueueResolver.ResolvedQueue queue) {
        return queue.tracks.isEmpty() ? null : queue;
    }

    // kind/id with an optional trailing file id, and favorites, whose only id is the file
    private static final class Target {
        final String kind;
        final String id;
        final String fileId;

        Target(String kind, String id, String fileId) {
            this.kind = kind;
            this.id = id;
            this.fileId = fileId;
        }

        String mediaId() {
            String node = "playlist".equals(kind) && FAVORITES.equals(id) ? FAVORITES : kind + "/" + id;
            return fileId == null ? node : node + "/" + fileId;
        }

        static Target parse(String mediaId) {
            if (mediaId == null || mediaId.isEmpty()) {
                return null;
            }
            String[] parts = mediaId.split("/", -1);
            for (String part : parts) {
                if (part.isEmpty()) return null;
            }
            if (FAVORITES.equals(parts[0]) && parts.length <= 2) {
                return new Target("playlist", FAVORITES, parts.length == 2 ? parts[1] : null);
            }
            boolean kind = "album".equals(parts[0]) || "audiobook".equals(parts[0]) || "playlist".equals(parts[0]);
            if (!kind || parts.length < 2 || parts.length > 3) {
                return null;
            }
            // The server knows the favorites playlist only by its own node
            if ("playlist".equals(parts[0]) && FAVORITES.equals(parts[1])) {
                return null;
            }
            return new Target(parts[0], parts[1], parts.length == 3 ? parts[2] : null);
        }
    }
}
