// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Session player with persistent head-unit controls and synchronous seeks that keep the session and controller on the same track

package ch.matinee.mobile.media;

import androidx.annotation.OptIn;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;

@OptIn(markerClass = UnstableApi.class)
final class TransportPlayer extends ForwardingPlayer {

    // Car UIs drop a button the moment it leaves the command set, even on the last queue entry or an unprepared player
    private static final int[] ALWAYS_AVAILABLE = {
        COMMAND_PLAY_PAUSE,
        COMMAND_PREPARE,
        COMMAND_STOP,
        COMMAND_SEEK_TO_NEXT,
        COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
        COMMAND_SEEK_TO_PREVIOUS,
        COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
        COMMAND_SEEK_BACK,
        COMMAND_SEEK_FORWARD,
        COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
        COMMAND_SEEK_TO_MEDIA_ITEM,
        COMMAND_SET_REPEAT_MODE,
        COMMAND_SET_SHUFFLE_MODE,
        COMMAND_SET_SPEED_AND_PITCH,
        COMMAND_GET_TIMELINE,
        COMMAND_GET_CURRENT_MEDIA_ITEM,
        COMMAND_GET_METADATA,
        COMMAND_SET_MEDIA_ITEM,
        COMMAND_CHANGE_MEDIA_ITEMS
    };

    TransportPlayer(Player player) {
        super(player);
    }

    @Override
    public Commands getAvailableCommands() {
        return super.getAvailableCommands().buildUpon().addAll(ALWAYS_AVAILABLE).build();
    }

    @Override
    public boolean isCommandAvailable(int command) {
        for (int available : ALWAYS_AVAILABLE) {
            if (available == command) return true;
        }
        return super.isCommandAvailable(command);
    }

    // Skipping past either end wraps like the app's queue buttons, so the head unit never lands on a dead button
    @Override
    public void seekToNext() {
        switchTo(hasNextMediaItem() ? getNextMediaItemIndex() : 0, 0);
    }

    @Override
    public void seekToNextMediaItem() {
        seekToNext();
    }

    // Past the first few seconds the button restarts the track, like the app's own previous button
    @Override
    public void seekToPrevious() {
        if (getCurrentPosition() > getMaxSeekToPreviousPosition()) {
            switchTo(getCurrentMediaItemIndex(), 0);
            return;
        }
        seekToPreviousMediaItem();
    }

    @Override
    public void seekToPreviousMediaItem() {
        switchTo(hasPreviousMediaItem() ? getPreviousMediaItemIndex() : getMediaItemCount() - 1, 0);
    }

    @Override
    public void seekTo(int mediaItemIndex, long positionMs) {
        switchTo(mediaItemIndex, positionMs);
    }

    private void switchTo(int mediaItemIndex, long positionMs) {
        if (getMediaItemCount() == 0 || mediaItemIndex < 0 || mediaItemIndex >= getMediaItemCount()) {
            return;
        }
        // MediaController acknowledges a seek on return, so the new position must already be observable
        super.seekTo(mediaItemIndex, positionMs);
    }
}
