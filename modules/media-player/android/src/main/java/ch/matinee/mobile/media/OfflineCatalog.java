// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Read-only view of the JS layer's offline catalog and its saved posters, where an unreadable catalog means nothing is downloaded

package ch.matinee.mobile.media;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.net.Uri;
import android.util.Log;
import androidx.core.content.FileProvider;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class OfflineCatalog {

    private static final String TAG = "MatineeMedia";
    static final String CATALOG_PATH = "matinee/catalog.json";
    // Android Auto and the system media controls load artwork URIs themselves, and a content URI needs a grant to be readable by them
    private static final String[] ARTWORK_READERS = {"com.google.android.projection.gearhead", "com.android.systemui"};

    // Posters are keyed by item mediaId or album id, and fileItems maps each media file to its item so a video finds its poster too
    static final class Snapshot {
        final Map<String, String> files = new HashMap<>();
        final Map<String, String> posters = new HashMap<>();
        final Map<String, String> fileItems = new HashMap<>();
        final Map<String, Uri> shared = new HashMap<>();
        final List<Album> audio = new ArrayList<>();
    }

    // One downloaded album, audiobook or playlist. A playlist's files name the album each track comes from
    static final class Album {
        final String mediaId;
        final String mediaType;
        final String title;
        final String albumArtist;
        final int year;
        final Double bookNumber;
        final String libraryId;
        final Integer certificationAge;
        final String posterUrl;
        final String posterPath;
        final List<AlbumFile> files;

        Album(String mediaId, String mediaType, String title, String albumArtist, int year, Double bookNumber, String libraryId,
              Integer certificationAge, String posterUrl, String posterPath, List<AlbumFile> files) {
            this.mediaId = mediaId;
            this.mediaType = mediaType;
            this.title = title;
            this.albumArtist = albumArtist;
            this.year = year;
            this.bookNumber = bookNumber;
            this.libraryId = libraryId;
            this.certificationAge = certificationAge;
            this.posterUrl = posterUrl;
            this.posterPath = posterPath;
            this.files = files;
        }

        boolean isPlaylist() {
            return "playlist".equals(mediaType);
        }
    }

    // Fields come from the cached server answer first and the catalog entry second. An empty localPath is a file of the album that was never downloaded
    static final class AlbumFile {
        final String mediaFileId;
        final String localPath;
        final String title;
        final String artist;
        final Integer track;
        final Integer disc;
        final String filePath;
        final Double duration;
        final Double trackGain;
        final Double albumGain;
        final Integer position;
        final String albumId;
        final String albumTitle;
        final String albumArtist;
        final String libraryId;
        final String posterUrl;

        AlbumFile(String mediaFileId, String localPath, String title, String artist, Integer track, Integer disc, String filePath,
                  Double duration, Double trackGain, Double albumGain, Integer position, String albumId, String albumTitle,
                  String albumArtist, String libraryId, String posterUrl) {
            this.mediaFileId = mediaFileId;
            this.localPath = localPath;
            this.title = title;
            this.artist = artist;
            this.track = track;
            this.disc = disc;
            this.filePath = filePath;
            this.duration = duration;
            this.trackGain = trackGain;
            this.albumGain = albumGain;
            this.position = position;
            this.albumId = albumId;
            this.albumTitle = albumTitle;
            this.albumArtist = albumArtist;
            this.libraryId = libraryId;
            this.posterUrl = posterUrl;
        }
    }

    private final Context context;
    private final Uri placeholder;
    private Snapshot snapshot = new Snapshot();
    private long loadedStamp = -1;
    private String loadedOwner = "";

    OfflineCatalog(Context context) {
        this.context = context.getApplicationContext();
        Resources resources = this.context.getResources();
        placeholder = new Uri.Builder()
            .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
            .authority(this.context.getPackageName())
            .appendPath(resources.getResourceTypeName(R.drawable.cover_placeholder))
            .appendPath(resources.getResourceEntryName(R.drawable.cover_placeholder))
            .build();
    }

    // Placeholder cover. A resource address needs no read grant in the car or over Bluetooth
    Uri placeholderUri() {
        return placeholder;
    }

    File localFile(String mediaFileId, SessionStore.Credentials owner) {
        if (owner == null || mediaFileId == null || mediaFileId.isEmpty()) {
            return null;
        }
        return existing(load(owner).files.get(mediaFileId));
    }

    // Null when the item was not downloaded or its poster is missing, so the caller falls back to the server URL
    synchronized Uri posterUri(String mediaId, SessionStore.Credentials owner) {
        if (owner == null || mediaId == null || mediaId.isEmpty()) {
            return null;
        }
        Snapshot current = load(owner);
        File poster = existing(current.posters.get(mediaId));
        if (poster == null) {
            return null;
        }
        Uri cached = current.shared.get(mediaId);
        if (cached != null) {
            return cached;
        }
        try {
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", poster);
            for (String reader : ARTWORK_READERS) {
                try {
                    context.grantUriPermission(reader, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (RuntimeException ignored) {
                }
            }
            current.shared.put(mediaId, uri);
            return uri;
        } catch (IllegalArgumentException ex) {
            Log.w(TAG, "Offline poster outside the shared paths", ex);
            return null;
        }
    }

    synchronized Uri posterUriForFile(String mediaFileId, SessionStore.Credentials owner) {
        if (owner == null || mediaFileId == null || mediaFileId.isEmpty()) {
            return null;
        }
        return posterUri(load(owner).fileItems.get(mediaFileId), owner);
    }

    List<Album> audio(SessionStore.Credentials owner) {
        if (owner == null) {
            return Collections.emptyList();
        }
        return Collections.unmodifiableList(load(owner).audio);
    }

    boolean onDisk(String localPath) {
        return existing(localPath) != null;
    }

    private File existing(String path) {
        if (path == null || path.isEmpty()) {
            return null;
        }
        File file = new File(context.getFilesDir(), path);
        return file.isFile() && file.length() > 0 ? file : null;
    }

    private synchronized Snapshot load(SessionStore.Credentials owner) {
        File catalog = new File(context.getFilesDir(), CATALOG_PATH);
        long stamp = catalog.isFile() ? catalog.lastModified() : 0;
        if (stamp == loadedStamp && owner.scope().equals(loadedOwner)) {
            return snapshot;
        }
        loadedStamp = stamp;
        loadedOwner = owner.scope();
        Snapshot next = new Snapshot();
        if (stamp != 0) {
            try {
                byte[] raw = new byte[(int) catalog.length()];
                try (java.io.FileInputStream in = new java.io.FileInputStream(catalog)) {
                    int read = 0;
                    while (read < raw.length) {
                        int chunk = in.read(raw, read, raw.length - read);
                        if (chunk < 0) {
                            break;
                        }
                        read += chunk;
                    }
                }
                next = parse(new String(raw, StandardCharsets.UTF_8), owner);
            } catch (Exception ex) {
                Log.w(TAG, "Offline catalog unreadable, streaming instead", ex);
                next = new Snapshot();
            }
        }
        snapshot = next;
        return snapshot;
    }

    static Snapshot parse(String json, SessionStore.Credentials owner) throws JSONException {
        Snapshot next = new Snapshot();
        Map<String, String> covers = new HashMap<>();
        JSONArray items = new JSONObject(json).optJSONArray("items");
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            if (!owner.owns(item.optString("owner", ""))) continue;
            JSONObject artwork = item.optJSONObject("artwork");
            String poster = artwork != null ? text(artwork, "poster") : "";
            String mediaId = text(item, "mediaId");
            if (!mediaId.isEmpty() && !poster.isEmpty()) {
                next.posters.put(mediaId, poster);
            }
            JSONObject itemCovers = item.optJSONObject("covers");
            if (itemCovers != null) {
                for (Iterator<String> keys = itemCovers.keys(); keys.hasNext();) {
                    String albumId = keys.next();
                    String cover = text(itemCovers, albumId);
                    if (!cover.isEmpty()) {
                        covers.putIfAbsent(albumId, cover);
                    }
                }
            }
            JSONArray files = item.optJSONArray("files");
            for (int f = 0; files != null && f < files.length(); f++) {
                JSONObject file = files.getJSONObject(f);
                String id = text(file, "mediaFileId");
                String path = text(file, "localPath");
                if (!id.isEmpty() && !path.isEmpty()) {
                    next.files.put(id, path);
                    if (!mediaId.isEmpty()) {
                        next.fileItems.put(id, mediaId);
                    }
                }
            }
            Album album = album(item, mediaId, poster);
            if (album != null) {
                next.audio.add(album);
            }
        }
        for (Map.Entry<String, String> cover : covers.entrySet()) {
            next.posters.putIfAbsent(cover.getKey(), cover.getValue());
        }
        return next;
    }

    // Null for videos. The certification on the item wins even when null, and older items carry theirs only in the detail
    private static Album album(JSONObject item, String mediaId, String posterPath) throws JSONException {
        String mediaType = text(item, "mediaType");
        if (mediaId.isEmpty() || !("music".equals(mediaType) || "audiobook".equals(mediaType) || "playlist".equals(mediaType))) {
            return null;
        }
        JSONObject detail = item.optJSONObject("detail");
        JSONObject media = detail != null ? detail : new JSONObject();
        boolean playlist = "playlist".equals(mediaType);
        String releaseDate = text(media, "release_date");
        int year = releaseDate.length() >= 4 && releaseDate.substring(0, 4).matches("[0-9]{4}") ? Integer.parseInt(releaseDate.substring(0, 4)) : 0;
        String libraryId = item.has("libraryId") && !item.isNull("libraryId") ? text(item, "libraryId") : text(media, "library_id");
        Integer certificationAge = item.has("certificationAge") ? integer(item, "certificationAge") : integer(media, "certification_age");
        String posterUrl = text(item, "posterUrl");
        if (posterUrl.isEmpty()) {
            posterUrl = text(media, "poster_url");
        }

        Map<String, JSONObject> sources = new LinkedHashMap<>();
        JSONArray sourceList = playlist ? media.optJSONArray("tracks") : media.optJSONArray("files");
        for (int s = 0; sourceList != null && s < sourceList.length(); s++) {
            JSONObject source = sourceList.optJSONObject(s);
            String id = source == null ? "" : text(source, playlist ? "media_file_id" : "id");
            if (!id.isEmpty()) {
                sources.putIfAbsent(id, source);
            }
        }
        List<AlbumFile> albumFiles = new ArrayList<>();
        JSONArray files = item.optJSONArray("files");
        for (int f = 0; files != null && f < files.length(); f++) {
            JSONObject file = files.getJSONObject(f);
            String id = text(file, "mediaFileId");
            if (id.isEmpty()) continue;
            albumFiles.add(albumFile(file, sources.remove(id), playlist));
        }
        if (!playlist) {
            for (JSONObject source : sources.values()) {
                albumFiles.add(albumFile(new JSONObject(), source, false));
            }
        }
        return new Album(
            mediaId,
            mediaType,
            item.has("title") ? text(item, "title") : text(media, "title"),
            playlist ? "" : text(media, "album_artist"),
            year,
            number(media, "book_number"),
            libraryId,
            certificationAge,
            posterUrl,
            posterPath,
            Collections.unmodifiableList(albumFiles)
        );
    }

    // Cached rows with a file path name an untagged file by that path, as trackTitleFromFile does, since the catalog title of such a file is the album's own
    private static AlbumFile albumFile(JSONObject file, JSONObject source, boolean playlist) {
        JSONObject server = source != null ? source : new JSONObject();
        String id = text(file, "mediaFileId");
        String rowTitle = text(server, playlist ? "track_title" : "title");
        String filePath = text(server, "file_path");
        return new AlbumFile(
            id.isEmpty() ? text(server, playlist ? "media_file_id" : "id") : id,
            text(file, "localPath"),
            rowTitle.isEmpty() && filePath.isEmpty() ? text(file, "title") : rowTitle,
            first(text(server, "artist"), text(file, "artist")),
            firstNumber(integer(server, "track_number"), integer(file, "trackNumber")),
            firstNumber(integer(server, "disc_number"), integer(file, "discNumber")),
            filePath,
            firstNumber(number(server, "duration_seconds"), number(file, "durationSeconds")),
            number(server, "replaygain_track_gain"),
            number(server, "replaygain_album_gain"),
            integer(file, "position"),
            first(text(file, "albumId"), text(server, "album_id")),
            first(text(file, "albumTitle"), text(server, "album_title")),
            first(text(file, "albumArtist"), text(server, "album_artist")),
            first(text(file, "libraryId"), text(server, "library_id")),
            text(server, "poster_url")
        );
    }

    private static String first(String preferred, String fallback) {
        return preferred.isEmpty() ? fallback : preferred;
    }

    private static <T> T firstNumber(T preferred, T fallback) {
        return preferred != null ? preferred : fallback;
    }

    // Android's org.json reads a JSON null as the text "null", so every lookup checks for it first
    private static String text(JSONObject json, String key) {
        Object value = json.opt(key);
        return value == null || value == JSONObject.NULL ? "" : String.valueOf(value);
    }

    private static Integer integer(JSONObject json, String key) {
        Object value = json.opt(key);
        return value instanceof Number && Double.isFinite(((Number) value).doubleValue()) ? Integer.valueOf(((Number) value).intValue()) : null;
    }

    private static Double number(JSONObject json, String key) {
        Object value = json.opt(key);
        return value instanceof Number && Double.isFinite(((Number) value).doubleValue()) ? Double.valueOf(((Number) value).doubleValue()) : null;
    }
}
