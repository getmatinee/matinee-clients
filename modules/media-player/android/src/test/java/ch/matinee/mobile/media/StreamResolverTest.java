// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Session renewal at the signed URL expiry margin

package ch.matinee.mobile.media;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class StreamResolverTest {

    private static final long NOW = 1_800_000_000_000L;
    private static final long MARGIN_MS = 60_000;

    @Test
    public void aLiveSessionIsKept() {
        assertFalse(StreamResolver.shouldRemint(NOW + 10 * 60_000, NOW, MARGIN_MS));
    }

    @Test
    public void aSessionInsideTheMarginIsReplacedBeforeItDies() {
        assertTrue(StreamResolver.shouldRemint(NOW + 30_000, NOW, MARGIN_MS));
        assertTrue(StreamResolver.shouldRemint(NOW - 1, NOW, MARGIN_MS));
    }

    @Test
    public void anUnknownExpiryIsNeverTrusted() {
        assertTrue(StreamResolver.shouldRemint(0, NOW, MARGIN_MS));
    }
}
