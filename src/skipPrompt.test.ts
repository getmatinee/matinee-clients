// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests which skip prompt the player offers at a position

import assert from 'node:assert/strict'
import test from 'node:test'
import { activeSkipPrompt, creditsSkipTarget } from './skipPrompt.ts'

const markers = {
  recap: { start: 0, end: 45 },
  intro: { start: 40, end: 90 },
  outro: { start: 1150, end: 1200 },
}

test('each segment offers its own prompt inside its window', () => {
  const cases: [number, string | null][] = [
    [0, 'recap'], [43.9, 'recap'], [44, 'intro'], [60, 'intro'], [88.9, 'intro'],
    [89, null], [600, null], [1150, 'outro'], [1199.9, 'outro'], [1200, null],
  ]
  for (const [position, prompt] of cases) {
    assert.equal(activeSkipPrompt(markers, position, 1200), prompt, `at ${position}`)
  }
})

test('the recap prompt wins where recap and intro overlap', () => {
  assert.equal(activeSkipPrompt(markers, 42, 1200), 'recap')
  assert.equal(activeSkipPrompt({ ...markers, recap: null }, 42, 1200), 'intro')
})

test('the outro waits for a known duration and ends with the file', () => {
  assert.equal(activeSkipPrompt(markers, 1160, 0), null)
  assert.equal(activeSkipPrompt(markers, 1180, 1170), null)
  assert.equal(activeSkipPrompt(markers, 1160, 1170), 'outro')
})

test('nothing is offered before the duration is known', () => {
  for (const position of [0, 10, 60, 1160]) {
    assert.equal(activeSkipPrompt(markers, position, 0), null, `at ${position}`)
  }
})

test('no markers means no prompt', () => {
  assert.equal(activeSkipPrompt(null, 10, 1200), null)
  assert.equal(activeSkipPrompt({ recap: null, intro: null, outro: null }, 10, 1200), null)
})

test('skipping the credits stops at a scene behind them, and a few last seconds go with them', () => {
  const cases: [number, number, number][] = [
    [1150, 1200, 1150], [1189, 1200, 1189], [1190, 1200, 1200], [1200, 1200, 1200], [1210, 1200, 1200],
  ]
  for (const [end, duration, target] of cases) {
    assert.equal(creditsSkipTarget({ start: 1100, end }, duration), target, `credits end at ${end} of ${duration}`)
  }
})
