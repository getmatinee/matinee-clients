// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests the touch rules of the phone video player

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  autoHides,
  bubbleLeft,
  fractionAt,
  NO_TAP,
  seekZoneFor,
  TAP_WINDOW_MS,
  tapOutcome,
  timeAt,
  upNextShown,
  type SeekZone,
  type TapBurst,
} from './touchSeek.ts'

test('the outer thirds of the picture seek and the middle and the bottom strip do not', () => {
  const cases: [number, number, SeekZone][] = [
    [10, 100, 'back'], [139, 100, 'back'], [200, 100, 'none'], [261, 100, 'forward'], [390, 100, 'forward'],
    [10, 300, 'none'], [390, 300, 'none'],
  ]
  for (const [x, y, zone] of cases) assert.equal(seekZoneFor(x, y, 400, 360), zone, `at ${x},${y}`)
  assert.equal(seekZoneFor(10, 10, 0, 360), 'none')
})

function taps(sequence: [SeekZone, number][]) {
  let burst: TapBurst = NO_TAP
  return sequence.map(([zone, at]) => {
    const step = tapOutcome(burst, zone, at)
    burst = step.burst
    return step.outcome
  })
}

test('a single tap toggles the controls and never seeks', () => {
  assert.deepEqual(taps([['back', 1000]]), [{ kind: 'toggle' }])
  assert.deepEqual(taps([['forward', 1000], ['forward', 1000 + TAP_WINDOW_MS + 1]]), [{ kind: 'toggle' }, { kind: 'toggle' }])
})

test('a double tap on either edge jumps ten seconds and more taps add to the jump', () => {
  assert.deepEqual(taps([['back', 1000], ['back', 1200]]), [{ kind: 'toggle' }, { kind: 'gather', offset: -10 }])
  assert.deepEqual(
    taps([['forward', 1000], ['forward', 1200], ['forward', 1400], ['forward', 1600]]).at(-1),
    { kind: 'gather', offset: 30 },
  )
})

test('a tap in the other zone turns the jump around instead of cancelling it', () => {
  assert.deepEqual(taps([['forward', 1000], ['forward', 1200], ['back', 1400]]).at(-1), { kind: 'gather', offset: -10 })
})

test('a tap in the middle during a burst commits what the burst gathered', () => {
  assert.deepEqual(taps([['back', 1000], ['back', 1200], ['back', 1400], ['none', 1500]]).at(-1), { kind: 'commit', offset: -20 })
})

test('a gathered burst keeps adding while the taps come in time even past the first window', () => {
  const outcomes = taps([['forward', 1000], ['forward', 1300], ['forward', 1600], ['forward', 1900]])
  assert.deepEqual(outcomes.at(-1), { kind: 'gather', offset: 30 })
})

test('the drag position maps onto the duration and never leaves it', () => {
  assert.equal(fractionAt(-20, 200), 0)
  assert.equal(fractionAt(250, 200), 1)
  assert.equal(fractionAt(50, 200), 0.25)
  assert.equal(fractionAt(50, 0), 0)
  assert.equal(timeAt(100, 200, 3600), 1800)
  assert.equal(timeAt(500, 200, 3600), 3600)
  assert.equal(timeAt(100, 200, 0), 0)
})

test('the preview bubble stays inside the track at both ends', () => {
  assert.equal(bubbleLeft(0, 300, 100), 0)
  assert.equal(bubbleLeft(1, 300, 100), 200)
  assert.equal(bubbleLeft(0.5, 300, 100), 100)
  assert.equal(bubbleLeft(0.5, 80, 100), 0)
  assert.equal(bubbleLeft(0.5, 0, 100), 0)
})

test('the controls hide by themselves only while the picture plays untouched', () => {
  const idle = { paused: false, sheetOpen: false, scrubbing: false, locked: false }
  assert.equal(autoHides(idle), true)
  assert.equal(autoHides({ ...idle, paused: true }), false)
  assert.equal(autoHides({ ...idle, sheetOpen: true }), false)
  assert.equal(autoHides({ ...idle, scrubbing: true }), false)
  assert.equal(autoHides({ ...idle, paused: true, locked: true }), true)
})

test('the up next card waits for the last seconds of an episode with a successor', () => {
  const base = { autoplay: true, hasNext: true, duration: 1200, position: 1195, window: 10, dismissed: false }
  assert.equal(upNextShown(base), true)
  assert.equal(upNextShown({ ...base, position: 1100 }), false)
  assert.equal(upNextShown({ ...base, position: 1200 }), false)
  assert.equal(upNextShown({ ...base, hasNext: false }), false)
  assert.equal(upNextShown({ ...base, autoplay: false }), false)
  assert.equal(upNextShown({ ...base, dismissed: true }), false)
  assert.equal(upNextShown({ ...base, duration: 0, position: 0 }), false)
})
