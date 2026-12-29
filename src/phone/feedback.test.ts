// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for where toasts show

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import React, { act } from 'react'
import { createRoot, type Root } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const announced: string[] = []
Object.assign(globalThis, { announced })

const stubs: Record<string, string> = {
  'react-native': 'export const Platform={OS:"android"};export const AccessibilityInfo={announceForAccessibility:(m)=>globalThis.announced.push(m)};export const Alert={};export const Animated={};export const StyleSheet={create:(s)=>s,hairlineWidth:1}',
  '../i18n': 'export const t=(k)=>k',
}

registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(specifier, context)
  },
})

const { footChromeOf, showToast, toastBottom, useShownToast } = await import('./feedback.tsx')
const reactNative = await import('react-native') as unknown as { Platform: { OS: string } }

type Shown = { message: string; kind: string } | null

function host(seen: { value: Shown }) {
  return function Probe() {
    seen.value = useShownToast()
    return null
  }
}

// Read through a call, since an assertion on the box would narrow it for the rest of the test
const now = (seen: { value: Shown }): Shown => seen.value

async function mount(seen: { value: Shown }): Promise<Root> {
  const root = createRoot()
  await act(async () => root.render(React.createElement(host(seen))))
  return root
}

test('a toast fired while a sheet is open shows in the sheet and not under it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const app = { value: null as Shown }
  const sheet = { value: null as Shown }
  const appRoot = await mount(app)
  const sheetRoot = await mount(sheet)
  t.after(async () => { await act(async () => appRoot.unmount()) })
  await act(async () => showToast('Added to "Road trip"'))
  assert.equal(now(sheet)?.message, 'Added to "Road trip"')
  assert.equal(now(app), null)
  await act(async () => sheetRoot.unmount())
  assert.equal(now(app)?.message, 'Added to "Road trip"')
  await act(async () => t.mock.timers.tick(3000))
  assert.equal(now(app), null)
})

test('an error stays longer than a notice', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const app = { value: null as Shown }
  const root = await mount(app)
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => showToast('Could not save', 'error'))
  await act(async () => t.mock.timers.tick(4000))
  assert.equal(now(app)?.kind, 'error')
  await act(async () => t.mock.timers.tick(1000))
  assert.equal(now(app), null)
})

test('iOS hears every toast, Android reads it from the live region', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  announced.length = 0
  showToast('Saved')
  assert.deepEqual(announced, [])
  reactNative.Platform.OS = 'ios'
  t.after(() => { reactNative.Platform.OS = 'android' })
  showToast('Saved')
  assert.deepEqual(announced, ['Saved'])
})

test('a toast clears the tab bar and the music bar on every page of a tab, and neither above the tabs', () => {
  const cases: [string, string | undefined, number, number][] = [
    ['a tab or one of its pages with the music bar', 'Tabs', 62, 34 + 49 + 62 + 8],
    ['before the first navigation state', undefined, 0, 34 + 49 + 8],
    ['the video player', 'Player', 62, 34 + 8],
    ['the full music player', 'NowPlaying', 62, 34 + 8],
  ]
  for (const [name, route, miniPlayer, expected] of cases) {
    assert.equal(toastBottom({ chrome: footChromeOf(route), inset: 34, keyboard: 0, miniPlayer }), expected, name)
  }
  assert.equal(toastBottom({ chrome: 'bare', inset: 34, keyboard: 300, miniPlayer: 0 }), 308, 'an open keyboard lifts it')
})
