// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Android TV edits in the field itself, while Apple TV draws the value and mounts the native field only for its full-screen keyboard

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const platform = { OS: 'android' }
test.mock.module('react-native', { exports: {
  Platform: platform,
  StyleSheet: { create: (styles) => styles },
  TextInput: 'TextInput',
} })
const mock = (path, exports) => test.mock.module(new URL(path, import.meta.url).href, { exports })
mock('../src/theme.ts', { colors: {}, inputBase: {}, space: {}, textStyles: { body: {} } })
mock('../src/components/FocusPressable.tsx', { default: 'Pressable' })
mock('../src/components/Txt.tsx', { default: 'Txt' })

const { default: FocusInput } = await import('../src/components/FocusInput.tsx')

async function mount(t, os, props) {
  platform.OS = os
  const root = createRoot()
  await act(async () => root.render(React.createElement(FocusInput, { value: '', onChangeText() {}, ...props })))
  t.after(async () => { await act(async () => root.unmount()) })
  return root.container
}

const drawn = (field) => one(field, 'Txt').props.children

test('a field that asks for focus on mount gets it on Android TV, and Apple TV mounts no native field', async (t) => {
  const android = await mount(t, 'android', { autoFocus: true })
  assert.equal(one(android, 'TextInput').props.autoFocus, true)
  assert.equal(all(android, 'Txt').length, 0)
  const apple = await mount(t, 'ios', { autoFocus: true })
  assert.equal(all(apple, 'TextInput').length, 0)
})

test('Select on Apple TV mounts the native field for the keyboard, and it is gone once the keyboard closes', async (t) => {
  const typed = []
  const apple = await mount(t, 'ios', { value: 'ab', onChangeText: (text) => typed.push(text), keyboardType: 'url' })
  await act(async () => one(apple, 'Pressable').props.onPress())
  const field = one(apple, 'TextInput')
  assert.deepEqual([field.props.autoFocus, field.props.value, field.props.keyboardType], [true, 'ab', 'url'])
  field.props.onChangeText('abc')
  assert.deepEqual(typed, ['abc'])
  await act(async () => field.props.onBlur())
  assert.equal(all(apple, 'TextInput').length, 0)
})

test('Apple TV draws the value, a star for each hidden character, and the placeholder of an empty field', async (t) => {
  assert.equal(drawn(await mount(t, 'ios', { value: 'matinee.example' })), 'matinee.example')
  assert.equal(drawn(await mount(t, 'ios', { value: 'secret', secureTextEntry: true })), '******')
  assert.equal(drawn(await mount(t, 'ios', { value: '', secureTextEntry: true, placeholder: 'PIN' })), 'PIN')
  assert.equal(drawn(await mount(t, 'ios', { value: '', placeholder: 'Search' })), 'Search')
})

test('the focused field carries its name and what was typed for the screen reader, and never a password', async (t) => {
  for (const os of ['android', 'ios']) {
    const named = one(await mount(t, os, { value: 'nas.local', accessibilityLabel: 'Server' }), 'Pressable').props
    assert.deepEqual([named.accessibilityLabel, named.accessibilityValue], ['Server', { text: 'nas.local' }], os)
    const search = one(await mount(t, os, { value: '', placeholder: 'Search' }), 'Pressable').props
    assert.deepEqual([search.accessibilityLabel, search.accessibilityValue], ['Search', undefined], os)
    const secret = one(await mount(t, os, { value: 'secret', accessibilityLabel: 'Password', secureTextEntry: true }), 'Pressable').props
    assert.deepEqual([secret.accessibilityLabel, secret.accessibilityValue], ['Password', undefined], os)
  }
})
