// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests the seek rules the d-pad and the seek bar share

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  advanceTarget,
  clampToDuration,
  isHoldEvent,
  NO_STREAK,
  nextStreak,
  pausedAfter,
  remoteActionOf,
  SEEK_STEP_SECONDS,
  seekDirectionOf,
  stepForHold,
  stepForStreak,
} from './playerSeek'

test('a run of presses in one direction picks up speed', () => {
  let streak = NO_STREAK
  const steps: number[] = []
  for (let press = 0; press < 9; press += 1) {
    streak = nextStreak(streak, 'forward', 1000 + press * 300)
    steps.push(stepForStreak(streak.count))
  }
  assert.deepEqual(steps, [10, 10, 10, 30, 30, 30, 30, 60, 60])
})

test('turning around starts a new run', () => {
  const forward = nextStreak(nextStreak(nextStreak(nextStreak(NO_STREAK, 'forward', 0), 'forward', 100), 'forward', 200), 'forward', 300)
  assert.equal(stepForStreak(forward.count), 30)
  const back = nextStreak(forward, 'back', 400)
  assert.equal(back.count, 1)
  assert.equal(stepForStreak(back.count), SEEK_STEP_SECONDS)
})

test('a pause between presses starts a new run', () => {
  const streak = nextStreak(nextStreak(nextStreak(nextStreak(NO_STREAK, 'back', 0), 'back', 100), 'back', 200), 'back', 300)
  assert.equal(streak.count, 4)
  assert.equal(nextStreak(streak, 'back', 3000).count, 1)
})

test('a held direction speeds up with the time it is held, not the ticks', () => {
  assert.equal(stepForHold(0), 10)
  assert.equal(stepForHold(1999), 10)
  assert.equal(stepForHold(2000), 30)
  assert.equal(stepForHold(4999), 30)
  assert.equal(stepForHold(5000), 60)
  assert.equal(stepForHold(60000), 60)
})

test('seeking forward stops short of the end so playback never runs out', () => {
  assert.equal(advanceTarget(3595, 'forward', 10, 3600), 3599)
  assert.equal(advanceTarget(3599, 'forward', 60, 3600), 3599)
})

test('seeking back stops at the start', () => {
  assert.equal(advanceTarget(5, 'back', 10, 3600), 0)
  assert.equal(advanceTarget(0, 'back', 60, 3600), 0)
})

test('an unknown duration clamps at zero only', () => {
  assert.equal(clampToDuration(120, 0), 120)
  assert.equal(clampToDuration(-5, 0), 0)
})

test('both forms of a direction key seek, and only the held form holds', () => {
  assert.equal(seekDirectionOf('left'), 'back')
  assert.equal(seekDirectionOf('longLeft'), 'back')
  assert.equal(seekDirectionOf('right'), 'forward')
  assert.equal(seekDirectionOf('longRight'), 'forward')
  assert.equal(seekDirectionOf('up'), null)
  assert.equal(seekDirectionOf('select'), null)
  assert.equal(isHoldEvent('longRight'), true)
  assert.equal(isHoldEvent('right'), false)
})

test('a plain press counts on release and a hold on both ends', () => {
  assert.equal(remoteActionOf('select', 0), null)
  assert.deepEqual(remoteActionOf('select', 1), { kind: 'key', key: 'select' })
  assert.deepEqual(remoteActionOf('longSelect', 1), { kind: 'key', key: 'select' })
  assert.deepEqual(remoteActionOf('longLeft', 0), { kind: 'hold', direction: 'back', start: true })
  assert.deepEqual(remoteActionOf('longRight', 1), { kind: 'hold', direction: 'forward', start: false })
  assert.equal(remoteActionOf(undefined, 1), null)
})

test('the media keys play, pause and seek wherever focus rests', () => {
  assert.deepEqual(remoteActionOf('playPause', 1), { kind: 'playback', key: 'playPause' })
  assert.deepEqual(remoteActionOf('rewind', 1), { kind: 'mediaSeek', direction: 'back' })
  assert.deepEqual(remoteActionOf('fastForward', 1), { kind: 'mediaSeek', direction: 'forward' })
  assert.equal(pausedAfter('playPause', true), false)
  assert.equal(pausedAfter('playPause', false), true)
  assert.equal(pausedAfter('pause', true), true)
  assert.equal(pausedAfter('play', true), false)
})
