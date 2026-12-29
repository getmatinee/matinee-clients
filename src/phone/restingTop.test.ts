// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the height of empty tab pages

import assert from 'node:assert/strict'
import test from 'node:test'
import { restingTop } from './restingTop.ts'

const HEADER = 56
const ART = 120

test('the middle of the drawing is the middle of the window on every tab', () => {
  for (const height of [640, 740, 800, 915, 1280]) {
    for (const inset of [0, 24, 47]) {
      const middles = [0, 8, 60, 68].map((above) => inset + HEADER + above + restingTop(height, inset, HEADER, ART, above) + ART / 2)
      assert.deepEqual(middles, middles.map(() => Math.round(height / 2)), `window ${height}, inset ${inset}`)
    }
  }
})

test('a page with a search field above the state and one without start their drawing at the same height', () => {
  const downloads = 24 + HEADER + 8 + restingTop(800, 24, HEADER, ART, 8)
  const search = 24 + HEADER + 60 + restingTop(800, 24, HEADER, ART, 60)
  assert.equal(downloads, search)
  assert.equal(search, 340)
})

test('a window too short for the rule leaves the drawing under what stands above it', () => {
  assert.equal(restingTop(300, 24, HEADER, ART, 60), 0)
  assert.equal(restingTop(0, 0, HEADER, ART, 0), 0)
})
