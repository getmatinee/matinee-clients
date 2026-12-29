// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for focus guides, which only Apple TV needs

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const platform = { OS: 'android' }
test.mock.module('react-native', { exports: { Platform: platform, View: 'View', TVFocusGuideView: 'Guide' } })

const { default: FocusRow } = await import('../src/components/FocusRow.tsx')

async function mount(t, os) {
  platform.OS = os
  const root = createRoot()
  const style = { flexDirection: 'row' }
  await act(async () => root.render(React.createElement(FocusRow, { style }, React.createElement('Button'))))
  t.after(async () => { await act(async () => root.unmount()) })
  return { tree: root.container, style }
}

test('a control row is a focus guide that remembers its control on Apple TV', async (t) => {
  const { tree, style } = await mount(t, 'ios')
  const guide = one(tree, 'Guide')
  assert.equal(guide.props.autoFocus, true)
  assert.equal(guide.props.style, style)
  assert.equal(all(guide, 'Button').length, 1)
  assert.equal(all(tree, 'View').length, 0)
})

test('a control row is a plain view on Android TV', async (t) => {
  const { tree, style } = await mount(t, 'android')
  const view = one(tree, 'View')
  assert.equal(view.props.style, style)
  assert.equal(all(view, 'Button').length, 1)
  assert.equal(all(tree, 'Guide').length, 0)
})
