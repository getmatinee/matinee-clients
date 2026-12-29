// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Owns only the pinning requested by this player, including a system confirmation accepted after the player unlocked

package ch.matinee.mobile.system;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.os.Handler;
import android.os.SystemClock;
import android.util.Log;
import java.util.function.Consumer;

final class ScreenPinningController {
    private static final long POLL_MS = 200;
    private static final long CONFIRMATION_SETTLE_MS = 1000;

    static final class State {
        final int mode;
        final boolean requested;
        final boolean owned;

        State(int mode, boolean requested, boolean owned) {
            this.mode = mode;
            this.requested = requested;
            this.owned = owned;
        }

        // True while the screen is pinned by anyone or the system confirmation is still open
        boolean active() {
            return mode != ActivityManager.LOCK_TASK_MODE_NONE || requested;
        }
    }

    private final Activity activity;
    private final ActivityManager tasks;
    private final KeyguardManager keyguard;
    private final Handler handler;
    private final Consumer<State> observer;
    private boolean resumed;
    private boolean desired;
    private boolean pending;
    private boolean owned;
    private boolean confirmationLostFocus;
    private long confirmationReturnedAt;
    private State lastState;
    private final Runnable poll = this::refresh;

    ScreenPinningController(Activity activity, Handler handler, Consumer<State> observer) {
        this.activity = activity;
        this.tasks = activity.getSystemService(ActivityManager.class);
        this.keyguard = activity.getSystemService(KeyguardManager.class);
        this.handler = handler;
        this.observer = observer;
    }

    State request() {
        refresh();
        if (mode() != ActivityManager.LOCK_TASK_MODE_NONE) return snapshot();
        if (!resumed || !activity.hasWindowFocus() || activity.isFinishing() || activity.isDestroyed()
            || keyguard.isKeyguardLocked()) throw new IllegalStateException("The player is not in the foreground");
        desired = true;
        if (!pending) {
            pending = true;
            confirmationLostFocus = false;
            confirmationReturnedAt = 0;
            try {
                activity.startLockTask();
            } catch (RuntimeException error) {
                pending = false;
                desired = false;
                refresh();
                throw error;
            }
        }
        refresh();
        return snapshot();
    }

    State release() {
        desired = false;
        refresh();
        return snapshot();
    }

    State status() {
        refresh();
        return snapshot();
    }

    void resume() {
        resumed = true;
        refresh();
    }

    void pause() {
        resumed = false;
        handler.removeCallbacks(poll);
    }

    void windowFocusChanged(boolean focused) {
        if (pending) {
            if (!focused) {
                confirmationLostFocus = true;
                confirmationReturnedAt = 0;
            } else if (confirmationLostFocus) {
                confirmationReturnedAt = SystemClock.uptimeMillis();
            }
        }
        refresh();
    }

    void destroy() {
        desired = false;
        refresh();
        resumed = false;
        handler.removeCallbacks(poll);
    }

    private int mode() {
        return tasks.getLockTaskModeState();
    }

    private State snapshot() {
        return new State(mode(), pending, owned);
    }

    private void refresh() {
        handler.removeCallbacks(poll);
        int current = mode();
        if (pending && current != ActivityManager.LOCK_TASK_MODE_NONE) {
            pending = false;
            owned = true;
        }
        if (owned && current == ActivityManager.LOCK_TASK_MODE_NONE) {
            owned = false;
            desired = false;
        }
        if (owned && !desired) {
            try {
                activity.stopLockTask();
                owned = false;
            } catch (RuntimeException error) {
                Log.w("ScreenPinning", "Could not release player pinning", error);
            }
        }
        // The system has no pinning result callback, and its mode can settle just after the confirmation gives focus back
        if (pending && confirmationReturnedAt > 0 && resumed && activity.hasWindowFocus()
            && SystemClock.uptimeMillis() - confirmationReturnedAt >= CONFIRMATION_SETTLE_MS) {
            pending = false;
            desired = false;
        }
        State state = snapshot();
        if (lastState == null || state.mode != lastState.mode || state.requested != lastState.requested || state.owned != lastState.owned) {
            lastState = state;
            observer.accept(state);
        }
        if (resumed && (pending || (owned && desired))) handler.postDelayed(poll, POLL_MS);
    }
}
