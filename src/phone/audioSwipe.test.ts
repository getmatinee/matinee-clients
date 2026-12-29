// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for closing the full player with a drag

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react-native') return { url: 'data:text/javascript,export const Animated={},Dimensions={},PanResponder={}', shortCircuit: true }
    if (specifier === 'react') return { url: 'data:text/javascript,export const useMemo=()=>{},useRef=()=>({})', shortCircuit: true }
    return next(specifier, context)
  },
})

const { claimsDrag, shouldDismiss } = await import('./components/audio/useSwipeDown.ts')

test('a long drag or a quick flick folds the player, a short slow drag springs back', () => {
  assert.equal(shouldDismiss(170, 0.1, 800), true)
  assert.equal(shouldDismiss(60, 1.2, 800), true)
  assert.equal(shouldDismiss(60, 0.3, 800), false)
  assert.equal(shouldDismiss(30, 2, 800), false)
})

test('only a mostly vertical downward drag is taken from the controls', () => {
  assert.equal(claimsDrag(2, 20), true)
  assert.equal(claimsDrag(20, 20), false)
  assert.equal(claimsDrag(0, -30), false)
  assert.equal(claimsDrag(0, 5), false)
})
