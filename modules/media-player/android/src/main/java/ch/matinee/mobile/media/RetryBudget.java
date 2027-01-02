// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Rides out a server restart without hammering a broken file, with the same budget as RetryBudget on iOS

package ch.matinee.mobile.media;

import java.util.Objects;

final class RetryBudget {

    static final int MAX_ATTEMPTS = 5;
    static final long MIN_GAP_MS = 5000;
    static final long CLEARED_MS = 5000;

    private int attempts;
    private long lastAttemptAtMs;
    private String failedFileId;
    private long failedPositionMs;

    // Damaged songs play on for a moment at every retry, so only sound well past the failed spot refills the budget
    void played(String fileId, long positionMs) {
        if (!Objects.equals(fileId, failedFileId) || positionMs >= failedPositionMs + CLEARED_MS) attempts = 0;
    }

    // Milliseconds to wait, or -1 once the budget is spent, which also refills it so the next play tries again
    long nextDelay(String fileId, long positionMs, long nowMs) {
        if (attempts >= MAX_ATTEMPTS) {
            attempts = 0;
            return -1;
        }
        attempts++;
        failedFileId = fileId;
        failedPositionMs = positionMs;
        long wait = Math.max(0, MIN_GAP_MS - (nowMs - lastAttemptAtMs));
        lastAttemptAtMs = nowMs + wait;
        return wait;
    }
}
