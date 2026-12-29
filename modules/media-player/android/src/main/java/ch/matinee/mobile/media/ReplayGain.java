// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Mirrors lib/audio/queuePolicy.ts for playback the JS layer never sees, levelling a whole album per album so its quiet tracks stay quiet

package ch.matinee.mobile.media;

import java.util.List;

final class ReplayGain {

    private ReplayGain() {}

    // Attenuation only, since amplifying past the player's ceiling would clip the track
    static double factor(List<Track> queue, Track current) {
        Double db = gainDb(queue, current);
        return db == null ? 1 : Math.min(1, Math.pow(10, db / 20));
    }

    static Double gainDb(List<Track> queue, Track current) {
        if (current == null) {
            return null;
        }
        boolean singleAlbum = !queue.isEmpty();
        for (Track track : queue) {
            if (!track.albumId.equals(queue.get(0).albumId)) {
                singleAlbum = false;
                break;
            }
        }
        if (singleAlbum) {
            return current.replaygainAlbumGain != null ? current.replaygainAlbumGain : current.replaygainTrackGain;
        }
        return current.replaygainTrackGain != null ? current.replaygainTrackGain : current.replaygainAlbumGain;
    }
}
