// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Fades incoming audio toward the current volume and ReplayGain target

package ch.matinee.mobile.media;

import android.os.Handler;
import android.os.Looper;
import androidx.media3.common.Player;

final class VolumeRamp {

    private static final long STEP_MS = 15;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Player player;

    private float target = 1f;
    private Runnable step;

    VolumeRamp(Player player) {
        this.player = player;
    }

    // Volume times ReplayGain, or zero while muted. A ramp in flight ends on this value
    void setTarget(float value) {
        target = Math.max(0f, Math.min(1f, value));
        if (step == null) {
            player.setVolume(target);
        }
    }

    float target() {
        return target;
    }

    void fadeIn(long durationMs) {
        cancel();
        player.setVolume(0f);
        final long start = System.currentTimeMillis();
        step = new Runnable() {
            @Override
            public void run() {
                if (step != this) {
                    return;
                }
                float progress = durationMs <= 0 ? 1f : Math.min(1f, (System.currentTimeMillis() - start) / (float) durationMs);
                player.setVolume(Math.max(0f, Math.min(1f, target * progress)));
                if (progress < 1f) {
                    handler.postDelayed(this, STEP_MS);
                    return;
                }
                step = null;
            }
        };
        handler.post(step);
    }

    void cancel() {
        if (step != null) {
            handler.removeCallbacks(step);
            step = null;
        }
    }
}
