// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps the focus inside the "Add to list" sheet whatever its lists answer, and creates one list per press

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
test.mock.module('react-native', { exports: { View: 'View', ActivityIndicator: 'Loading', StyleSheet: { create: (styles) => styles } } })
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/theme.ts', { colors: {}, space: {} })
mock('../src/hooks/useBackHandler.ts', { useBackHandler() {} })
mock('../src/components/SideSheet.tsx', {
  default: ({ children, extra }) => React.createElement('Sheet', null, children, extra),
  SheetList: 'List', sheetStyles: {},
})
for (const [component, host] of [['Dialog', 'Dialog'], ['FocusButton', 'Button'], ['FocusInput', 'Input'], ['MenuRow', 'Entry'], ['Txt', 'Text']]) {
  mock(`../src/components/${component}.tsx`, { default: ({ children, actions, ...props }) => React.createElement(host, props, children, actions) })
}
const { default: MembershipSheet } = await import('../src/components/MembershipSheet.tsx')

const films = { id: 'films', name: 'Films', contains: false }
const shows = { id: 'shows', name: 'Shows', contains: false }

async function open(t, { create = async (name) => ({ id: name, name, contains: true }) } = {}) {
  t.mock.timers.reset()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let answer
  const loaded = new Promise((resolve, reject) => { answer = { resolve, reject } })
  const root = createRoot()
  await act(async () => root.render(React.createElement(MembershipSheet, {
    heading: 'Add to list', emptyText: 'No lists yet', newLabel: 'New list', loadError: 'Could not load', load: () => loaded,
    toggle: async () => {}, create, onClose() {},
  })))
  t.after(async () => { await act(async () => root.unmount()) })
  const button = (label) => one(root.container, (node) => node.type === 'Button' && node.props.label === label)
  const sheet = {
    row: (label) => one(root.container, (node) => node.type === 'Entry' && node.props.label === label),
    preferred: () => all(root.container, (node) => node.type === 'Entry' && node.props.hasTVPreferredFocus).map((node) => node.props.label),
    rows: () => all(root.container, 'Entry').map((node) => node.props.label),
    dialog: () => all(root.container, 'Dialog'),
    texts: (node) => all(node, 'Text').map((text) => text.children.join('')),
    answer: (lists) => act(async () => answer.resolve(lists)),
    refuse: () => act(async () => answer.reject(new Error('offline'))),
    settle: () => act(async () => t.mock.timers.tick(400)),
    press: (label) => act(async () => sheet.row(label).props.onPress()),
    pressButton: (label) => act(async () => button(label).props.onPress()),
    type: (name) => act(async () => one(root.container, 'Input').props.onChangeText(name)),
  }
  return sheet
}

test('the first list takes the focus once the lists are in', async (t) => {
  const sheet = await open(t)
  assert.deepEqual(sheet.preferred(), [])
  await sheet.answer([films, shows])
  assert.deepEqual(sheet.preferred(), ['Films'])
})

test('without a list to stand on, New takes the focus', async (t) => {
  const empty = await open(t)
  await empty.answer([])
  assert.deepEqual(empty.preferred(), ['New list'])
  const failed = await open(t)
  await failed.refuse()
  assert.deepEqual(failed.preferred(), ['New list'])
})

test('lists that load late leave a viewer in the footer alone', async (t) => {
  for (const answer of [(sheet) => sheet.answer([films]), (sheet) => sheet.answer([]), (sheet) => sheet.refuse()]) {
    const sheet = await open(t)
    await act(async () => sheet.row('common.cancel').props.onFocus())
    await answer(sheet)
    assert.deepEqual(sheet.preferred(), [])
  }
})

test('the New dialog hands the focus back to New however it closes', async (t) => {
  const sheet = await open(t)
  await sheet.answer([films])
  for (const close of [() => sheet.pressButton('common.cancel'), () => act(async () => sheet.dialog()[0].props.onBack())]) {
    await sheet.press('New list')
    await sheet.settle()
    assert.equal(sheet.row('New list').props.hasTVPreferredFocus, false)
    await close()
    assert.equal(sheet.dialog().length, 0)
    assert.equal(sheet.row('New list').props.hasTVPreferredFocus, true)
  }
  await sheet.press('New list')
  await sheet.settle()
  await sheet.type('Later')
  await sheet.pressButton('common.create')
  assert.equal(sheet.dialog().length, 0)
  assert.equal(sheet.row('New list').props.hasTVPreferredFocus, true)
})

test('the first list of an account does not take the focus from New', async (t) => {
  const sheet = await open(t)
  await sheet.answer([])
  await sheet.press('New list')
  await sheet.settle()
  await sheet.type('Later')
  await sheet.pressButton('common.create')
  assert.deepEqual(sheet.preferred(), ['New list'])
})

test('two presses on Create make one list', async (t) => {
  const asked = []
  let finish
  const sheet = await open(t, { create: (name) => {
    asked.push(name)
    return new Promise((resolve) => { finish = () => resolve({ id: 'later', name, contains: true }) })
  } })
  await sheet.answer([films])
  await sheet.press('New list')
  await sheet.type('Later')
  await sheet.pressButton('common.create')
  await sheet.pressButton('common.create')
  assert.deepEqual(asked, ['Later'])
  await act(async () => finish())
  assert.deepEqual(sheet.rows(), ['Films', 'Later', 'New list', 'common.cancel'])
})

test('a list that could not be created says so in the dialog, and a cancelled one leaves the focus where the viewer went', async (t) => {
  let answer
  const sheet = await open(t, { create: () => new Promise((resolve, reject) => { answer = { resolve, reject } }) })
  await sheet.answer([films])
  await sheet.press('New list')
  await sheet.type('Later')
  await sheet.pressButton('common.create')
  await act(async () => answer.reject(new Error('refused')))
  assert.ok(sheet.texts(sheet.dialog()[0]).includes('common.changeSaveFailed'))
  await sheet.pressButton('common.create')
  assert.equal(sheet.texts(sheet.dialog()[0]).includes('common.changeSaveFailed'), false)
  await sheet.pressButton('common.cancel')
  await sheet.settle()
  await act(async () => answer.resolve({ id: 'later', name: 'Later', contains: true }))
  assert.deepEqual(sheet.rows(), ['Films', 'Later', 'New list', 'common.cancel'])
  assert.equal(sheet.row('New list').props.hasTVPreferredFocus, false)
})
