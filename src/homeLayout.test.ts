// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The home hero gives up height and then text, never the first rail, which always ends inside the bottom safe margin with the page at its top

import assert from 'node:assert/strict'
import test from 'node:test'

import { heroFit, heroRailGap, heroShare, heroTextHeight, safeMarginY } from './layout.ts'

const SCREEN = 540
const TOP_BAR = 81

function check(railHeight: number, eyebrow = false) {
  const fit = heroFit({ viewport: SCREEN, topBarBottom: TOP_BAR, railHeight, eyebrow })
  if (fit.fits) {
    assert.ok(fit.blockHeight + heroRailGap + railHeight <= SCREEN - safeMarginY, `a ${railHeight} rail ends inside the safe margin`)
    assert.ok(TOP_BAR + heroTextHeight(fit.titleRole, fit.overviewLines, fit.eyebrow) <= fit.blockHeight, 'the text fits under the top bar')
  }
  return fit
}

test('a short first rail leaves the hero its full share and its two overview lines', () => {
  const fit = check(200, true)
  assert.deepEqual([fit.blockHeight, fit.titleRole, fit.overviewLines, fit.eyebrow], [Math.round(SCREEN * heroShare), 'hero', 2, true])
})

test('a poster rail shrinks the hero block and its text until the whole rail fits', () => {
  for (const railHeight of [260, 300, 309, 331]) {
    const fit = check(railHeight)
    assert.equal(fit.fits, true, `a ${railHeight} rail fits`)
    assert.ok(fit.blockHeight < Math.round(SCREEN * heroShare))
  }
  assert.deepEqual([check(309).titleRole, check(331).titleRole], ['hero', 'display'], 'the title shrinks before the hero gives up')
})

test('the rail name goes before an overview line does', () => {
  const withName = check(250, true)
  const without = check(250, false)
  assert.equal(withName.overviewLines, without.overviewLines)
  assert.equal(withName.eyebrow, false)
})

test('a rail with no room left for even the compact text keeps the full hero and leaves the page to the snap', () => {
  const fit = check(400)
  assert.deepEqual([fit.fits, fit.blockHeight], [false, Math.round(SCREEN * heroShare)])
})
