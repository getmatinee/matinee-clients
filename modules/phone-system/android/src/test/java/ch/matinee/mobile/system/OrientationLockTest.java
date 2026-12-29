// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Phones stay portrait outside the player while tablets rotate, and only those two orientations count as home

package ch.matinee.mobile.system;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.pm.ActivityInfo;
import org.junit.Test;

public class OrientationLockTest {

    @Test
    public void phonesStayPortrait() {
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT, OrientationLock.homeOrientation(360));
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT, OrientationLock.homeOrientation(599));
    }

    @Test
    public void tabletsRotateFreely() {
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_FULL_USER, OrientationLock.homeOrientation(600));
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_FULL_USER, OrientationLock.homeOrientation(800));
    }

    @Test
    public void thePlayerLandscapeLockIsNotHome() {
        assertTrue(OrientationLock.isHomeOrientation(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT));
        assertTrue(OrientationLock.isHomeOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_USER));
        assertFalse(OrientationLock.isHomeOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE));
    }

    @Test
    public void anUnlockedScreenIsNotPulledBackToHomeByAFold() {
        assertFalse(OrientationLock.isHomeOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED));
    }
}
