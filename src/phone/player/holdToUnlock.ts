// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Hold rules of the padlock on a locked player, the same hold time and finger slop as matinee-web ControlsLockHint

export const UNLOCK_HOLD_MS = 1500

export const HOLD_SLOP = 24

// x and y are relative to the padlock's own box. A finger that drifts this far past its edge cancels the hold
export function leftHoldArea(x: number, y: number, width: number, height: number, slop = HOLD_SLOP): boolean {
  return x < -slop || x > width + slop || y < -slop || y > height + slop
}

export type HoldPhase = 'idle' | 'holding' | 'ready'

export type HoldEvent = 'press' | 'elapsed' | 'release' | 'cancel'

// Only a release after the full hold unlocks. Pressing again while a hold runs keeps the running clock
export function nextHold(phase: HoldPhase, event: HoldEvent): { phase: HoldPhase; unlock: boolean } {
  switch (event) {
    case 'press':
      return { phase: phase === 'idle' ? 'holding' : phase, unlock: false }
    case 'elapsed':
      return { phase: phase === 'holding' ? 'ready' : phase, unlock: false }
    case 'release':
      return { phase: 'idle', unlock: phase === 'ready' }
    case 'cancel':
      return { phase: 'idle', unlock: false }
  }
}
