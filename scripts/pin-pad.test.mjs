// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Starts the PIN pad over after every refused PIN, also when the refusal reads the same as the one before

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
test.mock.module('react-native', { exports: { View: 'View', Dimensions: { get: () => ({ width: 960, height: 540 }) }, Platform: { OS: 'android' }, StyleSheet: { create: (styles) => styles } } })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/theme.ts', { colors: {}, focus: {}, radius: {}, space: {} })
for (const [component, host] of [['Dialog', 'Dialog'], ['FocusButton', 'Button'], ['FocusPressable', 'Key'], ['Txt', 'Text']]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
const { default: PinPad } = await import('../src/components/PinPad.tsx')

test('a second wrong PIN clears the digits like the first one, so the right PIN goes through after it', async (t) => {
  const sent = []
  const root = createRoot()
  const render = (failed) => act(async () => root.render(React.createElement(PinPad, {
    title: 'Vera', message: failed ? 'Wrong PIN' : 'Enter the PIN', failed, busy: false, onSubmit: (pin) => sent.push(pin), onClose() {},
  })))
  t.after(async () => { await act(async () => root.unmount()) })
  await render(false)
  const press = (label) => act(async () => one(root.container, (node) => node.type === 'Key' && node.props.accessibilityLabel === label).props.onPress())
  const enter = async (pin) => {
    for (const digit of pin) await press(digit)
    await press('phone.shellSwitchProfileAction')
    await render(true)
  }
  const filled = () => all(one(root.container, (node) => node.props.accessibilityLabel === 'common.pin'), 'View').slice(1).filter((dot) => dot.props.style[1]).length
  await press('1')
  assert.equal(filled(), 1)
  await press('common.delete')
  for (const pin of ['111111', '2222', '3333']) {
    await enter(pin)
    assert.equal(filled(), 0, `${pin} leaves no digit behind`)
  }
  await enter('987654')
  assert.deepEqual(sent, ['111111', '2222', '3333', '987654'])
})
