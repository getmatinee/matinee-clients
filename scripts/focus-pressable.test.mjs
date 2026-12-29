// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for focus ring, growth and disabled presses

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion, motionState } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let clicks = 0
const platform = { OS: 'android' }
test.mock.module('react-native', { exports: {
  Platform: platform,
  Pressable: 'Pressable',
  StyleSheet: { create: (styles) => styles },
} })
const mock = (path, exports) => test.mock.module(new URL(path, import.meta.url).href, { exports })
mock('../src/lib/uiSound.ts', { playUiSound: () => { clicks++ } })
mock('../src/theme.ts', { colors: { primaryLight: 'ring' }, focus: { borderWidth: 3, clearance: 8 } })
mockMotion(test)

const { default: FocusPressable } = await import('../src/components/FocusPressable.tsx')
const flatten = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean))

async function mount(t, props, os = 'android') {
  platform.OS = os
  const root = createRoot()
  await act(async () => root.render(React.createElement(FocusPressable, props, 'label')))
  t.after(async () => {
    await act(async () => root.unmount())
    platform.OS = 'android'
    motionState.reduceMotion = false
  })
  return root
}

test('the ring replaces the control border only while focused', async (t) => {
  const root = await mount(t, { onPress() {}, style: { borderColor: 'border' } })
  const pressable = () => one(root.container, 'Pressable')
  assert.equal(flatten(pressable().props.style).borderColor, 'border')
  assert.equal(pressable().props.android_disableSound, true)
  await act(async () => pressable().props.onFocus())
  assert.equal(flatten(pressable().props.style).borderColor, 'ring')
  await act(async () => pressable().props.onBlur())
  assert.equal(flatten(pressable().props.style).borderColor, 'border')
})

test('a disabled press stays silent and does nothing, an enabled one clicks once', async (t) => {
  clicks = 0
  const presses = []
  const root = await mount(t, { disabled: true, onPress: () => presses.push('pressed') })
  await act(async () => one(root.container, 'Pressable').props.onPress())
  assert.equal(clicks, 0)
  assert.deepEqual(presses, [])
  await act(async () => root.render(React.createElement(FocusPressable, { onPress: () => presses.push('pressed') }, 'label')))
  await act(async () => one(root.container, 'Pressable').props.onPress())
  assert.equal(clicks, 1)
  assert.deepEqual(presses, ['pressed'])
})

test('a growing control sits in a frame that keeps its clearance unless told otherwise', async (t) => {
  const grown = await mount(t, { onPress() {}, scale: 1.05 })
  assert.equal(flatten(one(grown.container, 'FocusGrow').props.style).marginHorizontal, 8)
  const flush = await mount(t, { onPress() {}, scale: 1.05, clearance: 0 })
  assert.equal(flatten(one(flush.container, 'FocusGrow').props.style).marginHorizontal, undefined)
  const plain = await mount(t, { onPress() {} })
  assert.equal(all(plain.container, 'FocusGrow').length, 0)
})

test('a focused poster grows to its scale with a glow on Android TV, while Apple TV leaves the grow to the system parallax', async (t) => {
  const android = await mount(t, { onPress() {}, scale: 1.08, glowRadius: 8 })
  const grow = () => one(android.container, 'FocusGrow')
  assert.deepEqual([grow().props.scale, grow().props.glowRadius, grow().props.focused], [1.08, 8, false])
  assert.equal(one(android.container, 'Pressable').props.tvParallaxProperties, undefined)
  await act(async () => one(android.container, 'Pressable').props.onFocus())
  assert.equal(grow().props.focused, true)

  const apple = await mount(t, { onPress() {}, scale: 1.08, glowRadius: 8 }, 'ios')
  assert.deepEqual([one(apple.container, 'FocusGrow').props.scale, one(apple.container, 'FocusGrow').props.glowRadius], [1, undefined])
  const parallax = one(apple.container, 'Pressable').props.tvParallaxProperties
  assert.deepEqual([parallax.enabled, parallax.magnification, parallax.shiftDistanceX], [true, 1.08, 2])
})

test('under reduce motion the Apple TV parallax keeps the magnification and drops the shift', async (t) => {
  motionState.reduceMotion = true
  const apple = await mount(t, { onPress() {}, scale: 1.08 }, 'ios')
  const parallax = one(apple.container, 'Pressable').props.tvParallaxProperties
  assert.deepEqual([parallax.magnification, parallax.shiftDistanceX, parallax.shiftDistanceY], [1.08, 0, 0])
})
