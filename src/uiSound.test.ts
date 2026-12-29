// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests the rules in front of the interface click

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shouldPlayUiSound } from './uiSound'

const playing = { enabled: true, suppressed: false, lastAt: 0, now: 1000 }

test('the setting decides before anything else', () => {
  assert.equal(shouldPlayUiSound(playing), true)
  assert.equal(shouldPlayUiSound({ ...playing, enabled: false }), false)
})

test('a player on screen keeps the app quiet even with the setting on', () => {
  assert.equal(shouldPlayUiSound({ ...playing, suppressed: true }), false)
})

test('clicks closer together than the gap are one sound', () => {
  assert.equal(shouldPlayUiSound({ ...playing, lastAt: 1000, now: 1030 }), false)
  assert.equal(shouldPlayUiSound({ ...playing, lastAt: 1000, now: 1059 }), false)
  assert.equal(shouldPlayUiSound({ ...playing, lastAt: 1000, now: 1060 }), true)
  assert.equal(shouldPlayUiSound({ ...playing, lastAt: 1000, now: 2000 }), true)
})

test('the first click of a session is never held back', () => {
  assert.equal(shouldPlayUiSound({ ...playing, lastAt: 0, now: 0 }), true)
})
