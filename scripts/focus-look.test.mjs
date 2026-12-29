// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Focus looks the same everywhere, a full 3 dp gold ring on text fields too, the web's hover terracotta on a primary button and gold pills on the A to Z bar

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const platform = { OS: 'android' }
test.mock.module('react-native', { exports: {
  Platform: platform,
  Pressable: 'Pressable',
  TextInput: 'TextInput',
  View: 'View',
  StyleSheet: { create: (styles) => styles },
} })
test.mock.module(new URL('../src/lib/uiSound.ts', import.meta.url).href, { exports: { playUiSound() {} } })
test.mock.module(new URL('../src/components/Txt.tsx', import.meta.url).href, { exports: { default: 'Txt' } })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
test.mock.module(new URL('../src/i18n.ts', import.meta.url).href, { exports: { t: (key) => key } })
mockMotion(test)

const { default: FocusInput } = await import('../src/components/FocusInput.tsx')
const { default: FocusButton } = await import('../src/components/FocusButton.tsx')
const { default: AlphabetBar } = await import('../src/components/AlphabetBar.tsx')
const { colors, focus } = await import('../src/theme.ts')
const flatten = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean))

for (const os of ['android', 'ios']) {
  test(`a focused field on ${os === 'ios' ? 'Apple TV' : 'Android TV'} draws the full focus ring`, async (t) => {
    platform.OS = os
    const root = createRoot()
    await act(async () => root.render(React.createElement(FocusInput, { value: '', onChangeText() {} })))
    t.after(async () => {
      await act(async () => root.unmount())
      platform.OS = 'android'
    })
    const field = () => flatten(one(root.container, 'Pressable').props.style)
    assert.equal(field().borderWidth, focus.borderWidth)
    assert.equal(field().borderColor, 'transparent')
    await act(async () => one(root.container, 'Pressable').props.onFocus())
    assert.deepEqual([field().borderWidth, field().borderColor], [focus.borderWidth, colors.primaryLight])
  })
}

test('a focused primary button lightens to the web hover terracotta and a secondary one keeps its surface', async (t) => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(React.Fragment, null,
    React.createElement(FocusButton, { label: 'Play', primary: true, onPress() {} }),
    React.createElement(FocusButton, { label: 'Later', onPress() {} }))))
  t.after(async () => { await act(async () => root.unmount()) })
  const [play, later] = root.container.queryAll((node) => node.type === 'Pressable')
  assert.equal(flatten(play.props.style).backgroundColor, colors.primary)
  await act(async () => play.props.onFocus())
  await act(async () => later.props.onFocus())
  const [focusedPlay, focusedLater] = root.container.queryAll((node) => node.type === 'Pressable')
  assert.deepEqual([flatten(focusedPlay.props.style).backgroundColor, colors.primaryHover], ['#ce7a3a', '#ce7a3a'])
  assert.equal(flatten(focusedLater.props.style).backgroundColor, colors.surface)
})

test('a focused letter of the A to Z bar becomes a gold pill with dark text', async (t) => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(AlphabetBar, { availableLetters: new Set(['A']), onJump() {} })))
  t.after(async () => { await act(async () => root.unmount()) })
  const letter = () => root.container.queryAll((node) => node.type === 'Pressable')[0]
  await act(async () => letter().props.onFocus())
  assert.equal(flatten(letter().props.style).backgroundColor, colors.primaryLight)
  assert.equal(one(letter(), 'Txt').props.color, 'textOnAccent')
})
