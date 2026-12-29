// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tells the car its recent list changed when another album or audiobook starts, once the server lists it, and when playback stops, at most once per gap

package ch.matinee.mobile.media;

import androidx.media3.common.Player;
import java.util.Objects;

final class RecentRefresh {

    // Also the wait before each reload, which lets a stop report still in flight reach the server
    static final long GAP_MS = 5_000L;

    // The server's musicPlayMinimum. A music report below it moves neither last_played_at nor the recent list
    static final double MUSIC_LISTED_SECONDS = 30;

    // The server's default watched threshold, which lists a track shorter than the minimum once it played through
    static final double WATCHED_SHARE = 0.9;

    interface Scheduler {
        void post(Runnable task, long delayMs);
    }

    private final Scheduler scheduler;
    private final Runnable reload;
    private String album;
    private String unlisted;
    private boolean pending;

    RecentRefresh(Scheduler scheduler, Runnable reload) {
        this.scheduler = scheduler;
        this.reload = reload;
    }

    // An ended queue keeps its last item as the current one, so only the state says that playback stopped
    void follow(Player player) {
        playing(player.getPlaybackState() == Player.STATE_ENDED ? null : MediaItems.trackOf(player.getCurrentMediaItem()));
    }

    // Null when nothing plays. Another track of the same album or book changes nothing the list shows
    void playing(Track track) {
        String next = key(track);
        if (Objects.equals(next, album)) {
            return;
        }
        album = next;
        unlisted = next;
        schedule();
    }

    // Every progress report the server took. The first one that lists the playing album or book reloads once more
    void recorded(Track track, double positionSeconds, boolean watched) {
        if (unlisted == null || !unlisted.equals(key(track)) || !listed(track, positionSeconds, watched)) {
            return;
        }
        unlisted = null;
        schedule();
    }

    // Mirrors the server, which moves last_played_at for a book at any position and for music from the minimum or a finished track
    static boolean listed(Track track, double positionSeconds, boolean watched) {
        if (watched) {
            return true;
        }
        if (track.isAudiobook()) {
            return positionSeconds > 0;
        }
        return positionSeconds >= MUSIC_LISTED_SECONDS
            || (track.durationMs > 0 && positionSeconds * 1000 >= track.durationMs * WATCHED_SHARE);
    }

    private void schedule() {
        if (pending) {
            return;
        }
        pending = true;
        scheduler.post(() -> {
            pending = false;
            reload.run();
        }, GAP_MS);
    }

    private static String key(Track track) {
        return track == null ? null : track.mediaType + "/" + track.albumId;
    }
}
