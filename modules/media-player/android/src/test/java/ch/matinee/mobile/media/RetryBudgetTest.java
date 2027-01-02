// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Songs that break off at the same spot are given up, while a server restart in the middle of an album is not

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class RetryBudgetTest {

    private final RetryBudget budget = new RetryBudget();
    private long now = 1_000_000;

    private long fail(String fileId, long positionMs) {
        now += 60_000;
        return budget.nextDelay(fileId, positionMs, now);
    }

    @Test
    public void aSongThatPlaysForAMomentAtTheDamagedSpotIsGivenUp() {
        for (int attempt = 0; attempt < RetryBudget.MAX_ATTEMPTS; attempt++) {
            assertEquals("attempt " + attempt, 0, fail("song", 60_000));
            budget.played("song", 60_000);
            budget.played("song", 62_000);
        }
        assertEquals(-1, fail("song", 60_000));
        assertEquals("the next play tries again", 0, fail("song", 60_000));
    }

    @Test
    public void soundWellPastTheSpotOrInAnotherSongRefillsTheBudget() {
        for (int attempt = 0; attempt < 3 * RetryBudget.MAX_ATTEMPTS; attempt++) {
            long position = 60_000 + attempt * 10_000L;
            assertEquals(0, fail("song", position));
            budget.played("song", position + RetryBudget.CLEARED_MS);
        }
        for (int attempt = 0; attempt < RetryBudget.MAX_ATTEMPTS; attempt++) fail("song", 200_000);
        budget.played("next", 1_000);
        assertEquals(0, fail("next", 1_000));
    }

    @Test
    public void reopeningIsNeverFasterThanFiveSeconds() {
        assertEquals(0, budget.nextDelay("song", 0, now));
        assertEquals(RetryBudget.MIN_GAP_MS, budget.nextDelay("song", 0, now));
        assertTrue(budget.nextDelay("song", 0, now + 1_000) > RetryBudget.MIN_GAP_MS);
    }
}
