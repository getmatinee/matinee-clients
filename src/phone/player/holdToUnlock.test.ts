// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests that a locked player unlocks only on a full hold released over the padlock

import assert from 'node:assert/strict'
import test from 'node:test'
import { HOLD_SLOP, leftHoldArea, nextHold, type HoldEvent, type HoldPhase } from './holdToUnlock.ts'

function run(events: HoldEvent[]): { phase: HoldPhase; unlocked: boolean } {
  let phase: HoldPhase = 'idle'
  let unlocked = false
  for (const event of events) {
    const step = nextHold(phase, event)
    phase = step.phase
    unlocked = unlocked || step.unlock
  }
  return { phase, unlocked }
}

test('a release after the full hold unlocks', () => {
  assert.deepEqual(run(['press', 'elapsed', 'release']), { phase: 'idle', unlocked: true })
})

test('releasing early does not unlock', () => {
  assert.deepEqual(run(['press', 'release']), { phase: 'idle', unlocked: false })
  assert.deepEqual(run(['press', 'release', 'elapsed']), { phase: 'idle', unlocked: false })
})

test('moving away or leaving the app cancels even a finished hold', () => {
  assert.deepEqual(run(['press', 'elapsed', 'cancel', 'release']), { phase: 'idle', unlocked: false })
})

test('a second press while holding keeps the running hold', () => {
  assert.deepEqual(run(['press', 'press', 'elapsed', 'release']), { phase: 'idle', unlocked: true })
})

test('small finger movements stay inside the hold area', () => {
  assert.equal(leftHoldArea(-HOLD_SLOP, 10, 120, 56), false)
  assert.equal(leftHoldArea(120 + HOLD_SLOP, 56 + HOLD_SLOP, 120, 56), false)
  assert.equal(leftHoldArea(-HOLD_SLOP - 1, 10, 120, 56), true)
  assert.equal(leftHoldArea(60, 56 + HOLD_SLOP + 1, 120, 56), true)
})
