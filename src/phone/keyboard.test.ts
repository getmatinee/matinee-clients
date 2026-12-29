// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for inputs above the keyboard

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react-native') return { url: 'data:text/javascript,export const Keyboard={},Platform={OS:"android"}', shortCircuit: true }
    if (specifier === 'react-native-safe-area-context') return { url: 'data:text/javascript,export const useSafeAreaInsets=()=>({bottom:0})', shortCircuit: true }
    return next(specifier, context)
  },
})

const { keyboardCover } = await import('./keyboard.ts')

test('on Android the covered part includes the navigation bar the reported height leaves out', () => {
  assert.equal(keyboardCover(300, 48, 'android'), 348)
})

test('iOS reports the keyboard from the screen edge already, and a closed keyboard covers nothing', () => {
  assert.equal(keyboardCover(336, 34, 'ios'), 336)
  assert.equal(keyboardCover(0, 48, 'android'), 0)
})
