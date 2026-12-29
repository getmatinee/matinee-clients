// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode hides the same downloads in the car as kidsAllowsMedia does in the app, and hides all of them until the app has said which mode applies

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class KidsPolicyTest {

    private static final String ACTIVE = "{\"active\":true,\"maxAge\":12,\"libraryIds\":[\"kids-lib\"],\"pending\":false}";

    private static final Object[][] CASES = {
        {"everything shows while kids mode is off", "{\"active\":false,\"maxAge\":12,\"libraryIds\":[\"kids-lib\"],\"pending\":false}", "movie", "adult-lib", 18, true},
        {"no stored policy means kids mode was never seen on", "null", "movie", null, null, true},
        {"a film under the age limit in a kids library shows", ACTIVE, "movie", "kids-lib", 6, true},
        {"the age limit itself is allowed", ACTIVE, "tv_series", "kids-lib", 12, true},
        {"a film over the age limit is hidden", ACTIVE, "movie", "kids-lib", 16, false},
        {"a video without a known certification is hidden", ACTIVE, "documentary", "kids-lib", null, false},
        {"a video with no certification field is hidden", ACTIVE, "movie", "kids-lib", null, false},
        {"music needs no certification inside a kids library", ACTIVE, "music", "kids-lib", null, true},
        {"an audiobook outside the kids libraries is hidden", ACTIVE, "audiobook", "adult-lib", null, false},
        {"a download with no known library is hidden", ACTIVE, "music", null, 0, false},
        {"without a known age limit every video is hidden", "{\"active\":true,\"maxAge\":null,\"libraryIds\":[\"kids-lib\"],\"pending\":false}", "movie", "kids-lib", 0, false},
        {"an account whose kids mode is not known yet hides even music in a kids library", "{\"active\":false,\"maxAge\":12,\"libraryIds\":[\"kids-lib\"],\"pending\":true}", "music", "kids-lib", null, false},
    };

    @Test
    public void kidsModeHidesWhatTheJsRuleHides() {
        for (Object[] row : CASES) {
            KidsPolicy policy = KidsPolicy.parse((String) row[1]);
            assertEquals((String) row[0], row[5], policy.allows((String) row[2], (String) row[3], (Integer) row[4]));
        }
    }

    @Test
    public void aPolicyThatWasNeverSentHidesEverything() {
        assertFalse(KidsPolicy.parse(null).allows("music", "kids-lib", null));
        assertFalse("an unreadable policy hides like a missing one", KidsPolicy.parse("{broken").allows("music", "kids-lib", null));

        MemoryPreferences storage = new MemoryPreferences();
        SessionStore store = new SessionStore(storage.prefs);
        storage.values.put("base_url", "https://server.test");
        storage.values.put("user_id", "listener");
        storage.values.put("token", "mtk_device");
        assertFalse("a session stored before kids mode was handed over", store.kids().allows("music", "any-lib", null));
        store.putContext("https://server.test", "listener", "mtk_device", "device", "original", null);
        assertFalse("a context without the key leaves it unknown", store.kids().allows("music", "any-lib", null));
        store.putContext("https://server.test", "listener", "mtk_device", "device", "original", "null");
        assertTrue(store.kids().allows("movie", "any-lib", 18));
        store.putContext("https://server.test", "listener", "mtk_device", "device", "original", null);
        assertTrue("a later context without the key keeps what was sent", store.kids().allows("movie", "any-lib", 18));
    }
}
