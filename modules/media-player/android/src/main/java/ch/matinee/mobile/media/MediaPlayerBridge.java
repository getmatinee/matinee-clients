// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Controller side of the native session behind the media-player module, which is also how the app adopts a queue the car started

package ch.matinee.mobile.media;

import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionError;
import androidx.media3.session.SessionResult;
import androidx.media3.session.SessionToken;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import expo.modules.core.arguments.ReadableArguments;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import org.json.JSONObject;

@OptIn(markerClass = UnstableApi.class)
public final class MediaPlayerBridge {

    public interface Emitter {
        void emit(String event, Map<String, Object> body);
    }

    private static final String TAG = "MatineeMedia";
    private static final long TICK_MS = 500;

    private final Context context;
    private final Emitter emitter;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Runnable> pending = new ArrayList<>();

    private final SessionStore store;
    private final OfflineCatalog catalog;
    private final PositionMemory positions;
    private MediaController controller;
    private ListenableFuture<MediaController> connecting;
    private boolean released = false;
    private double volume = 1;
    private double gain = 1;
    private boolean muted = false;
    private String appShuffleMode = "off";
    private boolean expired = false;
    private String lastEmitted;

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (controller != null && controller.isPlaying()) {
                emitState(null);
            }
            main.postDelayed(this, TICK_MS);
        }
    };

    public MediaPlayerBridge(Context context, Emitter emitter) {
        this.context = context.getApplicationContext();
        this.emitter = emitter;
        this.store = new SessionStore(this.context);
        this.catalog = new OfflineCatalog(this.context);
        this.positions = new PositionMemory(this.context);
    }

    // Binds the service on the first call from JS, so an app that never plays audio never starts it
    private void connect() {
        if (released || connecting != null) {
            return;
        }
        SessionToken token = new SessionToken(context, new ComponentName(context, MatineeMediaService.class));
        ListenableFuture<MediaController> future = new MediaController.Builder(context, token)
            .setListener(new ControllerEvents())
            .buildAsync();
        connecting = future;
        future.addListener(() -> onConnected(future), ContextCompat.getMainExecutor(context));
    }

    private void onConnected(ListenableFuture<MediaController> future) {
        MediaController connected;
        try {
            connected = future.get();
        } catch (Exception ex) {
            Log.w(TAG, "Media session unavailable", ex);
            return;
        }
        if (released) {
            connected.release();
            return;
        }
        controller = connected;
        controller.addListener(new PlayerEvents());
        for (Runnable queued : pending) {
            queued.run();
        }
        pending.clear();
        emitQueue();
        emitState(null);
        main.postDelayed(ticker, TICK_MS);
    }

    public void release() {
        main.post(() -> {
            released = true;
            main.removeCallbacks(ticker);
            pending.clear();
            if (controller != null) {
                controller.release();
                controller = null;
            } else if (connecting != null) {
                MediaController.releaseFuture(connecting);
            }
            connecting = null;
        });
    }

    // The playing entry keeps going while its surroundings change, and a restore lands paused on the saved position
    static final class QueueLoad {

        enum Mode {
            CLEAR,
            REORDER,
            REPLACE,
        }

        final Mode mode;
        final int startIndex;
        final long startPositionMs;
        final boolean paused;

        private QueueLoad(Mode mode, int startIndex, long startPositionMs, boolean paused) {
            this.mode = mode;
            this.startIndex = startIndex;
            this.startPositionMs = startPositionMs;
            this.paused = paused;
        }

        static QueueLoad of(String currentMediaId, List<Track> tracks, int startIndex, double startTimeSeconds, boolean paused) {
            int index = Math.max(0, Math.min(startIndex, Math.max(tracks.size() - 1, 0)));
            long positionMs = Math.round(Math.max(0, startTimeSeconds) * 1000);
            if (tracks.isEmpty()) {
                return new QueueLoad(Mode.CLEAR, 0, 0, paused);
            }
            if (!paused && currentMediaId != null && currentMediaId.equals(tracks.get(index).mediaFileId)) {
                return new QueueLoad(Mode.REORDER, index, positionMs, false);
            }
            return new QueueLoad(Mode.REPLACE, index, positionMs, paused);
        }
    }

    static List<Track> tracksOf(List<? extends Map<String, ?>> raw) {
        List<Track> tracks = new ArrayList<>();
        if (raw == null) {
            return tracks;
        }
        for (Map<String, ?> entry : raw) {
            if (entry == null) {
                continue;
            }
            Track track = Track.fromWeb(new JSONObject(entry));
            if (track != null) {
                tracks.add(track);
            }
        }
        return tracks;
    }

    public void setQueue(List<? extends Map<String, ?>> raw, int startIndex, double startTimeSeconds, boolean paused) {
        final List<Track> tracks = tracksOf(raw);
        // Built on the caller's thread, since the poster lookup reads the offline catalog and asks the system for read grants
        final List<MediaItem> items = MediaItems.of(tracks, store, catalog);
        onController(player -> {
            expired = false;
            MediaItem current = player.getCurrentMediaItem();
            QueueLoad load = QueueLoad.of(current != null ? current.mediaId : null, tracks, startIndex, startTimeSeconds, paused);
            if (load.mode == QueueLoad.Mode.CLEAR) {
                player.clearMediaItems();
                return;
            }
            if (load.mode == QueueLoad.Mode.REORDER) {
                if (!sameOrder(player, tracks, load.startIndex)) {
                    reorderAround(player, items, load.startIndex);
                }
                return;
            }
            // Cleared before the items land, or a play intent left over from the last queue would start this one
            if (load.paused) {
                player.pause();
            }
            player.setMediaItems(items, load.startIndex, load.startPositionMs);
            player.prepare();
        });
    }

    // Every timeline change republishes the car's queue and scrolls it to the top, so an unchanged order is left alone
    static boolean sameOrder(Player player, List<Track> tracks, int startIndex) {
        if (player.getMediaItemCount() != tracks.size() || player.getCurrentMediaItemIndex() != startIndex) {
            return false;
        }
        for (int i = 0; i < tracks.size(); i++) {
            if (!tracks.get(i).mediaFileId.equals(player.getMediaItemAt(i).mediaId)) {
                return false;
            }
        }
        return true;
    }

    // Changing the shuffle order must not interrupt what is playing, so only the running entry's surroundings are replaced
    private void reorderAround(MediaController player, List<MediaItem> items, int startIndex) {
        int at = player.getCurrentMediaItemIndex();
        if (player.getMediaItemCount() > at + 1) {
            player.removeMediaItems(at + 1, player.getMediaItemCount());
        }
        if (at > 0) {
            player.removeMediaItems(0, at);
        }
        List<MediaItem> before = items.subList(0, startIndex);
        List<MediaItem> after = items.subList(startIndex + 1, items.size());
        if (!before.isEmpty()) {
            player.addMediaItems(0, before);
        }
        if (!after.isEmpty()) {
            player.addMediaItems(before.size() + 1, after);
        }
    }

    public void play() {
        onController(player -> {
            // The retired session's source is dead, so preparing again mints a fresh one at the kept position
            if (expired) {
                expired = false;
                player.stop();
                player.prepare();
            } else if (player.getPlaybackState() == Player.STATE_IDLE) {
                player.prepare();
            }
            player.play();
        });
    }

    public void pause() {
        onController(Player::pause);
    }

    // Calls done only once the stopped report is dispatched, since it must reach the server while the session lives
    public void stop(Runnable done) {
        onController(player -> {
            ListenableFuture<SessionResult> result = player.sendCustomCommand(
                new SessionCommand(MatineeMediaService.COMMAND_STOP, Bundle.EMPTY),
                Bundle.EMPTY
            );
            result.addListener(done, ContextCompat.getMainExecutor(context));
        });
    }

    public void seek(double positionSeconds) {
        final long positionMs = Math.round(positionSeconds * 1000);
        onController(player -> player.seekTo(positionMs));
    }

    public void skipTo(int index, boolean restart) {
        onController(player -> {
            if (index < 0 || index >= player.getMediaItemCount()) {
                return;
            }
            if (index == player.getCurrentMediaItemIndex() && !restart) {
                player.play();
                return;
            }
            player.seekTo(index, 0);
            player.play();
        });
    }

    public void setRepeatMode(String mode) {
        onController(player -> player.setRepeatMode(repeatModeOf(mode)));
    }

    static int repeatModeOf(String mode) {
        return "one".equals(mode) ? Player.REPEAT_MODE_ONE : "all".equals(mode) ? Player.REPEAT_MODE_ALL : Player.REPEAT_MODE_OFF;
    }

    // Display state only, since the JS layer shuffles before setQueue and a player-level shuffle would reorder it again
    public void setShuffleMode(String mode) {
        onController(player -> {
            appShuffleMode = mode == null ? "off" : mode;
            player.setShuffleModeEnabled(false);
            emitState(null);
        });
    }

    public void setPlaybackRate(float rate) {
        onController(player -> player.setPlaybackSpeed(rate <= 0 ? 1f : rate));
    }

    public void setVolume(double volume, boolean muted) {
        main.post(() -> {
            this.volume = volume;
            this.muted = muted;
            pushVolume();
        });
    }

    public void setGain(double factor) {
        main.post(() -> {
            this.gain = factor;
            pushVolume();
        });
    }

    // Null clears the flag, so the service falls back to what the server knows
    public void setFavorite(Boolean favorite) {
        Bundle args = new Bundle();
        if (favorite != null) {
            args.putBoolean("favorite", favorite);
        }
        sendCommand(MatineeMediaService.COMMAND_SET_FAVORITE, args);
    }

    public void setSleepTimer(String kind, long endsAt) {
        Bundle args = new Bundle();
        args.putString("kind", kind == null ? "" : kind);
        args.putLong("endsAt", endsAt);
        sendCommand(MatineeMediaService.COMMAND_SLEEP_TIMER, args);
    }

    public void setQuality(String quality) {
        Bundle args = new Bundle();
        args.putString("quality", quality == null || quality.isEmpty() ? "original" : quality);
        sendCommand(MatineeMediaService.COMMAND_QUALITY, args);
    }

    // How the app adopts a queue the car started before the JS layer existed
    public void getState(Consumer<Map<String, Object>> result) {
        main.post(() -> {
            connect();
            Map<String, Object> snapshot = new LinkedHashMap<>();
            snapshot.put("state", state());
            snapshot.put("queue", queue());
            result.accept(snapshot);
        });
    }

    private void pushVolume() {
        Bundle args = new Bundle();
        args.putDouble("volume", volume);
        args.putDouble("gain", gain);
        args.putBoolean("muted", muted);
        sendCommand(MatineeMediaService.COMMAND_VOLUME, args);
    }

    private void sendCommand(String action, Bundle args) {
        onController(player -> player.sendCustomCommand(new SessionCommand(action, Bundle.EMPTY), args));
    }

    private void onController(Consumer<MediaController> action) {
        main.post(() -> {
            if (released) {
                return;
            }
            if (controller == null) {
                pending.add(() -> action.accept(controller));
                connect();
                return;
            }
            action.accept(controller);
        });
    }

    // isPlaying carries playWhenReady, which survives a buffering dip where media3's own isPlaying flips false and flashes the button
    static Map<String, Object> statePayload(
        boolean playWhenReady,
        int playbackState,
        int index,
        double positionSeconds,
        double durationSeconds,
        int repeatMode,
        boolean playerShuffle,
        String appShuffleMode
    ) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("isPlaying", playWhenReady);
        state.put("index", Math.max(index, 0));
        state.put("positionSeconds", Math.max(positionSeconds, 0));
        state.put("durationSeconds", Math.max(durationSeconds, 0));
        state.put("loading", playbackState == Player.STATE_BUFFERING);
        state.put("repeatMode", repeatModeName(repeatMode));
        state.put("shuffleMode", shuffleModeName(playerShuffle, appShuffleMode));
        return state;
    }

    static String repeatModeName(int repeatMode) {
        return repeatMode == Player.REPEAT_MODE_ONE ? "one" : repeatMode == Player.REPEAT_MODE_ALL ? "all" : "off";
    }

    // Shuffle the head unit switched on reports as all, so the provider learns of it and takes over the ordering
    static String shuffleModeName(boolean playerShuffle, String appShuffleMode) {
        return playerShuffle ? "all" : appShuffleMode;
    }

    private Map<String, Object> state() {
        if (controller == null) {
            return statePayload(false, Player.STATE_IDLE, 0, 0, 0, Player.REPEAT_MODE_OFF, false, appShuffleMode);
        }
        long duration = controller.getDuration();
        return statePayload(
            controller.getPlayWhenReady(),
            controller.getPlaybackState(),
            controller.getCurrentMediaItemIndex(),
            controller.getCurrentPosition() / 1000.0,
            duration > 0 ? duration / 1000.0 : 0,
            controller.getRepeatMode(),
            controller.getShuffleModeEnabled(),
            appShuffleMode
        );
    }

    private Map<String, Object> queue() {
        List<Object> tracks = new ArrayList<>();
        if (controller != null) {
            for (int i = 0; i < controller.getMediaItemCount(); i++) {
                Track track = MediaItems.trackOf(controller.getMediaItemAt(i));
                if (track != null) {
                    tracks.add(JsonValues.toMap(track.json));
                }
            }
        }
        Map<String, Object> queue = new LinkedHashMap<>();
        queue.put("tracks", tracks);
        queue.put("index", controller != null ? Math.max(controller.getCurrentMediaItemIndex(), 0) : 0);
        return queue;
    }

    // Identical payloads are never re-sent, since a buffering dip fires events in bursts and each bridge crossing is a React commit
    private void emitState(Bundle error) {
        Map<String, Object> state = state();
        String fingerprint = state.toString();
        if (error == null && fingerprint.equals(lastEmitted)) {
            return;
        }
        lastEmitted = fingerprint;
        if (error != null) {
            state.put("error", errorPayload(error.getString("kind", "stream"), error.getString("limit"), error.getString("reason")));
        }
        emitter.emit("state", state);
    }

    static Map<String, Object> errorPayload(String kind, String limit, String reason) {
        Map<String, Object> failure = new LinkedHashMap<>();
        failure.put("kind", kind);
        if (limit != null) failure.put("limit", limit);
        if (reason != null) failure.put("reason", reason);
        return failure;
    }

    private void emitQueue() {
        emitter.emit("queue", queue());
    }

    private final class PlayerEvents implements Player.Listener {

        @Override
        public void onEvents(@NonNull Player player, @NonNull Player.Events events) {
            if (events.containsAny(Player.EVENT_TIMELINE_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION)) {
                emitQueue();
            }
            if (
                events.containsAny(
                    Player.EVENT_PLAY_WHEN_READY_CHANGED,
                    Player.EVENT_PLAYBACK_STATE_CHANGED,
                    Player.EVENT_MEDIA_ITEM_TRANSITION,
                    Player.EVENT_POSITION_DISCONTINUITY,
                    Player.EVENT_TIMELINE_CHANGED,
                    Player.EVENT_REPEAT_MODE_CHANGED,
                    Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED
                )
            ) {
                emitState(null);
            }
        }
    }

    private final class ControllerEvents implements MediaController.Listener {

        @NonNull
        @Override
        public ListenableFuture<SessionResult> onCustomCommand(
            @NonNull MediaController player,
            @NonNull SessionCommand command,
            @NonNull Bundle args
        ) {
            switch (command.customAction) {
                case MatineeMediaService.EVENT_ERROR:
                    if ("expired".equals(args.getString("kind", ""))) {
                        expired = true;
                    }
                    emitState(args);
                    break;
                case MatineeMediaService.EVENT_SLEEP_ELAPSED:
                    emitter.emit("sleepElapsed", Collections.emptyMap());
                    break;
                case MatineeMediaService.EVENT_FAVORITE:
                    Map<String, Object> payload = new LinkedHashMap<>();
                    payload.put("mediaFileId", args.getString("mediaFileId", ""));
                    payload.put("favorite", args.getBoolean("favorite", false));
                    emitter.emit("favorite", payload);
                    break;
                default:
                    return Futures.immediateFuture(new SessionResult(SessionError.ERROR_NOT_SUPPORTED));
            }
            return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
        }
    }

    // Reads what the Capacitor app stored. Without a device token only the installation id carries over
    public Map<String, Object> legacySession() {
        return legacySession(store);
    }

    static Map<String, Object> legacySession(SessionStore store) {
        SessionStore.Credentials credentials = store.credentials();
        boolean usable = credentials != null && SessionStore.isDeviceToken(credentials.token);
        if (!usable && store.deviceId().isEmpty()) {
            return null;
        }
        Map<String, Object> session = new LinkedHashMap<>();
        session.put("baseUrl", usable ? credentials.baseUrl : "");
        session.put("userId", usable ? credentials.userId : "");
        session.put("token", usable ? credentials.token : "");
        session.put("deviceId", store.deviceId());
        return session;
    }

    // Null when nobody is signed in or the signed-in account never played that book on this device
    public Map<String, Object> rememberedPosition(String albumId) {
        return rememberedPosition(store, positions, albumId);
    }

    static Map<String, Object> rememberedPosition(SessionStore store, PositionMemory positions, String albumId) {
        SessionStore.Credentials credentials = store.credentials();
        PositionMemory.Position position = credentials == null ? null : positions.read(credentials.scope(), albumId);
        if (position == null) {
            return null;
        }
        Map<String, Object> remembered = new LinkedHashMap<>();
        remembered.put("mediaFileId", position.mediaFileId);
        remembered.put("positionSeconds", position.positionSeconds);
        remembered.put("watched", position.watched);
        remembered.put("at", (double) position.at);
        return remembered;
    }

    public String readSecureToken() {
        String token = store.token();
        return token.isEmpty() ? null : token;
    }

    public void setSessionContext(ReadableArguments context) {
        putSessionContext(store, context);
    }

    // An empty token signs the media layer out, the same as clearSessionContext
    static void putSessionContext(SessionStore store, ReadableArguments context) {
        String token = context.getString("token", "");
        if (token == null || token.isEmpty()) {
            store.clearToken(null);
            return;
        }
        store.putContext(
            context.getString("baseUrl", ""),
            context.getString("userId", ""),
            token,
            context.getString("deviceId", ""),
            context.getString("quality", ""),
            kidsJson(context)
        );
        store.putVolumeLeveling(context.getBoolean("volumeLeveling", true));
    }

    // Null only when the context never carried the key. A kids value sent as null is the text null, which means no policy
    private static String kidsJson(ReadableArguments context) {
        if (!context.containsKey("kids")) {
            return null;
        }
        Object kids = JSONObject.wrap(context.get("kids"));
        return kids == null ? "{\"pending\":true}" : kids.toString();
    }

    public void clearSessionContext() {
        store.clearToken(null);
    }
}
