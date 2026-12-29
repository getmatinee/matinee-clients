// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the size of the cover placeholder

import assert from 'node:assert/strict'
import test from 'node:test'
import { coverMark } from './coverMark.ts'

test('the mark is 42 percent of the shorter side wide and keeps the upright logo', () => {
  const cases: [string, Parameters<typeof coverMark>, { width: number; height: number }][] = [
    ['a poster measures from its width', [116, 174], { width: 49, height: 58 }],
    ['a square cover', [140, 140], { width: 59, height: 69 }],
    ['a still measures from its height', [220, 123.75], { width: 52, height: 61 }],
    ['a frame wider than its aspect measures from the height it really has', [358, 150], { width: 63, height: 74 }],
    ['a list row cover', [44, 44], { width: 18, height: 21 }],
  ]
  for (const [name, args, expected] of cases) {
    const { width, height } = coverMark(...args)
    assert.deepEqual({ width, height }, expected, name)
  }
})

test('only a cover at least 120 design units wide carries the label', () => {
  const cases: [string, Parameters<typeof coverMark>, boolean][] = [
    ['a list row cover', [44, 44], false],
    ['a phone poster in a rail', [116, 174], false],
    ['one unit short of the limit', [119, 178.5], false],
    ['exactly at the limit', [120, 180], true],
    ['a phone album cover', [140, 140], true],
    ['an Android TV poster', [150, 225], true],
    ['an Apple TV poster counts in its doubled units', [300, 450, 2], true],
    ['a narrow Apple TV card stays below the doubled limit', [220, 330, 2], false],
  ]
  for (const [name, args, expected] of cases) assert.equal(coverMark(...args).label, expected, name)
})
