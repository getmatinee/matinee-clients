// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// When a button may click. The sound itself is the platform's, played by lib/uiSound.ts

// Collapses button presses that arrive together into one click
const MIN_GAP_MS = 60

export interface UiSoundState {
  enabled: boolean
  suppressed: boolean
  lastAt: number
  now: number
}

export function shouldPlayUiSound({ enabled, suppressed, lastAt, now }: UiSoundState): boolean {
  if (!enabled || suppressed) return false
  return lastAt === 0 || now - lastAt >= MIN_GAP_MS
}
