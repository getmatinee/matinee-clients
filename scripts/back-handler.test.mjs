// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the Back key on Android TV and the menu key on Apple TV

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const platform = { OS: 'ios' }
let calls = []
const handlers = new Set()

test.mock.module('react-native', { exports: {
  Platform: platform,
  BackHandler: { addEventListener: (_event, handler) => {
    handlers.add(handler)
    return { remove: () => handlers.delete(handler) }
  } },
  TVEventControl: { enableTVMenuKey: () => calls.push('on'), disableTVMenuKey: () => calls.push('off') },
} })

const { pageLeft, pageShown, tooSoonToLeave, useBackHandler } = await import('../src/hooks/useBackHandler.ts')
const atLoad = { ios: calls }
platform.OS = 'android'
calls = []
await import('../src/hooks/useBackHandler.ts?android')
atLoad.android = calls
function Taker({ takes }) {
  useBackHandler(() => takes !== false, takes)
  return null
}
const taker = (key, takes) => React.createElement(Taker, { key, takes })

async function mount(t, os) {
  platform.OS = os
  calls = []
  const root = createRoot()
  const show = (...children) => act(async () => root.render(React.createElement(React.Fragment, null, ...children)))
  t.after(async () => { await act(async () => root.unmount()); assert.equal(handlers.size, 0) })
  return show
}

test('a bundle that starts with no taker turns off a menu key left on before a reload', () => {
  assert.deepEqual(atLoad, { ios: ['off'], android: [] })
})

test('the menu key is on exactly while a mounted handler takes Back', async (t) => {
  const show = await mount(t, 'ios')
  await show(taker('root', false))
  assert.deepEqual(calls, [])
  await show(taker('root', true))
  assert.deepEqual(calls, ['on'])
  await show(taker('root', true), taker('sheet'))
  await show(taker('sheet'))
  assert.deepEqual(calls, ['on'])
  await show(taker('root', false))
  assert.deepEqual(calls, ['on', 'off'])
})

test('swapping one taker for another leaves the menu key on', async (t) => {
  const show = await mount(t, 'ios')
  await show(taker('detail'))
  await show(taker('player'))
  assert.equal(calls.at(-1), 'on')
  await show()
  assert.equal(calls.at(-1), 'off')
})

test('a handler that passes still receives the press', async (t) => {
  const show = await mount(t, 'ios')
  await show(taker('root', false))
  assert.equal(handlers.size, 1)
  assert.equal([...handlers][0](), false)
})

test('Android TV never touches the menu key', async (t) => {
  const show = await mount(t, 'android')
  await show(taker('root'), taker('sheet'))
  await show()
  assert.deepEqual(calls, [])
})

test('a second press made while the first one changes the page reaches no handler', async (t) => {
  const show = await mount(t, 'android')
  const presses = []
  const Page = () => { useBackHandler((pressedAt) => { presses.push(pressedAt); return true }); return null }
  await show(React.createElement(Page, { key: 'page' }))
  const press = (timeStamp) => [...handlers][0]({ timeStamp })
  const wait = () => new Promise((resolve) => setTimeout(resolve, 5))
  const first = performance.now()
  assert.equal(press(first), true)
  pageLeft()
  await wait()
  const second = performance.now()
  assert.equal(press(second), true)
  await wait()
  pageShown()
  assert.equal(press(second), true)
  assert.deepEqual(presses, [first])
  await wait()
  const third = performance.now()
  press(third)
  assert.deepEqual(presses, [first, third])
  assert.equal(tooSoonToLeave(third), true)
  assert.equal(tooSoonToLeave(third + 600), false)
})
