// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The shared TV motion keeps at most two pictures decoded, loops only the hero zoom and the pulse, and stands still under reduce motion

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let reduce = false
let repeats = 0
let timings = []
test.mock.module('react-native', { exports: { StyleSheet: { create: (styles) => styles, absoluteFill: {} } } })
test.mock.module('react-native-reanimated', { exports: {
  default: { View: 'AnimatedView', Image: 'AnimatedImage' },
  Easing: { out: (easing) => easing, inOut: (easing) => easing, cubic: () => 0, sin: () => 0 },
  useReducedMotion: () => reduce,
  useSharedValue: (value) => React.useRef({ value }).current,
  useAnimatedStyle: (style) => style(),
  withTiming: (to, _config, done) => {
    timings.push(to)
    done?.(true)
    return to
  },
  withRepeat: (animation) => {
    repeats++
    return animation
  },
  cancelAnimation() {},
} })
test.mock.module('react-native-worklets', { exports: { scheduleOnRN: (fn, ...args) => fn(...args) } })
test.mock.module(new URL('../src/theme.ts', import.meta.url).href, { exports: {
  colors: { glow: 'gold' },
  motion: { focus: 160, glow: 150, picture: 300, hero: 600, kenBurns: 14000, pulse: 1200, curtain: 700 },
} })

const { CrossFadeImage, Fade, Pulse, Slide } = await import('../src/components/motion.tsx')

async function mount(t, element) {
  repeats = 0
  timings = []
  const root = createRoot()
  await act(async () => root.render(element))
  t.after(async () => {
    await act(async () => root.unmount())
    reduce = false
  })
  return root
}

const pictures = (root) => all(root.container, 'AnimatedImage').map((image) => image.props.source.uri)

test('a new picture fades in over the old one, which goes once the new one shows', async (t) => {
  const root = await mount(t, React.createElement(CrossFadeImage, { uri: 'a.jpg', kenBurns: true }))
  assert.deepEqual(pictures(root), ['a.jpg'])
  await act(async () => one(root.container, 'AnimatedImage').props.onLoad())
  await act(async () => root.render(React.createElement(CrossFadeImage, { uri: 'b.jpg', kenBurns: true })))
  assert.deepEqual(pictures(root), ['a.jpg', 'b.jpg'])
  await act(async () => root.render(React.createElement(CrossFadeImage, { uri: 'c.jpg', kenBurns: true })))
  assert.deepEqual(pictures(root), ['b.jpg', 'c.jpg'], 'never more than the outgoing and the incoming picture')
  await act(async () => all(root.container, 'AnimatedImage')[1].props.onLoad())
  assert.deepEqual(pictures(root), ['c.jpg'])
})

test('the hero zoom loops only while motion is allowed', async (t) => {
  await mount(t, React.createElement(CrossFadeImage, { uri: 'a.jpg', kenBurns: true }))
  assert.equal(repeats, 1)
  reduce = true
  await mount(t, React.createElement(CrossFadeImage, { uri: 'a.jpg', kenBurns: true }))
  assert.equal(repeats, 0)
  reduce = false
  await mount(t, React.createElement(CrossFadeImage, { uri: 'a.jpg' }))
  assert.equal(repeats, 0, 'a picture without the zoom never loops')
})

test('the pulse holds full opacity under reduce motion', async (t) => {
  const moving = await mount(t, React.createElement(Pulse, null))
  assert.equal(repeats, 1)
  assert.equal(one(moving.container, 'AnimatedView').props.style[1].opacity, 0.55)
  reduce = true
  const still = await mount(t, React.createElement(Pulse, null))
  assert.equal(repeats, 0)
  assert.equal(one(still.container, 'AnimatedView').props.style[1].opacity, 1)
})

test('a slide reports its arrival, and at once without moving under reduce motion', async (t) => {
  const arrived = []
  await mount(t, React.createElement(Slide, { active: true, to: 480, onDone: () => arrived.push('moved') }))
  assert.deepEqual([arrived, timings], [['moved'], [480]])
  reduce = true
  await mount(t, React.createElement(Slide, { active: true, to: 480, onDone: () => arrived.push('still') }))
  assert.deepEqual([arrived, timings], [['moved', 'still'], []])
})

test('a fade reports that it has hidden, and only when it fades out', async (t) => {
  const hidden = []
  const root = await mount(t, React.createElement(Fade, { visible: true, onHidden: () => hidden.push('gone') }))
  assert.deepEqual(hidden, [])
  await act(async () => root.render(React.createElement(Fade, { visible: false, floor: 0.35, onHidden: () => hidden.push('gone') })))
  assert.deepEqual(hidden, ['gone'])
  assert.equal(timings.at(-1), 0.35)
})
