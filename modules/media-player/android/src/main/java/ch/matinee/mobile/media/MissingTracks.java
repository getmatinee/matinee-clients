// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Queued tracks the server has no file for any more, so one of them never stops the rest of the queue

package ch.matinee.mobile.media;

import androidx.media3.common.C;
import androidx.media3.common.Player;
import androidx.media3.common.Timeline;
import java.util.HashSet;
import java.util.Set;

final class MissingTracks {

    private final Set<String> fileIds = new HashSet<>();

    void add(String mediaFileId) {
        fileIds.add(mediaFileId);
    }

    void clear() {
        fileIds.clear();
    }

    // INDEX_UNSET when no track is left. Repeat one moves on too, since the track it repeats is the missing one
    int next(Player player) {
        Timeline queue = player.getCurrentTimeline();
        int repeat = player.getRepeatMode() == Player.REPEAT_MODE_ALL ? Player.REPEAT_MODE_ALL : Player.REPEAT_MODE_OFF;
        boolean shuffled = player.getShuffleModeEnabled();
        int index = player.getCurrentMediaItemIndex();
        for (int step = 0; step < queue.getWindowCount(); step++) {
            index = queue.getNextWindowIndex(index, repeat, shuffled);
            if (index == C.INDEX_UNSET || !fileIds.contains(player.getMediaItemAt(index).mediaId)) return index;
        }
        return C.INDEX_UNSET;
    }
}
