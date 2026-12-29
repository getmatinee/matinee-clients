// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sensor landscape for the video player and the home orientation elsewhere, which the activity's manifest orientation cannot express

package ch.matinee.mobile.system;

import android.app.Activity;
import android.content.pm.ActivityInfo;

final class OrientationLock {
    private OrientationLock() {}

    // Phones stay portrait outside the player and tablets, measured by the 600dp smallest width, rotate freely
    static int homeOrientation(int smallestScreenWidthDp) {
        return smallestScreenWidthDp < 600
            ? ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT
            : ActivityInfo.SCREEN_ORIENTATION_FULL_USER;
    }

    static boolean isHomeOrientation(int requested) {
        return requested == ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT
            || requested == ActivityInfo.SCREEN_ORIENTATION_FULL_USER;
    }

    static void applyHome(Activity activity, int smallestScreenWidthDp) {
        activity.setRequestedOrientation(homeOrientation(smallestScreenWidthDp));
    }
}
