// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the play button of the film and series pages on the phone

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, options) => test.mock.module(new URL(name, import.meta.url).href, options)
test.mock.module('react-native', { exports: { View: 'View', StyleSheet: { create: (styles) => styles } } })
mock('../src/i18n.ts', { exports: { t: (key, params) => `${key} ${params?.minutes ?? ''}`.trim() } })
mock('../src/phone/theme.ts', { exports: { space: {} } })
for (const [component, host] of [['Button', 'Button'], ['ProgressBar', 'Bar'], ['Txt', 'Text']]) {
  mock(`../src/phone/components/${component}.tsx`, { exports: { default: host } })
}
const { default: ResumeButton } = await import('../src/phone/components/video/ResumeButton.tsx')

async function shown(t, props) {
  const root = createRoot()
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => root.render(React.createElement(ResumeButton, { label: 'Resume', onPress() {}, ...props })))
  return {
    bars: all(root.container, 'Bar').map((bar) => bar.props.value),
    texts: all(root.container, 'Text').map((text) => text.children.join('')),
  }
}

test('a title that was never started has no line below its button', async (t) => {
  assert.deepEqual(await shown(t, { progress: 0, remainingSeconds: 5400 }), { bars: [], texts: [] })
})

test('a started title shows its played share and the time left, never less than a minute', async (t) => {
  assert.deepEqual(await shown(t, { progress: 45, remainingSeconds: 4680 }), { bars: [0.45], texts: ['detailCommon.remaining 78'] })
  assert.deepEqual(await shown(t, { progress: 99, remainingSeconds: 12 }), { bars: [0.99], texts: ['detailCommon.remaining 1'] })
})

test('a file of unknown length claims no time left', async (t) => {
  assert.deepEqual(await shown(t, { progress: 45 }), { bars: [0.45], texts: [] })
})
