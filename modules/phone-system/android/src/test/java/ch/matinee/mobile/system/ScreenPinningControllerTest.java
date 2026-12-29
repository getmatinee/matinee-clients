// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Delayed Android confirmations must not pin an unlocked player or release a session owned by the device user

package ch.matinee.mobile.system;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.os.Handler;
import android.os.Looper;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.LooperMode;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = {24, 35}, manifest = Config.NONE)
@LooperMode(LooperMode.Mode.PAUSED)
public class ScreenPinningControllerTest {
    public static class PinActivity extends Activity {
        int starts;
        int stops;
        boolean focused = true;
        boolean rejectStart;
        boolean rejectStop;

        @Override
        public boolean hasWindowFocus() { return focused; }

        @Override
        public void startLockTask() {
            starts++;
            if (rejectStart) throw new IllegalStateException("Unavailable");
        }

        @Override
        public void stopLockTask() {
            stops++;
            if (rejectStop) throw new SecurityException("Not permitted");
            shadowOf(getSystemService(ActivityManager.class)).setLockTaskModeState(ActivityManager.LOCK_TASK_MODE_NONE);
        }
    }

    private PinActivity activity;
    private ScreenPinningController pinning;
    private final List<ScreenPinningController.State> updates = new ArrayList<>();

    @Before
    public void createPlayer() {
        activity = Robolectric.buildActivity(PinActivity.class).setup().get();
        pinning = new ScreenPinningController(activity, new Handler(Looper.getMainLooper()), updates::add);
        pinning.resume();
    }

    @After
    public void closePlayer() {
        activity.rejectStop = false;
        pinning.destroy();
    }

    private void focus(boolean focused) {
        activity.focused = focused;
        pinning.windowFocusChanged(focused);
    }

    private void mode(int mode) {
        shadowOf(activity.getSystemService(ActivityManager.class)).setLockTaskModeState(mode);
    }

    @Test
    public void requestingDoesNotClaimTheSystemConfirmationWasAccepted() {
        ScreenPinningController.State requested = pinning.request();
        assertEquals(1, activity.starts);
        assertEquals(ActivityManager.LOCK_TASK_MODE_NONE, requested.mode);
        assertTrue(requested.requested);
        assertFalse(requested.owned);
        focus(false);
        mode(ActivityManager.LOCK_TASK_MODE_PINNED);
        focus(true);
        assertTrue(pinning.status().owned);
        assertFalse(pinning.status().requested);
        assertEquals(ActivityManager.LOCK_TASK_MODE_NONE, pinning.release().mode);
        assertEquals(1, activity.stops);
    }

    @Test
    public void anOpenConfirmationAndAnyPinningCountAsActive() {
        assertFalse(pinning.status().active());
        assertTrue(pinning.request().active());
        mode(ActivityManager.LOCK_TASK_MODE_PINNED);
        assertTrue(pinning.status().active());
        mode(ActivityManager.LOCK_TASK_MODE_NONE);
        assertFalse(pinning.status().active());
    }

    @Test
    public void decliningTheSystemPromptDoesNotRetryOrReleaseAnything() {
        pinning.request();
        focus(false);
        focus(true);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2));
        assertFalse(pinning.status().requested);
        assertFalse(pinning.status().owned);
        assertEquals(1, activity.starts);
        assertEquals(0, activity.stops);
    }

    @Test
    public void acceptingAfterUnlockImmediatelyReleasesTheLatePin() {
        pinning.request();
        focus(false);
        assertTrue(pinning.release().requested);
        focus(true);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(400));
        mode(ActivityManager.LOCK_TASK_MODE_PINNED);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(200));
        assertEquals(1, activity.stops);
        assertEquals(ActivityManager.LOCK_TASK_MODE_NONE, pinning.status().mode);
        assertFalse(pinning.status().owned);
    }

    @Test
    public void anAlreadyPinnedOrManagedTaskIsNeverClaimedOrReleased() {
        for (int existing : new int[]{ActivityManager.LOCK_TASK_MODE_PINNED, ActivityManager.LOCK_TASK_MODE_LOCKED}) {
            mode(existing);
            assertFalse(pinning.request().owned);
            assertEquals(existing, pinning.release().mode);
            pinning.destroy();
            pinning.resume();
        }
        assertEquals(0, activity.starts);
        assertEquals(0, activity.stops);
    }

    @Test
    public void systemUnpinningIsRespectedWithoutAnotherPrompt() {
        pinning.request();
        mode(ActivityManager.LOCK_TASK_MODE_PINNED);
        pinning.status();
        mode(ActivityManager.LOCK_TASK_MODE_NONE);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2));
        assertFalse(pinning.status().owned);
        assertEquals(1, activity.starts);
        assertEquals(0, activity.stops);
    }

    @Test
    public void unlockThenRelockUsesThePendingPromptOnlyOnce() {
        pinning.request();
        pinning.release();
        pinning.request();
        mode(ActivityManager.LOCK_TASK_MODE_PINNED);
        assertTrue(pinning.status().owned);
        assertEquals(1, activity.starts);
        assertEquals(0, activity.stops);
    }

    @Test
    public void backgroundAndLockedActivitiesCannotOpenTheSystemPrompt() {
        pinning.pause();
        assertThrows(IllegalStateException.class, () -> pinning.request());
        pinning.resume();
        shadowOf(activity.getSystemService(KeyguardManager.class)).setKeyguardLocked(true);
        assertThrows(IllegalStateException.class, () -> pinning.request());
        assertEquals(0, activity.starts);
    }

    @Test
    public void returningFromTheBackgroundReconcilesAnAcceptedCancelledRequest() {
        pinning.request();
        pinning.pause();
        pinning.release();
        mode(ActivityManager.LOCK_TASK_MODE_PINNED);
        pinning.resume();
        assertEquals(1, activity.stops);
        assertFalse(pinning.status().owned);
    }

    @Test
    public void closingThePlayerReleasesOnlyItsOwnPinning() {
        pinning.request();
        mode(ActivityManager.LOCK_TASK_MODE_PINNED);
        pinning.status();
        pinning.destroy();
        assertEquals(1, activity.stops);
        assertFalse(pinning.status().owned);
    }

    @Test
    public void platformRejectionLeavesNoPendingRequest() {
        activity.rejectStart = true;
        assertThrows(IllegalStateException.class, () -> pinning.request());
        assertFalse(pinning.status().requested);
        assertFalse(pinning.status().owned);
    }

    @Test
    public void aCleanupFailureDoesNotCrashTheActivityOrPretendItUnpinned() {
        pinning.request();
        mode(ActivityManager.LOCK_TASK_MODE_PINNED);
        pinning.status();
        activity.rejectStop = true;
        ScreenPinningController.State state = pinning.release();
        assertTrue(state.owned);
        assertEquals(ActivityManager.LOCK_TASK_MODE_PINNED, state.mode);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2));
        assertEquals(1, activity.stops);
    }
}
