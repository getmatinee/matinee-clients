// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Who may connect is an access rule, since the session hands out the whole library

package ch.matinee.mobile.media;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class CallerAllowlistTest {

    private static final String OWN_PACKAGE = "ch.matinee.mobile";
    private static final String OWN_DIGEST = "8f14e45fceea167a5a36dedd4bea2543";

    private CallerAllowlist allowlist() {
        CallerAllowlist allowlist = new CallerAllowlist();
        allowlist.require(OWN_PACKAGE, OWN_DIGEST);
        return allowlist;
    }

    @Test
    public void ownAppConnectsOnlyWithItsOwnSignature() {
        CallerAllowlist allowlist = allowlist();
        assertTrue(allowlist.allows(new CallerAllowlist.Caller(OWN_PACKAGE, OWN_DIGEST, 10001, false)));
        assertFalse(allowlist.allows(new CallerAllowlist.Caller(OWN_PACKAGE, "deadbeef", 10001, false)));
    }

    @Test
    public void unknownAppIsRefused() {
        assertFalse(allowlist().allows(new CallerAllowlist.Caller("com.example.snooper", "deadbeef", 10002, false)));
    }

    @Test
    public void mediaContentControlHolderConnects() {
        assertTrue(allowlist().allows(new CallerAllowlist.Caller("com.example.mediaui", "deadbeef", 10003, true)));
    }

    @Test
    public void carAndSystemSurfacesConnect() {
        CallerAllowlist allowlist = allowlist();
        assertTrue(
            allowlist.allows(new CallerAllowlist.Caller("com.google.android.projection.gearhead", "", 10004, false))
        );
        assertTrue(allowlist.allows(new CallerAllowlist.Caller("android", "", 1000, false)));
    }
}
