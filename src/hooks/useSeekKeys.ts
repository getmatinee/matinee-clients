// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// D-pad seek preview, where a hold arrives as longLeft or longRight with eventKeyAction 0 at press and 1 at release

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useRemoteEvents } from './useRemoteEvents'
import {
  advanceTarget,
  HOLD_TICK_MS,
  isHoldEvent,
  NO_STREAK,
  nextStreak,
  seekDirectionOf,
  stepForHold,
  stepForStreak,
  type SeekDirection,
} from '../playerSeek'

// Any hold this long is a key whose release the platform never reported
const MAX_HOLD_MS = 30000

export interface SeekKeys {
  reset: () => void
  beginHold: (direction: SeekDirection) => void
}

export function useSeekKeys({
  enabled,
  position,
  duration,
  target,
  onPreview,
}: {
  enabled: boolean
  position: number
  duration: number
  target: number | null
  onPreview: (seconds: number) => void
}): SeekKeys {
  const enabledRef = useRef(enabled)
  const positionRef = useRef(position)
  const durationRef = useRef(duration)
  const targetRef = useRef(target)
  const onPreviewRef = useRef(onPreview)
  enabledRef.current = enabled
  positionRef.current = position
  durationRef.current = duration
  targetRef.current = target
  onPreviewRef.current = onPreview

  const streakRef = useRef(NO_STREAK)
  const holdRef = useRef<{
    direction: SeekDirection | null
    startedAt: number
    timer: ReturnType<typeof setInterval> | null
  }>({ direction: null, startedAt: 0, timer: null })

  const advance = useCallback((direction: SeekDirection, step: number) => {
    const base = targetRef.current ?? positionRef.current
    const next = advanceTarget(base, direction, step, durationRef.current)
    targetRef.current = next
    onPreviewRef.current(next)
  }, [])

  const stopHold = useCallback(() => {
    const hold = holdRef.current
    if (hold.timer) clearInterval(hold.timer)
    holdRef.current = { direction: null, startedAt: 0, timer: null }
  }, [])

  const startHold = useCallback(
    (direction: SeekDirection) => {
      if (holdRef.current.direction === direction) return
      stopHold()
      streakRef.current = NO_STREAK
      const startedAt = Date.now()
      advance(direction, stepForHold(0))
      const timer = setInterval(() => {
        const heldMs = Date.now() - startedAt
        if (heldMs > MAX_HOLD_MS) {
          stopHold()
          return
        }
        advance(direction, stepForHold(heldMs))
      }, HOLD_TICK_MS)
      holdRef.current = { direction, startedAt, timer }
    },
    [advance, stopHold],
  )

  const handleEvent = useCallback(
    (event: { eventType?: string; eventKeyAction?: number }) => {
      const type = event?.eventType
      if (!type) return
      const direction = seekDirectionOf(type)
      if (!direction) return
      if (isHoldEvent(type)) {
        // Honours the release whoever started the hold, so a handed-over scrub never outlives the key
        if (event.eventKeyAction !== 0) stopHold()
        else if (enabledRef.current && durationRef.current > 0) startHold(direction)
        return
      }
      if (!enabledRef.current || durationRef.current <= 0) return
      const streak = nextStreak(streakRef.current, direction, Date.now())
      streakRef.current = streak
      advance(direction, stepForStreak(streak.count))
    },
    [advance, startHold, stopHold],
  )

  useRemoteEvents(handleEvent)

  const reset = useCallback(() => {
    stopHold()
    streakRef.current = NO_STREAK
  }, [stopHold])

  useEffect(() => {
    if (!enabled) reset()
  }, [enabled, reset])

  useEffect(() => stopHold, [stopHold])

  return useMemo(() => ({ reset, beginHold: startHold }), [reset, startHold])
}
