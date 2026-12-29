// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Video player seek rules. SEEK_STEP_SECONDS must match matinee-web/lib/playerSeek.ts and SEEK_INCREMENT_MS in WebVideoPlayer.java

export const SEEK_STEP_SECONDS = 10

const STREAK_RESET_MS = 2000

export const HOLD_TICK_MS = 150

const FAST_AFTER_MS = 2000
const FASTEST_AFTER_MS = 5000

// Seeking exactly to the end hands over to the next episode, which no viewer scrubbing forward asked for
const END_GUARD_SECONDS = 1

export type SeekDirection = 'back' | 'forward'

export interface SeekStreak {
  count: number
  lastAt: number
  direction: SeekDirection | ''
}

export const NO_STREAK: SeekStreak = { count: 0, lastAt: 0, direction: '' }

export function nextStreak(streak: SeekStreak, direction: SeekDirection, now: number): SeekStreak {
  const continued = streak.direction === direction && now - streak.lastAt <= STREAK_RESET_MS
  return { count: continued ? streak.count + 1 : 1, lastAt: now, direction }
}

export function stepForStreak(count: number): number {
  if (count > 7) return SEEK_STEP_SECONDS * 6
  if (count > 3) return SEEK_STEP_SECONDS * 3
  return SEEK_STEP_SECONDS
}

// Meets the press ramp of stepForStreak at the same three speeds
export function stepForHold(heldMs: number): number {
  if (heldMs >= FASTEST_AFTER_MS) return SEEK_STEP_SECONDS * 6
  if (heldMs >= FAST_AFTER_MS) return SEEK_STEP_SECONDS * 3
  return SEEK_STEP_SECONDS
}

// Stops a forward seek just short of the end. Zero duration means the player has not reported one yet
export function clampToDuration(seconds: number, duration: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0
  if (duration <= 0) return seconds
  return Math.min(seconds, Math.max(0, duration - END_GUARD_SECONDS))
}

export function advanceTarget(
  base: number,
  direction: SeekDirection,
  step: number,
  duration: number,
): number {
  return clampToDuration(base + (direction === 'back' ? -step : step), duration)
}

export function seekDirectionOf(eventType: string): SeekDirection | null {
  switch (eventType) {
    case 'left':
    case 'longLeft':
      return 'back'
    case 'right':
    case 'longRight':
      return 'forward'
    default:
      return null
  }
}

// The dedicated rewind and fast forward keys move no focus, so they seek at once wherever it rests
function mediaSeekOf(eventType: string): SeekDirection | null {
  if (eventType === 'rewind') return 'back'
  return eventType === 'fastForward' ? 'forward' : null
}

// Held centre, up and down presses report their long form at start and release, and the release stands for the plain key
function plainKeyOf(eventType: string): string {
  switch (eventType) {
    case 'longSelect':
      return 'select'
    case 'longUp':
      return 'up'
    case 'longDown':
      return 'down'
    default:
      return eventType
  }
}

export function isHoldEvent(eventType: string): boolean {
  return eventType === 'longLeft' || eventType === 'longRight'
}

export type PlaybackKey = 'play' | 'pause' | 'playPause'

export type RemoteAction =
  | { kind: 'playback'; key: PlaybackKey }
  | { kind: 'mediaSeek'; direction: SeekDirection }
  | { kind: 'hold'; direction: SeekDirection; start: boolean }
  | { kind: 'key'; key: string }

// What a remote event asks of a player. Null for the start of a plain press, which only a hold needs
export function remoteActionOf(eventType: string | undefined, eventKeyAction: number | undefined): RemoteAction | null {
  if (!eventType) return null
  if (eventKeyAction === 0 && !isHoldEvent(eventType)) return null
  const key = plainKeyOf(eventType)
  if (key === 'play' || key === 'pause' || key === 'playPause') return { kind: 'playback', key }
  const mediaSeek = mediaSeekOf(key)
  if (mediaSeek) return { kind: 'mediaSeek', direction: mediaSeek }
  const direction = seekDirectionOf(key)
  if (direction && isHoldEvent(key)) return { kind: 'hold', direction, start: eventKeyAction === 0 }
  return { kind: 'key', key }
}

export function pausedAfter(key: PlaybackKey, paused: boolean): boolean {
  return key === 'playPause' ? !paused : key === 'pause'
}
