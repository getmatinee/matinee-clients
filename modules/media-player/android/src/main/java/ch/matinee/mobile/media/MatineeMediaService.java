// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// ExoPlayer session behind the lock screen, bluetooth and Android Auto, so a car can start music with the phone locked and the app never opened

package ch.matinee.mobile.media;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.ResolvingDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.CommandButton;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaLibraryService;
import androidx.media3.session.MediaSession;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionCommands;
import androidx.media3.session.SessionError;
import androidx.media3.session.SessionResult;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.SettableFuture;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;

@OptIn(markerClass = UnstableApi.class)
public class MatineeMediaService extends MediaLibraryService {

    private static final String TAG = "MatineeMedia";
    private static final String CHANNEL_ID = "playback";
    private static final int NOTIFICATION_ID = 1;
    private static final String RECENT_ROOT_ID = "recent-root";

    static final String COMMAND_FAVORITE = "matinee.favorite";
    static final String COMMAND_SET_FAVORITE = "matinee.favorite.set";
    static final String COMMAND_VOLUME = "matinee.volume";
    static final String COMMAND_SLEEP_TIMER = "matinee.sleepTimer";
    static final String COMMAND_QUALITY = "matinee.quality";
    static final String COMMAND_STOP = "matinee.stop";
    static final String EVENT_ERROR = "matinee.event.error";
    static final String EVENT_SLEEP_ELAPSED = "matinee.event.sleepElapsed";
    static final String EVENT_FAVORITE = "matinee.event.favorite";

    // The recover budget is the JS player's too. The seek settle keeps a dragged scrubber from reporting every position it passes
    private static final long TICK_MS = 1000;
    private static final long SEEK_SETTLE_MS = 600;
    private static final long FADE_IN_MS = 120;
    private static final int RECOVER_MAX_ATTEMPTS = 5;
    private static final long RECOVER_MIN_GAP_MS = 5000;

    private final Handler handler = new Handler(Looper.getMainLooper());

    // Reached directly, so a catalog write refreshes a live player's artwork without starting this service
    private static MatineeMediaService running;

    // Called from the writer's thread, so queued tracks follow a download that came or went in the offline catalog
    public static void documentWritten(String path) {
        if (!OfflineCatalog.CATALOG_PATH.equals(path)) {
            return;
        }
        new Handler(Looper.getMainLooper()).post(() -> {
            MatineeMediaService service = running;
            if (service != null) {
                service.refreshArtwork();
            }
        });
    }

    private SessionStore store;
    private ServerReachability reachability;
    private ApiClient api;
    private ExecutorService executor;
    private ExecutorService browseExecutor;
    private OfflineCatalog catalog;
    private PositionMemory positions;
    private StreamResolver streams;
    private BrowseTree browseTree;
    private RecentRefresh recent;
    private QueueResolver queueResolver;
    private ProgressReporter progress;
    private ArtworkCache artwork;
    private CallerAllowlist allowlist;
    private ExoPlayer exoPlayer;
    private TransportPlayer player;
    private VolumeRamp ramp;
    private MediaLibrarySession session;

    private Set<String> favoriteIds;
    // Bumped on every account change, so a favorites answer fetched for the previous account is dropped
    private int favoritesGeneration;
    private SharedPreferences.OnSharedPreferenceChangeListener accountWatch;
    private Boolean favorite;
    private boolean sleepAtTrackEnd;
    private Runnable sleepTimer;
    private Runnable seekSettle;
    private final MissingTracks missing = new MissingTracks();
    private int recoverAttempts;
    private int recoverGeneration;
    private boolean sessionExpired;
    private long lastRecoverMs;
    // Survives a cleared queue, so the stopped report still has its track
    private Track lastTrack;
    private long lastPositionMs;
    private String readyFileId;
    private Boolean reportedPaused;
    private final Set<String> stoppedFiles = new java.util.HashSet<>();
    private boolean webVolume;
    private boolean refreshingArtwork;
    private String rememberedFileId;
    private long rememberedPositionMs;

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (player.isPlaying()) {
                recoverAttempts = 0;
                missing.clear();
                remember();
                progress.save(lastTrack, player.getCurrentPosition() / 1000.0, false, false, false);
                rememberPlayed();
            }
            handler.postDelayed(this, TICK_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        store = new SessionStore(this);
        reachability = new ServerReachability(SystemClock::elapsedRealtime, this::hasNetwork);
        // The car redraws its root from the downloads or from the server as soon as either becomes the answer
        reachability.onFlip(() -> handler.post(() -> {
            if (session != null) session.notifyChildrenChanged(BrowseTree.ROOT_ID, Integer.MAX_VALUE, null);
        }));
        api = new ApiClient(store, reachability);
        executor = Executors.newFixedThreadPool(3);
        // Browsing has its own thread, since a browse the car waits too long for is re-issued and redraws the list
        browseExecutor = Executors.newSingleThreadExecutor();
        // Tracks queued before the first token carry the placeholder until the token arrives and their server cover takes its place
        SessionStore.useAssetTokens(new AssetTokenCache(reachability.skipWhileOffline(() -> api.get(AssetTokenCache.PATH)), browseExecutor,
            () -> handler.post(() -> {
                if (running == this) refreshArtwork();
            })));
        catalog = new OfflineCatalog(this);
        positions = new PositionMemory(this);
        streams = new StreamResolver(api, store, catalog, executor);
        browseTree = new BrowseTree(this, store, api, reachability, catalog, positions);
        recent = new RecentRefresh(handler::postDelayed, () -> {
            // Due after onDestroy, whose session is already released
            if (running != this) return;
            browseTree.changed(BrowseTree.RECENT_ID, parentId -> session.notifyChildrenChanged(parentId, Integer.MAX_VALUE, null));
        });
        accountWatch = store.watchAccount(this::onAccountChanged);
        queueResolver = new QueueResolver(api);
        artwork = new ArtworkCache(this, executor, store);
        progress = new ProgressReporter(api, store, executor, new ProgressQueue(this), positions, this::onSessionExpired, streams::attemptId,
            recent::recorded);
        progress.flushQueued();
        allowlist = new CallerAllowlist();
        allowlist.require(getPackageName(), signatureDigest(getPackageManager(), getPackageName()));

        DataSource.Factory sources = new ResolvingDataSource.Factory(new DefaultDataSource.Factory(this), streams);
        exoPlayer = new ExoPlayer.Builder(this)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(sources))
            .setAudioAttributes(
                new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
                true
            )
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build();
        exoPlayer.addListener(new PlayerEvents());
        ramp = new VolumeRamp(exoPlayer);
        player = new TransportPlayer(exoPlayer);

