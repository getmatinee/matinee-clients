// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Client for the server's /api/car/browse catalog, where one fetch backs every page the car asks for so a list keeps its item identities

package ch.matinee.mobile.media;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import java.io.IOException;
import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Function;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class BrowseTree {

    static final String ROOT_ID = "root";
    static final String RECENT_ID = "recent";
    static final String SEARCH_ID = "search";
    static final String GROUP_CONTINUE = "continue";

    // Server category keys the car names on the device. Android Auto shows each as a tab and cuts it after about ten characters
    static final Map<String, Integer> CATEGORY_TITLES;

    // Values of a browse item's optional group field. Any other value leaves its rows without a section title
    static final Map<String, Integer> GROUP_TITLES;

    static {
        Map<String, Integer> categories = new LinkedHashMap<>();
        categories.put(RECENT_ID, R.string.media_browse_recent);
        categories.put("albums", R.string.media_browse_albums);
        categories.put("artists", R.string.media_browse_artists);
        categories.put("genres", R.string.media_browse_genres);
        categories.put("playlists", R.string.media_browse_playlists);
        categories.put("audiobooks", R.string.media_browse_audiobooks);
        categories.put("favorites", R.string.media_browse_favorites);
        CATEGORY_TITLES = Collections.unmodifiableMap(categories);
        Map<String, Integer> groups = new LinkedHashMap<>();
        groups.put(GROUP_CONTINUE, R.string.media_browse_group_continue);
        groups.put("recent", R.string.media_browse_group_recent);
        groups.put("all", R.string.media_browse_group_all);
        GROUP_TITLES = Collections.unmodifiableMap(groups);
    }

    // Must be a width the server renders, or it serves the full-resolution original
    private static final int ARTWORK_WIDTH = 240;

    // Covers the pages the car requests while one list scrolls, and reopening a node still shows current content
    private static final long CACHE_TTL_MS = 30_000L;
    private static final int CACHE_ENTRIES = 8;

    // MediaConstants.EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE, which heads the rows that share it
    private static final String GROUP_TITLE = "android.media.browse.CONTENT_STYLE_GROUP_TITLE_HINT";

    private final Context context;
    private final SessionStore store;
    private final ApiClient api;
    private final ServerReachability reachability;
    private final OfflineCatalog catalog;
    private final PositionMemory positions;

    // Browse requests and a search can land on different threads
    private final Map<String, Cached> cache = Collections.synchronizedMap(
        new LinkedHashMap<String, Cached>(CACHE_ENTRIES, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Cached> eldest) {
                return size() > CACHE_ENTRIES;
            }
        }
    );

    // An offline list answers only while the server stays out of reach, and a server list is never served offline
    private static final class Cached {
        final List<MediaItem> items;
        final long fetchedAt;
        final boolean artwork;
        final boolean offline;

        Cached(List<MediaItem> items, long fetchedAt, boolean artwork, boolean offline) {
            this.items = items;
            this.fetchedAt = fetchedAt;
            this.artwork = artwork;
            this.offline = offline;
        }
    }

    BrowseTree(Context context, SessionStore store, ApiClient api, ServerReachability reachability, OfflineCatalog catalog, PositionMemory positions) {
        this.context = context;
        this.store = store;
        this.api = api;
        this.reachability = reachability;
        this.catalog = catalog;
        this.positions = positions;
    }

    List<MediaItem> children(String parentId) throws IOException, JSONException {
        return reachability.ask(
            () -> fetch(parentId, "/api/car/browse?parent=" + URLEncoder.encode(parentId, "UTF-8")),
            () -> offline(parentId, library -> library.children(parentId))
        );
    }

    List<MediaItem> search(String query) throws IOException, JSONException {
        String trimmed = query == null ? "" : query.trim();
        if (trimmed.isEmpty()) {
            return new ArrayList<>();
        }
        return reachability.ask(
            () -> fetch(SEARCH_ID + "?" + trimmed, "/api/car/browse?parent=" + SEARCH_ID + "&q=" + URLEncoder.encode(trimmed, "UTF-8")),
            () -> offline(SEARCH_ID + "?" + trimmed, library -> library.search(trimmed))
        );
    }

    // Cached under the server's key, so onGetItem still finds a row the car shows from the downloads
    private List<MediaItem> offline(String cacheKey, Function<OfflineLibrary, List<OfflineLibrary.Row>> rows) {
        Cached cached = cache.get(cacheKey);
        if (cached != null && cached.offline && SystemClock.elapsedRealtime() - cached.fetchedAt < CACHE_TTL_MS) {
            return cached.items;
        }
        List<OfflineLibrary.Row> answer = rows.apply(OfflineLibrary.of(store, catalog, positions));
        if (answer == null) {
            return null;
        }
        SessionStore.Credentials owner = store.credentials();
        String downloads = context.getString(R.string.media_browse_offline_group);
        List<MediaItem> items = new ArrayList<>();
        for (OfflineLibrary.Row row : answer) {
            String group = groupTitle(row.group);
            Bundle extras = new Bundle();
            extras.putString(GROUP_TITLE, group != null ? group : downloads);
            MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                .setTitle(row.title != null ? row.title : localizedTitle(row.id, row.id))
                .setIsPlayable(row.playable)
                .setIsBrowsable(row.browsable)
                .setExtras(extras);
            if (row.subtitle != null) {
                metadata.setSubtitle(row.subtitle);
                metadata.setArtist(row.subtitle);
            }
            Uri artwork = row.artworkId == null ? null : catalog.posterUri(row.artworkId, owner);
            if (artwork == null && showsCover(row.id)) {
                artwork = catalog.placeholderUri();
            }
            if (artwork != null) {
                metadata.setArtworkUri(artwork);
            }
            items.add(new MediaItem.Builder().setMediaId(row.id).setMediaMetadata(metadata.build()).build());
        }
        List<MediaItem> stable = Collections.unmodifiableList(items);
        cache.put(cacheKey, new Cached(stable, SystemClock.elapsedRealtime(), true, true));
        return stable;
    }

    // Answered from a fresh cached list, since a server round trip for one row mid-browse only adds latency
    MediaItem item(String mediaId) {
        long now = SystemClock.elapsedRealtime();
        synchronized (cache) {
            for (Cached cached : cache.values()) {
                if (now - cached.fetchedAt >= CACHE_TTL_MS) continue;
                for (MediaItem item : cached.items) {
                    if (item.mediaId.equals(mediaId)) {
                        return item;
                    }
                }
            }
        }
        return node(mediaId);
    }

    // media3 keeps a car's subscription only to an id this answers as browsable, and notifyChildrenChanged skips every other one
    private MediaItem node(String mediaId) {
        if (ROOT_ID.equals(mediaId)) {
            return category(ROOT_ID, context.getApplicationInfo().loadLabel(context.getPackageManager()).toString());
        }
        Integer title = CATEGORY_TITLES.get(mediaId);
        return title == null ? null : category(mediaId, context.getString(title));
    }

    // Every list the car fetched hears of it along with the root, since a subscribed list it still shows would keep the rows of the account before
    void clearCache(Consumer<String> notify) {
        List<String> shown;
        synchronized (cache) {
            shown = new ArrayList<>(cache.keySet());
            cache.clear();
        }
        if (!shown.contains(ROOT_ID)) {
            shown.add(0, ROOT_ID);
        }
        for (String parentId : shown) {
            notify.accept(parentId);
        }
    }

    // Dropped first, or the car's refetch is answered from the list it already shows
    void changed(String parentId, Consumer<String> notify) {
        cache.remove(parentId);
        notify.accept(parentId);
    }

    private List<MediaItem> fetch(String cacheKey, String path) throws IOException, JSONException {
        // Lists built before the asset token arrived show no server covers and are rebuilt once it is there
        boolean artwork = store.imageToken() != null;
        store.ensureAssetToken();
        Cached cached = cache.get(cacheKey);
        if (cached != null && !cached.offline && SystemClock.elapsedRealtime() - cached.fetchedAt < CACHE_TTL_MS
            && (cached.artwork || !artwork)) {
            return cached.items;
        }
        List<MediaItem> stable = parse(api.get(path));
        cache.put(cacheKey, new Cached(stable, SystemClock.elapsedRealtime(), artwork, false));
        return stable;
    }

    List<MediaItem> parse(String body) throws JSONException {
        JSONArray entries = new JSONObject(body).getJSONArray("items");
        List<MediaItem> items = new ArrayList<>();
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.getJSONObject(i);
            String id = entry.getString("id");
            String key = entry.optString("key");
            items.add(
                item(
                    id,
                    localizedTitle(key, entry.optString("title")),
                    entry.optString("subtitle", null),
                    entry.optString("poster_url", null),
                    entry.optBoolean("playable"),
                    entry.optBoolean("browsable"),
                    groupTitle(entry.optString("group", null)),
                    key.isEmpty() && showsCover(id)
                )
            );
        }
        return Collections.unmodifiableList(items);
    }

    // Answering a page with the whole list changes the count under the adapter, which reflows it from the top mid-scroll
    static List<MediaItem> page(List<MediaItem> items, int page, int pageSize) {
        if (pageSize <= 0 || page < 0) {
            return items;
        }
        long from = (long) page * pageSize;
        if (from >= items.size()) {
            return new ArrayList<>();
        }
        int start = (int) from;
        return items.subList(start, Math.min(items.size(), start + pageSize));
    }

    private String localizedTitle(String key, String fallback) {
        Integer title = key == null ? null : CATEGORY_TITLES.get(key);
        return title == null ? fallback : context.getString(title);
    }

    private String groupTitle(String group) {
        Integer title = group == null ? null : GROUP_TITLES.get(group);
        return title == null ? null : context.getString(title);
    }

    // Albums, audiobooks, playlists and their tracks show the placeholder without a cover, while categories, genres and artists show none
    static boolean showsCover(String mediaId) {
        String kind = mediaId.split("/", 2)[0];
        return "album".equals(kind) || "audiobook".equals(kind) || "playlist".equals(kind) || "favorites".equals(kind);
    }

    MediaItem browsable(String id, String title, String posterPath) {
        return item(id, title, null, posterPath, false, true, null, showsCover(id));
    }

    private MediaItem category(String id, String title) {
        return item(id, title, null, null, false, true, null, false);
    }

    private MediaItem item(String id, String title, String subtitle, String posterPath, boolean playable, boolean browsable, String groupTitle,
                           boolean cover) {
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .setTitle(title)
            .setIsPlayable(playable)
            .setIsBrowsable(browsable);
        if (subtitle != null && !subtitle.isEmpty()) {
            metadata.setSubtitle(subtitle);
            metadata.setArtist(subtitle);
        }
        if (groupTitle != null) {
            Bundle extras = new Bundle();
            extras.putString(GROUP_TITLE, groupTitle);
            metadata.setExtras(extras);
        }
        String iconUrl = assetUrl(store, posterPath, ARTWORK_WIDTH);
        if (iconUrl != null) {
            metadata.setArtworkUri(Uri.parse(iconUrl));
        } else if (cover) {
            metadata.setArtworkUri(catalog.placeholderUri());
        }
        return new MediaItem.Builder().setMediaId(id).setMediaMetadata(metadata.build()).build();
    }

    static String assetUrl(SessionStore store, String posterPath) {
        return assetUrl(store, posterPath, ARTWORK_WIDTH);
    }

    // poster_url values are server paths rooted at /api. Null until an asset token exists, since the car logs and keeps these URLs
    static String assetUrl(SessionStore store, String posterPath, int width) {
        if (posterPath == null || posterPath.isEmpty() || "null".equals(posterPath)) {
            return null;
        }
        if (posterPath.startsWith("http")) {
            return posterPath;
        }
        if (!store.isReady()) {
            return null;
        }
        String separator = posterPath.contains("?") ? "&" : "?";
        String token = store.imageToken();
        if (token == null) {
            return null;
        }
        try {
            return store.baseUrl() + posterPath + separator + "w=" + width + "&token="
                + URLEncoder.encode(token, "UTF-8");
        } catch (UnsupportedEncodingException ex) {
            return null;
        }
    }
}
