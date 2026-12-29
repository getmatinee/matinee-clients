// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Queue entries carry the track's own JSON in their extras, so the app can adopt a queue the car built without asking the server again

package ch.matinee.mobile.media;

import android.content.ContentResolver;
import android.net.Uri;
import android.os.Bundle;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import org.json.JSONException;
import org.json.JSONObject;

final class MediaItems {

    private static final String EXTRA_TRACK = "matinee.track";

    // Android Auto media extension keys from androidx.car.app, which the app does not otherwise depend on
    private static final String KEY_SUBTITLE_LINK_MEDIA_ID = "androidx.car.app.mediaextensions.KEY_SUBTITLE_LINK_MEDIA_ID";
    private static final String KEY_DESCRIPTION_LINK_MEDIA_ID = "androidx.car.app.mediaextensions.KEY_DESCRIPTION_LINK_MEDIA_ID";

    private MediaItems() {}

    static MediaItem of(Track track, SessionStore store, OfflineCatalog catalog) {
        Bundle extras = new Bundle();
        extras.putString(EXTRA_TRACK, track.json.toString());
        // The car links the artist and album lines only when subtitle and description are set explicitly
        putLink(extras, KEY_SUBTITLE_LINK_MEDIA_ID, track.artistLinkId());
        putLink(extras, KEY_DESCRIPTION_LINK_MEDIA_ID, track.albumLinkId());
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .setTitle(track.title)
            .setArtist(track.subtitle())
            .setSubtitle(track.subtitle())
            .setAlbumTitle(track.albumTitle)
            .setDescription(track.albumLine())
            .setIsPlayable(true)
            .setIsBrowsable(false)
            .setExtras(extras)
            .setArtworkUri(artworkUri(track, store, catalog, 480));
        return new MediaItem.Builder()
            .setMediaId(track.mediaFileId)
            .setUri(StreamResolver.trackUri(track.mediaFileId))
            .setMediaMetadata(metadata.build())
            .build();
    }

    private static void putLink(Bundle extras, String key, String mediaId) {
        if (!mediaId.isEmpty()) {
            extras.putString(key, mediaId);
        }
    }

    static List<MediaItem> of(List<Track> tracks, SessionStore store, OfflineCatalog catalog) {
        List<MediaItem> items = new ArrayList<>(tracks.size());
        for (Track track : tracks) {
            items.add(of(track, store, catalog));
        }
        return items;
    }

    // The poster saved with a download wins, since the server copy is unreachable offline, and the placeholder stands in when neither exists
    static Uri artworkUri(Track track, SessionStore store, OfflineCatalog catalog, int width) {
        Uri local = catalog.posterUri(track.albumId, store.credentials());
        if (local != null) {
            return local;
        }
        String remote = BrowseTree.assetUrl(store, track.posterUrl, width);
        return remote != null ? Uri.parse(remote) : catalog.placeholderUri();
    }

    // Null when the cover stays. A new asset token alone never changes it
    static List<MediaItem> withCurrentArtwork(List<MediaItem> queued, SessionStore store, OfflineCatalog catalog) {
        Uri placeholder = catalog.placeholderUri();
        List<MediaItem> updated = new ArrayList<>(queued.size());
        for (MediaItem item : queued) {
            Track track = trackOf(item);
            Uri before = item.mediaMetadata.artworkUri;
            Uri after = track != null ? artworkUri(track, store, catalog, 480) : before;
            boolean moved = !Objects.equals(before, after) && (isLocal(before) || isLocal(after) || placeholder.equals(before));
            updated.add(moved
                ? item.buildUpon().setMediaMetadata(item.mediaMetadata.buildUpon().setArtworkUri(after).build()).build()
                : null);
        }
        return updated;
    }

    private static boolean isLocal(Uri uri) {
        return uri != null && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme());
    }

    static Track trackOf(MediaItem item) {
        if (item == null || item.mediaMetadata.extras == null) {
            return null;
        }
        String raw = item.mediaMetadata.extras.getString(EXTRA_TRACK);
        if (raw == null || raw.isEmpty()) {
            return null;
        }
        try {
            return Track.fromWeb(new JSONObject(raw));
        } catch (JSONException ex) {
            return null;
        }
    }

    // Items from a browse tap are a bare media id waiting to be resolved
    static boolean carriesTracks(List<MediaItem> items) {
        return !items.isEmpty() && trackOf(items.get(0)) != null;
    }
}