        MediaLibrarySession.Builder builder = new MediaLibrarySession.Builder(this, player, new LibraryCallback())
            .setBitmapLoader(artwork);
        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launchIntent != null) {
            builder.setSessionActivity(
                PendingIntent.getActivity(this, 0, launchIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)
            );
        }
        session = builder.build();

        DefaultMediaNotificationProvider notifications = new DefaultMediaNotificationProvider.Builder(this)
            .setChannelId(CHANNEL_ID)
            .setChannelName(R.string.media_channel_playback)
            .setNotificationId(NOTIFICATION_ID)
            .build();
        notifications.setSmallIcon(R.drawable.ic_stat_matinee);
        setMediaNotificationProvider(notifications);

        running = this;
        handler.postDelayed(ticker, TICK_MS);
    }

    @Nullable
    @Override
    public MediaLibrarySession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    @Override
    public void onDestroy() {
        running = null;
        store.unwatchAccount(accountWatch);
        handler.removeCallbacks(ticker);
        cancelSleepTimer();
        progress.stopPausedKeepAlive();
        remember();
        stopTrack(lastTrack, lastPositionMs, false);
        executor.execute(streams.retireAll());
        ramp.cancel();
        session.release();
        exoPlayer.release();
        streams.afterStops(executor::shutdown);
        browseExecutor.shutdown();
        super.onDestroy();
    }

    private Track currentTrack() {
        return MediaItems.trackOf(player.getCurrentMediaItem());
    }

    private boolean hasNetwork() {
        ConnectivityManager connectivity = getSystemService(ConnectivityManager.class);
        return connectivity == null || connectivity.getActiveNetwork() != null;
    }

    private OfflineLibrary downloads() {
        return OfflineLibrary.of(store, catalog, positions);
    }

    private void remember() {
        Track track = currentTrack();
        if (track != null) {
            lastTrack = track;
            lastPositionMs = player.getCurrentPosition();
        }
    }

    private void stopTrack(Track track, long positionMs, boolean watched) {
        if (track == null || !stoppedFiles.add(track.mediaFileId)) return;
        java.util.concurrent.CompletableFuture<String> attempt = streams.attemptWhenReady(track.mediaFileId);
        SessionStore.Credentials credentials = store.credentials();
        Runnable release = streams.retire(track.mediaFileId);
        java.util.concurrent.CompletableFuture<Void> stopped = new java.util.concurrent.CompletableFuture<>();
        streams.waitForStop(stopped);
        attempt.whenComplete((value, error) -> {
            Runnable report = () -> {
                if (error != null) {
                    executor.execute(release);
                    stopped.complete(null);
                    return;
                }
                progress.save(track, positionMs / 1000.0, true, true, true, watched, value, credentials, () -> {
                    release.run();
                    stopped.complete(null);
                });
            };
            if (Looper.myLooper() == handler.getLooper()) report.run();
            else handler.post(report);
        });
    }

    private void reportPlayback() {
        Track track = currentTrack();
        if (track == null || sessionExpired) return;
        boolean ready = player.getPlaybackState() == Player.STATE_READY;
        if (ready) {
            readyFileId = track.mediaFileId;
            stoppedFiles.remove(track.mediaFileId);
        }
        if (!track.mediaFileId.equals(readyFileId)) return;
        boolean paused = !player.getPlayWhenReady() || player.getPlaybackSuppressionReason() != Player.PLAYBACK_SUPPRESSION_REASON_NONE;
        if (!ready && !paused) {
            progress.stopPausedKeepAlive();
            return;
        }
        remember();
        if (!Boolean.valueOf(paused).equals(reportedPaused)) {
            if (!paused) progress.reset();
            progress.save(track, lastPositionMs / 1000.0, paused, false, true);
            reportedPaused = paused;
        }
        if (paused) {
            progress.startPausedKeepAlive(track.mediaFileId, () -> {
                Track current = currentTrack();
                if (current != null && current.mediaFileId.equals(track.mediaFileId)) {
                    progress.save(current, player.getCurrentPosition() / 1000.0, true, false, true);
                }
            });
        } else {
            progress.stopPausedKeepAlive();
        }
    }

    // Cached lists and favorites belong to the account they were fetched for, and so do the lists the car shows, kids mode included
    private void onAccountChanged() {
        favoritesGeneration++;
        favoriteIds = null;
        browseTree.clearCache(parentId -> {
            if (session != null) session.notifyChildrenChanged(parentId, Integer.MAX_VALUE, null);
        });
        refreshFavorite();
    }

    // The server retired the paused session, so the next play mints a fresh one at the same position
    private void onSessionExpired(String mediaFileId, String reason) {
        Track track = currentTrack();
        if (track == null || !mediaFileId.equals(track.mediaFileId)) return;
        sessionExpired = true;
        recoverGeneration++;
        progress.stopPausedKeepAlive();
        progress.retire(mediaFileId);
        streams.invalidate(mediaFileId);
        player.pause();
        broadcastExpired(reason);
    }

    private void broadcastExpired(String reason) {
        Bundle args = new Bundle();
        args.putString("kind", "expired");
        if (reason != null && !reason.isEmpty()) {
            args.putString("reason", reason);
        }
        session.broadcastCustomCommand(new SessionCommand(EVENT_ERROR, Bundle.EMPTY), args);
    }

    // Paused first, so no client keeps showing a play intent for a stream that is not coming
    private void giveUp(String kind, String limit) {
        player.pause();
        broadcastError(kind, limit);
    }

    private void skipMissing() {
        Track track = currentTrack();
        if (track != null) missing.add(track.mediaFileId);
        int next = missing.next(player);
        if (next == C.INDEX_UNSET) {
            missing.clear();
            giveUp("missing", null);
            return;
        }
        player.seekTo(next, 0);
        exoPlayer.prepare();
    }

    private void broadcastError(String kind, String limit) {
        Bundle args = new Bundle();
        args.putString("kind", kind);
        if (limit != null) {
            args.putString("limit", limit);
        }
        session.broadcastCustomCommand(new SessionCommand(EVENT_ERROR, Bundle.EMPTY), args);
    }

    private void refreshArtwork() {
        int count = exoPlayer.getMediaItemCount();
        if (count == 0) {
            return;
        }
        List<MediaItem> queued = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            queued.add(exoPlayer.getMediaItemAt(i));
        }
        executor.execute(() -> {
            List<MediaItem> updated = MediaItems.withCurrentArtwork(queued, store, catalog);
            handler.post(() -> applyArtwork(queued, updated));
        });
    }

    // The stream URI stays the same, so ExoPlayer swaps the metadata without rebuffering
    private void applyArtwork(List<MediaItem> queued, List<MediaItem> updated) {
        if (exoPlayer.getMediaItemCount() != queued.size()) {
            return;
        }
        for (int i = 0; i < updated.size(); i++) {
            MediaItem next = updated.get(i);
            if (next == null || !queued.get(i).equals(exoPlayer.getMediaItemAt(i))) {
                continue;
            }
            refreshingArtwork = true;
            try {
                exoPlayer.replaceMediaItem(i, next);
            } finally {
                refreshingArtwork = false;
            }
        }
    }

    // Taken from the queued item, which already resolved its poster, so the ticker never touches the catalog
    private String currentArtwork() {
        MediaItem item = player.getCurrentMediaItem();
        Uri artwork = item != null ? item.mediaMetadata.artworkUri : null;
        return artwork != null ? artwork.toString() : null;
    }

    private void rememberPlayed() {
        Track track = currentTrack();
        if (track == null) {
            return;
        }
        long positionMs = player.getCurrentPosition();
        if (!SessionStore.rememberWorthy(track.mediaFileId, rememberedFileId, positionMs, rememberedPositionMs)) {
            return;
        }
        rememberedFileId = track.mediaFileId;
        rememberedPositionMs = positionMs;
        store.ensureAssetToken();
        store.rememberPlayed(
            track.browseMediaId(),
            track.mediaFileId,
            track.title,
            track.subtitle(),
            currentArtwork(),
            positionMs
        );
    }

    // The stream sessions are only freed after the stopped report is on its way
    private void stopAndReport() {
        progress.stopPausedKeepAlive();
        cancelSleepTimer();
        remember();
        Track stopped = lastTrack;
        long positionMs = lastPositionMs;
        player.stop();
        player.clearMediaItems();
        // Cleared first, or the transition listener reports this same teardown a second time
        lastTrack = null;
        lastPositionMs = 0;
        stopTrack(stopped, positionMs, false);
        executor.execute(streams.retireAll());
    }

    // ReplayGain for a queue the car started with the app closed, skipped once the app's volume push carries the gain
    private void applyNativeGain(Track incoming) {
        if (webVolume) {
            return;
        }
        if (!store.volumeLeveling()) {
            ramp.setTarget(1f);
            return;
        }
        List<Track> queue = new ArrayList<>();
        for (int i = 0; i < player.getMediaItemCount(); i++) {
            Track track = MediaItems.trackOf(player.getMediaItemAt(i));
            if (track != null) {
                queue.add(track);
            }
        }
        ramp.setTarget((float) ReplayGain.factor(queue, incoming));
    }

    // Held natively too, or with the app closed the car's heart would start out lying about the playing track
    private void refreshFavorite() {
        Track track = currentTrack();
        if (track == null || track.isAudiobook()) {
            setFavorite(null);
            return;
        }
        if (favoriteIds != null) {
            setFavorite(favoriteIds.contains(track.mediaFileId));
            return;
        }
        if (!api.isReady()) {
            return;
        }
        final int generation = favoritesGeneration;
        executor.execute(() -> {
            Set<String> ids = new HashSet<>();
            try {
                JSONArray raw = new JSONArray(api.get("/api/music/favorites/ids"));
                for (int i = 0; i < raw.length(); i++) {
                    ids.add(raw.getString(i));
                }
            } catch (Exception ex) {
                Log.w(TAG, "Favorite ids unavailable", ex);
                return;
            }
            handler.post(() -> {
                if (generation != favoritesGeneration) return;
                favoriteIds = ids;
                refreshFavorite();
            });
        });
    }

    private void setFavorite(Boolean next) {
        if (next == null ? favorite == null : next.equals(favorite)) {
            return;
        }
        favorite = next;
        updateCustomLayout();
    }

    // The playing track's artist and album lines link here, often long after the browse list that named them left the cache
    private MediaItem linkTarget(String mediaId) {
        if (mediaId.startsWith("artist/") && mediaId.length() > "artist/".length()) {
            return browseTree.browsable(mediaId, mediaId.substring("artist/".length()), null);
        }
        if (!mediaId.startsWith("album/") || mediaId.indexOf('/', "album/".length()) >= 0) {
            return null;
        }
        String albumId = mediaId.substring("album/".length());
        for (int i = 0; i < player.getMediaItemCount(); i++) {
            Track track = MediaItems.trackOf(player.getMediaItemAt(i));
            if (track != null && albumId.equals(track.albumId)) {
                return browseTree.browsable(mediaId, track.albumTitle, track.posterUrl);
            }
        }
        return null;
    }

    private void updateCustomLayout() {
        if (favorite == null) {
            session.setCustomLayout(ImmutableList.of());
            return;
        }
        CommandButton button = new CommandButton.Builder()
            .setSessionCommand(new SessionCommand(COMMAND_FAVORITE, Bundle.EMPTY))
            .setDisplayName(getString(R.string.media_action_favorite))
            .setIconResId(favorite ? R.drawable.ic_heart_filled : R.drawable.ic_heart_outline)
            .setEnabled(true)
            .build();
        session.setCustomLayout(ImmutableList.of(button));
    }

    private void toggleFavorite() {
        Track track = currentTrack();
        if (track == null || track.isAudiobook() || !api.isReady()) {
            return;
        }
        final String fileId = track.mediaFileId;
        final boolean next = !Boolean.TRUE.equals(favorite);
        setFavorite(next);
        executor.execute(() -> {
            try {
                api.send("/api/music/favorites/" + fileId, next ? "PUT" : "DELETE", null, store.credentials());
            } catch (Exception ex) {
                Log.w(TAG, "Favorite toggle failed", ex);
                handler.post(() -> setFavorite(!next));
                return;
            }
            handler.post(() -> {
                if (favoriteIds != null) {
                    if (next) {
                        favoriteIds.add(fileId);
                    } else {
                        favoriteIds.remove(fileId);
                    }
                }
                Bundle args = new Bundle();
                args.putString("mediaFileId", fileId);
                args.putBoolean("favorite", next);
                session.broadcastCustomCommand(new SessionCommand(EVENT_FAVORITE, Bundle.EMPTY), args);
            });
        });
    }

    private void setSleepTimer(String kind, long endsAt) {
        cancelSleepTimer();
        if ("minutes".equals(kind)) {
            sleepTimer = this::onSleepElapsed;
            handler.postDelayed(sleepTimer, Math.max(0, endsAt - System.currentTimeMillis()));
        } else if ("track".equals(kind)) {
            sleepAtTrackEnd = true;
            exoPlayer.setPauseAtEndOfMediaItems(true);
        }
    }

    private void cancelSleepTimer() {
        if (sleepTimer != null) {
            handler.removeCallbacks(sleepTimer);
            sleepTimer = null;
        }
        sleepAtTrackEnd = false;
        exoPlayer.setPauseAtEndOfMediaItems(false);
    }

    private void onSleepElapsed() {
        cancelSleepTimer();
        player.pause();
        session.broadcastCustomCommand(new SessionCommand(EVENT_SLEEP_ELAPSED, Bundle.EMPTY), Bundle.EMPTY);
    }

    // Shared with the video session, which admits exactly the same callers
    static CallerAllowlist.Caller caller(Context context, MediaSession.ControllerInfo info) {
        PackageManager packages = context.getPackageManager();
        String packageName = info.getPackageName();
        boolean contentControl =
            packages.checkPermission(android.Manifest.permission.MEDIA_CONTENT_CONTROL, packageName)
                == PackageManager.PERMISSION_GRANTED;
        return new CallerAllowlist.Caller(packageName, signatureDigest(packages, packageName), info.getUid(), contentControl);
    }

    static String signatureDigest(PackageManager packages, String packageName) {
        try {
            Signature[] signatures;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = packages.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES);
                signatures = info.signingInfo != null ? info.signingInfo.getApkContentsSigners() : null;
            } else {
                signatures = packages.getPackageInfo(packageName, PackageManager.GET_SIGNATURES).signatures;
            }
            if (signatures == null || signatures.length == 0) {
                return "";
            }
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray());
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(Character.forDigit((b >> 4) & 0xf, 16)).append(Character.forDigit(b & 0xf, 16));
            }
            return hex.toString();
        } catch (Exception ex) {
            return "";
        }
    }

    private MediaItem browseItem(String mediaId, String title, String subtitle, String artworkUrl, boolean playable, boolean browsable) {
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .setTitle(title)
            .setIsPlayable(playable)
            .setIsBrowsable(browsable);
        if (subtitle != null && !subtitle.isEmpty()) {
            metadata.setSubtitle(subtitle);
            metadata.setArtist(subtitle);
        }
        if (artworkUrl != null && !artworkUrl.isEmpty()) {
            metadata.setArtworkUri(Uri.parse(artworkUrl));
        }
        return new MediaItem.Builder().setMediaId(mediaId).setMediaMetadata(metadata.build()).build();
    }

    private interface BrowseWork {
        List<MediaItem> run() throws Exception;
    }

    private ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> browseAsync(
        String label,
        BrowseWork work,
        @Nullable LibraryParams params
    ) {
        SettableFuture<LibraryResult<ImmutableList<MediaItem>>> future = SettableFuture.create();
        // Queued ahead of the browse on the same single thread, so the first list already carries the asset token
        store.ensureAssetToken();
        browseExecutor.execute(() -> {
            try {
                future.set(LibraryResult.ofItemList(ImmutableList.copyOf(work.run()), params));
            } catch (Exception ex) {
                // The car shows a bare "no items" otherwise, which says nothing when the server is unreachable or the token was revoked
                Log.w(TAG, "Browse failed for " + label, ex);
                String message = store.isReady()
                    ? getString(R.string.media_browse_error)
                    : getString(R.string.media_browse_reconnect);
                future.set(
                    LibraryResult.ofItemList(
                        ImmutableList.of(browseItem("error", message, null, null, false, false)),
                        params
                    )
                );
            }
        });
        return future;
    }

    // Root for the system's resumption card. The library entry keeps a stale or empty last-played row from being a dead end
    private List<MediaItem> recentItems() {
        List<MediaItem> items = new ArrayList<>();
        SessionStore.LastPlayed last = store.lastPlayed();
        if (last != null) {
            String artwork = last.artworkUrl.isEmpty() ? catalog.placeholderUri().toString() : last.artworkUrl;
            items.add(browseItem(last.mediaId, last.title, last.artist, artwork, true, false));
        }
        items.add(browseItem(BrowseTree.ROOT_ID, getString(R.string.media_browse_library), null, null, false, true));
        if (!store.isReady()) {
            items.add(browseItem("reconnect", getString(R.string.media_browse_reconnect), null, null, false, false));
        }
        return items;
    }

    private final class PlayerEvents implements Player.Listener {

        @Override
        public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
            if (playWhenReady) sessionExpired = false;
        }

        @Override
        public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
            // New artwork on the same track is not a track change, and handling it as one would fade and report again
            if (refreshingArtwork) {
                return;
            }
            recoverGeneration++;
            sessionExpired = false;
            Track incoming = MediaItems.trackOf(mediaItem);
            progress.stopPausedKeepAlive();
            // Reset first, so the stopped report marks the outgoing file and the duplicate the discontinuity produces is dropped
            progress.reset();
            if (lastTrack != null && (incoming == null || !lastTrack.mediaFileId.equals(incoming.mediaFileId))) {
                stopTrack(lastTrack, lastPositionMs, false);
            }
            readyFileId = null;
            reportedPaused = null;
            if (seekSettle != null) handler.removeCallbacks(seekSettle);
            lastTrack = incoming;
            lastPositionMs = player.getCurrentPosition();
            if (incoming != null) stoppedFiles.remove(incoming.mediaFileId);
            applyNativeGain(incoming);
            ramp.fadeIn(FADE_IN_MS);
            rememberPlayed();
            refreshFavorite();
        }

        @Override
        public void onPositionDiscontinuity(
            @NonNull Player.PositionInfo oldPosition,
            @NonNull Player.PositionInfo newPosition,
            int reason
        ) {
            if (oldPosition.mediaItemIndex != newPosition.mediaItemIndex) {
                // Retired right away, so live views move on instead of showing the outgoing track as paused forever
                stopTrack(MediaItems.trackOf(oldPosition.mediaItem), oldPosition.positionMs, false);
                return;
            }
            if (reason == Player.DISCONTINUITY_REASON_SEEK) {
                if (seekSettle != null) {
                    handler.removeCallbacks(seekSettle);
                }
                seekSettle = () -> {
                    Track track = currentTrack();
                    if (track != null && track.mediaFileId.equals(readyFileId)) {
                        progress.save(track, player.getCurrentPosition() / 1000.0, !player.getPlayWhenReady(), false, true);
                    }
                };
                handler.postDelayed(seekSettle, SEEK_SETTLE_MS);
            }
        }

        @Override
        public void onEvents(@NonNull Player source, @NonNull Player.Events events) {
            if (events.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED,
                Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_PLAYBACK_SUPPRESSION_REASON_CHANGED,
                Player.EVENT_MEDIA_ITEM_TRANSITION)) reportPlayback();
            if (events.containsAny(Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_PLAYBACK_STATE_CHANGED)) {
                recent.follow(player);
            }
        }

        @Override
        public void onPlaybackStateChanged(int state) {
            if (state != Player.STATE_ENDED) {
                return;
            }
            remember();
            // Sleeping at track end counts the track as watched, the same row the JS player writes
            stopTrack(lastTrack, lastPositionMs, sleepAtTrackEnd);
            if (sleepAtTrackEnd) {
                onSleepElapsed();
            }
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            if (sessionExpired) return;
            for (Throwable cause = error.getCause(); cause != null; cause = cause.getCause()) {
                if (cause instanceof StreamResolver.StreamLimitException) {
                    giveUp("limit", ((StreamResolver.StreamLimitException) cause).limit);
                    return;
                }
                if (cause instanceof StreamResolver.FileGoneException) {
                    skipMissing();
                    return;
                }
                if (cause instanceof StreamResolver.ExpiredException) {
                    Track track = currentTrack();
                    if (track != null) onSessionExpired(track.mediaFileId, ((StreamResolver.ExpiredException) cause).reason);
                    return;
                }
            }
            if (recoverAttempts >= RECOVER_MAX_ATTEMPTS) {
                // The stream is not coming back on its own, so say so and let the next play try again
                recoverAttempts = 0;
                giveUp("stream", null);
                return;
            }
            recoverAttempts += 1;
            long wait = Math.max(0, RECOVER_MIN_GAP_MS - (System.currentTimeMillis() - lastRecoverMs));
            lastRecoverMs = System.currentTimeMillis() + wait;
            Log.w(TAG, "Stream failed, reopening", error);
            final int generation = recoverGeneration;
            handler.postDelayed(
                () -> {
                    if (sessionExpired || generation != recoverGeneration) return;
                    Track track = currentTrack();
                    if (track != null) {
                        streams.renew(track.mediaFileId);
                    }
                    exoPlayer.prepare();
                },
                wait
            );
        }
    }

    private final class LibraryCallback implements MediaLibrarySession.Callback {

        @Override
        public MediaSession.ConnectionResult onConnect(
            @NonNull MediaSession mediaSession,
            @NonNull MediaSession.ControllerInfo controller
        ) {
            if (!allowlist.allows(caller(MatineeMediaService.this, controller))) {
                Log.w(TAG, "Refused media session connection from " + controller.getPackageName());
                return MediaSession.ConnectionResult.reject();
            }
            SessionCommands commands = MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS
                .buildUpon()
                .add(new SessionCommand(COMMAND_FAVORITE, Bundle.EMPTY))
                .add(new SessionCommand(COMMAND_SET_FAVORITE, Bundle.EMPTY))
                .add(new SessionCommand(COMMAND_VOLUME, Bundle.EMPTY))
                .add(new SessionCommand(COMMAND_SLEEP_TIMER, Bundle.EMPTY))
                .add(new SessionCommand(COMMAND_QUALITY, Bundle.EMPTY))
                .add(new SessionCommand(COMMAND_STOP, Bundle.EMPTY))
                .add(new SessionCommand(EVENT_ERROR, Bundle.EMPTY))
                .add(new SessionCommand(EVENT_SLEEP_ELAPSED, Bundle.EMPTY))
                .add(new SessionCommand(EVENT_FAVORITE, Bundle.EMPTY))
                .build();
            return new MediaSession.ConnectionResult.AcceptedResultBuilder(mediaSession)
                .setAvailableSessionCommands(commands)
                .build();
        }

        @Override
        public void onPostConnect(@NonNull MediaSession mediaSession, @NonNull MediaSession.ControllerInfo controller) {
            updateCustomLayout();
        }

        @NonNull
        @Override
        public ListenableFuture<SessionResult> onCustomCommand(
            @NonNull MediaSession mediaSession,
            @NonNull MediaSession.ControllerInfo controller,
            @NonNull SessionCommand command,
            @NonNull Bundle args
        ) {
            switch (command.customAction) {
                case COMMAND_FAVORITE:
                    toggleFavorite();
                    break;
                case COMMAND_SET_FAVORITE:
                    setFavorite(args.containsKey("favorite") ? args.getBoolean("favorite") : null);
                    break;
                case COMMAND_VOLUME:
                    if (args.containsKey("leveling")) {
                        store.putVolumeLeveling(args.getBoolean("leveling", true));
                    }
                    webVolume = true;
                    ramp.setTarget(
                        args.getBoolean("muted", false)
                            ? 0f
                            : (float) (args.getDouble("volume", 1) * args.getDouble("gain", 1))
                    );
                    break;
                case COMMAND_SLEEP_TIMER:
                    setSleepTimer(args.getString("kind", ""), args.getLong("endsAt", 0));
                    break;
                case COMMAND_QUALITY:
                    store.putQuality(args.getString("quality", ""));
                    break;
                case COMMAND_STOP:
                    stopAndReport();
                    break;
                default:
                    return Futures.immediateFuture(new SessionResult(SessionError.ERROR_NOT_SUPPORTED));
            }
            return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetLibraryRoot(
            @NonNull MediaLibrarySession mediaSession,
            @NonNull MediaSession.ControllerInfo browser,
            @Nullable LibraryParams params
        ) {
            boolean recent = params != null && params.isRecent;
            Bundle extras = new Bundle();
            extras.putBoolean("android.media.browse.CONTENT_STYLE_SUPPORTED", true);
            extras.putInt("android.media.browse.CONTENT_STYLE_BROWSABLE_HINT", 1);
            extras.putInt("android.media.browse.CONTENT_STYLE_PLAYABLE_HINT", 1);
            extras.putBoolean("android.media.browse.SEARCH_SUPPORTED", true);
            LibraryParams result = new LibraryParams.Builder().setExtras(extras).setRecent(recent).build();
            MediaItem root = browseItem(
                recent ? RECENT_ROOT_ID : BrowseTree.ROOT_ID,
                getApplicationInfo().loadLabel(getPackageManager()).toString(),
                null,
                null,
                false,
                true
            );
            return Futures.immediateFuture(LibraryResult.ofItem(root, result));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetChildren(
            @NonNull MediaLibrarySession mediaSession,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String parentId,
            int page,
            int pageSize,
            @Nullable LibraryParams params
        ) {
            if (RECENT_ROOT_ID.equals(parentId)) {
                return Futures.immediateFuture(
                    LibraryResult.ofItemList(ImmutableList.copyOf(BrowseTree.page(recentItems(), page, pageSize)), params)
                );
            }
            return browseAsync(parentId, () -> BrowseTree.page(browseTree.children(parentId), page, pageSize), params);
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetItem(
            @NonNull MediaLibrarySession mediaSession,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String mediaId
        ) {
            MediaItem item = browseTree.item(mediaId);
            if (item == null) {
                item = linkTarget(mediaId);
            }
            if (item == null) {
                return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE));
            }
            return Futures.immediateFuture(LibraryResult.ofItem(item, null));
        }

        // The car asks for a count first and then the rows, so the query runs once and the rows come from the browse cache
        @NonNull
        @Override
        public ListenableFuture<LibraryResult<Void>> onSearch(
            @NonNull MediaLibrarySession mediaSession,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String query,
            @Nullable LibraryParams params
        ) {
            SettableFuture<LibraryResult<Void>> future = SettableFuture.create();
            browseExecutor.execute(() -> {
                int count;
                try {
                    count = browseTree.search(query).size();
                } catch (Exception ex) {
                    Log.w(TAG, "Search failed for " + query, ex);
                    future.set(LibraryResult.ofError(SessionError.ERROR_IO));
                    return;
                }
                mediaSession.notifySearchResultChanged(browser, query, count, params);
                future.set(LibraryResult.ofVoid());
            });
            return future;
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetSearchResult(
            @NonNull MediaLibrarySession mediaSession,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String query,
            int page,
            int pageSize,
            @Nullable LibraryParams params
        ) {
            return browseAsync(query, () -> BrowseTree.page(browseTree.search(query), page, pageSize), params);
        }

        @NonNull
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onSetMediaItems(
            @NonNull MediaSession mediaSession,
            @NonNull MediaSession.ControllerInfo controller,
            @NonNull List<MediaItem> mediaItems,
            int startIndex,
            long startPositionMs
        ) {
            if (MediaItems.carriesTracks(mediaItems)) {
                return Futures.immediateFuture(
                    new MediaSession.MediaItemsWithStartPosition(mediaItems, startIndex, startPositionMs)
                );
            }
            return resolve(mediaItems);
        }

        @NonNull
        @Override
        public ListenableFuture<List<MediaItem>> onAddMediaItems(
            @NonNull MediaSession mediaSession,
            @NonNull MediaSession.ControllerInfo controller,
            @NonNull List<MediaItem> mediaItems
        ) {
            if (MediaItems.carriesTracks(mediaItems)) {
                return Futures.immediateFuture(mediaItems);
            }
            return Futures.transform(resolve(mediaItems), resolved -> resolved.mediaItems, executor);
        }

        // Car taps and spoken requests arrive as a bare media id, and one server call turns that into the queue and start position
        private ListenableFuture<MediaSession.MediaItemsWithStartPosition> resolve(List<MediaItem> mediaItems) {
            MediaItem first = mediaItems.isEmpty() ? null : mediaItems.get(0);
            final String spoken = first != null ? first.requestMetadata.searchQuery : null;
            final String query = spoken != null ? spoken : "";
            final String mediaId = OfflineLibrary.requestedId(first != null ? first.mediaId : "", spoken, reachability::assumeOffline);
            // Playing a browsable-only node would earn a 400 and a stream-error toast for a tap that meant nothing playable
            if (query.isEmpty() && !QueueResolver.resolvable(mediaId)) {
                return Futures.immediateFuture(new MediaSession.MediaItemsWithStartPosition(ImmutableList.of(), 0, 0));
            }
            SettableFuture<MediaSession.MediaItemsWithStartPosition> future = SettableFuture.create();
            store.ensureAssetToken();
            executor.execute(() -> {
                try {
                    QueueResolver.ResolvedQueue resolved = query.isEmpty()
                        ? reachability.ask(() -> queueResolver.byMediaId(mediaId), () -> downloads().resolve(mediaId))
                        : reachability.ask(() -> queueResolver.bySearch(query), () -> downloads().resolveSearch(query));
                    future.set(
                        new MediaSession.MediaItemsWithStartPosition(
                            MediaItems.of(resolved.tracks, store, catalog),
                            resolved.startIndex,
                            resolved.startPositionMs
                        )
                    );
                } catch (Exception ex) {
                    Log.w(TAG, "Unable to resolve " + (query.isEmpty() ? mediaId : query), ex);
                    handler.post(() -> broadcastError("stream", null));
                    future.set(new MediaSession.MediaItemsWithStartPosition(ImmutableList.of(), 0, 0));
                }
            });
            return future;
        }

        // Android 13 and later ask for this when the user presses play on the resumption card, with no app process running
        @NonNull
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onPlaybackResumption(
            @NonNull MediaSession mediaSession,
            @NonNull MediaSession.ControllerInfo controller
        ) {
            SettableFuture<MediaSession.MediaItemsWithStartPosition> future = SettableFuture.create();
            SessionStore.LastPlayed last = store.lastPlayed();
            store.ensureAssetToken();
            executor.execute(() -> {
                try {
                    QueueResolver.ResolvedQueue resolved = reachability.ask(() -> {
                        QueueResolver.ResolvedQueue recent = queueResolver.byMediaId("recent");
                        return recent.tracks.isEmpty() && last != null ? queueResolver.byMediaId(last.mediaId) : recent;
                    }, () -> downloads().resolveRecent(last));
                    if (resolved.tracks.isEmpty()) {
                        future.setException(new IllegalStateException("Nothing to resume"));
                        return;
                    }
                    future.set(
                        new MediaSession.MediaItemsWithStartPosition(
                            MediaItems.of(resolved.tracks, store, catalog),
                            resolved.startIndex,
                            resolved.startPositionMs
                        )
                    );
                } catch (Exception ex) {
                    future.setException(ex);
                }
            });
            return future;
        }
    }
}
