// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Touch rules of the phone video player, the double tap seek zones, the seek bar drag and when the controls hide on their own

import { SEEK_STEP_SECONDS } from '../../playerSeek'

// Second tap within this window seeks, and the same window holds a burst together into one jump, as in matinee-web/lib/playerSeek.ts
export const TAP_WINDOW_MS = 350

const ZONE_FRACTION = 0.35

// Taps this close to the bottom belong to the seek bar and its buttons, which a thumb easily reaches past
const BOTTOM_RESERVE = 88

export const CONTROLS_HIDE_MS = 4000

export type SeekZone = 'back' | 'forward' | 'none'

// x and y are measured from the top left of the same box as width and height
export function seekZoneFor(x: number, y: number, width: number, height: number): SeekZone {
  if (width <= 0) return 'none'
  if (height > 0 && y > height - BOTTOM_RESERVE) return 'none'
  const fraction = x / width
  if (fraction <= ZONE_FRACTION) return 'back'
  if (fraction >= 1 - ZONE_FRACTION) return 'forward'
  return 'none'
}

// offset is in seconds, negative when seeking back and zero outside a burst
export interface TapBurst {
  offset: number
  zone: SeekZone
  lastAt: number
}

export const NO_TAP: TapBurst = { offset: 0, zone: 'none', lastAt: 0 }

export type TapOutcome = { kind: 'toggle' } | { kind: 'gather'; offset: number } | { kind: 'commit'; offset: number }

// First tap of a burst belongs to the controls. A tap in the other zone turns the jump around, which is what correcting an overshoot means
export function tapOutcome(burst: TapBurst, zone: SeekZone, now: number): { burst: TapBurst; outcome: TapOutcome } {
  const pending = burst.offset
  if (zone === 'none' && pending !== 0) return { burst: NO_TAP, outcome: { kind: 'commit', offset: pending } }
  const doubleTap = burst.lastAt > 0 && now - burst.lastAt <= TAP_WINDOW_MS
  if (zone === 'none' || (pending === 0 && !doubleTap)) {
    return { burst: { offset: 0, zone, lastAt: now }, outcome: { kind: 'toggle' } }
  }
  const continued = burst.zone === zone && now - burst.lastAt <= TAP_WINDOW_MS
  const step = zone === 'back' ? -SEEK_STEP_SECONDS : SEEK_STEP_SECONDS
  const offset = continued ? pending + step : step
  return { burst: { offset, zone, lastAt: now }, outcome: { kind: 'gather', offset } }
}

export function fractionAt(x: number, width: number): number {
  if (width <= 0 || !Number.isFinite(x)) return 0
  return Math.min(1, Math.max(0, x / width))
}

// Seconds under a finger at x on a bar of width, never past the duration
export function timeAt(x: number, width: number, duration: number): number {
  return duration > 0 ? fractionAt(x, width) * duration : 0
}

// Left edge of a preview bubble centred over fraction, kept inside the track
export function bubbleLeft(fraction: number, trackWidth: number, bubbleWidth: number): number {
  if (trackWidth <= 0) return 0
  const centred = fraction * trackWidth - bubbleWidth / 2
  return Math.min(Math.max(centred, 0), Math.max(0, trackWidth - bubbleWidth))
}

// Paused playback, an open sheet or a finger on the seek bar keep the controls up. Locked controls are never up
export function autoHides({ paused, sheetOpen, scrubbing, locked }: { paused: boolean; sheetOpen: boolean; scrubbing: boolean; locked: boolean }): boolean {
  if (locked) return true
  return !paused && !sheetOpen && !scrubbing
}

// The countdown card shows inside the last window seconds of an episode that has a successor, until the viewer dismisses it
export function upNextShown({ autoplay, hasNext, duration, position, window, dismissed }: {
  autoplay: boolean
  hasNext: boolean
  duration: number
  position: number
  window: number
  dismissed: boolean
}): boolean {
  const remaining = Math.max(0, duration - position)
  return autoplay && hasNext && duration > 0 && remaining > 0 && remaining < window && !dismissed
}
