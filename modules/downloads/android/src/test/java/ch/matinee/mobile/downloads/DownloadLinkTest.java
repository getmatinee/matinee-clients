// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tapping a download notification opens the deep link the app routes to its Downloads screen, and only inside this app

package ch.matinee.mobile.downloads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.Intent;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, manifest = Config.NONE)
public class DownloadLinkTest {

    @Test
    public void theNotificationOpensTheDownloadsDeepLinkOfThisApp() {
        Context context = RuntimeEnvironment.getApplication();
        Intent intent = DownloadService.openDownloadsIntent(context);
        assertEquals(Intent.ACTION_VIEW, intent.getAction());
        assertEquals("matinee://downloads", intent.getDataString());
        assertEquals(context.getPackageName(), intent.getPackage());
        assertTrue((intent.getFlags() & Intent.FLAG_ACTIVITY_NEW_TASK) != 0);
        assertNull(intent.getExtras());
    }
}
