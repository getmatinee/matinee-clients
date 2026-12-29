// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Seeks must expose the requested track and position before the session acknowledges the command

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;

import androidx.media3.common.Player;
import java.lang.reflect.Proxy;
import org.junit.Test;

public class TransportPlayerTest {

    @Test
    public void playingSeeksUpdateTheTrackBeforeReturning() {
        long[] state = {0, 45000};
        TransportPlayer player = player(state);
        player.seekTo(1, 0);
        assertEquals(1, player.getCurrentMediaItemIndex());
        assertEquals(0, player.getCurrentPosition());
        player.seekTo(2, 0);
        assertEquals(2, player.getCurrentMediaItemIndex());
        player.seekTo(0, 0);
        assertEquals(0, player.getCurrentMediaItemIndex());
    }

    @Test
    public void nextAndPreviousWrapWithoutWaitingForAVolumeRamp() {
        long[] state = {2, 0};
        TransportPlayer player = player(state);
        player.seekToNext();
        assertEquals(0, player.getCurrentMediaItemIndex());
        player.seekToPrevious();
        assertEquals(2, player.getCurrentMediaItemIndex());
        state[1] = 45000;
        player.seekToPrevious();
        assertEquals(2, player.getCurrentMediaItemIndex());
        assertEquals(0, player.getCurrentPosition());
    }

    private static TransportPlayer player(long[] state) {
        Player delegate = (Player) Proxy.newProxyInstance(
            Player.class.getClassLoader(),
            new Class<?>[]{Player.class},
            (proxy, method, args) -> {
                switch (method.getName()) {
                    case "getMediaItemCount": return 3;
                    case "getCurrentMediaItemIndex": return (int) state[0];
                    case "getCurrentPosition": return state[1];
                    case "getMaxSeekToPreviousPosition": return 3000L;
                    case "getNextMediaItemIndex": return (int) state[0] + 1;
                    case "getPreviousMediaItemIndex": return (int) state[0] - 1;
                    case "hasNextMediaItem": return state[0] < 2;
                    case "hasPreviousMediaItem": return state[0] > 0;
                    case "isPlaying": return true;
                    case "seekTo":
                        state[0] = (int) args[0];
                        state[1] = (long) args[1];
                        return null;
                    default: throw new AssertionError(method.getName());
                }
            }
        );
        return new TransportPlayer(delegate);
    }
}
