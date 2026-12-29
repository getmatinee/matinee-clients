// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The lengths a remote steps the autoplay countdown through, inside the 3 to 60 seconds the server stores

export const COUNTDOWN_STEPS = [3, 5, 10, 15, 20, 30, 45, 60]

// The next length above or below the current one, which may be any value the web app stored. The ends stay where they are
export function stepCountdown(current: number, direction: -1 | 1): number {
  if (direction > 0) return COUNTDOWN_STEPS.find((step) => step > current) ?? COUNTDOWN_STEPS[COUNTDOWN_STEPS.length - 1]
  return [...COUNTDOWN_STEPS].reverse().find((step) => step < current) ?? COUNTDOWN_STEPS[0]
}
