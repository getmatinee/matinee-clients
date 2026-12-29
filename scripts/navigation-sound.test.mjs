// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// TV controls leave directional sounds to Android and emit one gated button click

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { mockMotion } from './motion-mock.mjs'
import { all } from './host-tree.mjs'
import ts from 'typescript'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let clicks = 0
let enabled = true
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, Pressable: 'Pressable', View: 'View', StyleSheet: { create: (styles) => styles },
  Animated: {},
  TurboModuleRegistry: { get: () => ({ playTouchSound: () => { clicks++ } }) },
} })
const mock = (path, exports) => test.mock.module(new URL(path, import.meta.url).href, { exports })
mock('../src/appSettings.ts', { getCachedTVSettings: () => ({ uiSounds: enabled }) })
mock('../src/theme.ts', { colors: {}, focus: {}, radius: {}, space: {} })
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/components/Txt.tsx', { default: 'Text' })
mockMotion(test)

const { default: AlphabetBar } = await import('../src/components/AlphabetBar.tsx')
const { setUiSoundsSuppressed } = await import('../src/lib/uiSound.ts')

test('A-Z focus does not layer app clicks over native navigation', async (t) => {
  const calls = []
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  clicks = 0
  const root = createRoot()
  await act(async () => root.render(React.createElement(AlphabetBar, { availableLetters: new Set(['A', 'B']), onJump: (letter) => calls.push(letter) })))
  t.after(async () => { await act(async () => root.unmount()); enabled = true; setUiSoundsSuppressed(false) })
  const controls = all(root.container, 'Pressable')
  const a = controls.find((item) => item.props.accessibilityLabel.endsWith(' A'))
  const b = controls.find((item) => item.props.accessibilityLabel.endsWith(' B'))
  await act(async () => {
    a.props.onFocus()
    a.props.onFocus()
    a.props.onBlur()
    b.props.onFocus()
  })
  assert.equal(clicks, 0)
  assert.equal(b.props.android_disableSound, true)
  await act(async () => b.props.onPress())
  assert.equal(clicks, 1)
  assert.deepEqual(calls, ['B'])
  enabled = false
  now += 100
  await act(async () => b.props.onPress())
  assert.equal(clicks, 1)
  enabled = true
  setUiSoundsSuppressed(true)
  now += 100
  await act(async () => b.props.onPress())
  assert.equal(clicks, 1)
  assert.deepEqual(calls, ['B', 'B', 'B'])
  assert.equal(controls.find((item) => item.props.accessibilityLabel.endsWith(' C')).props.disabled, true)
})

test('all TV pressables disable the untracked React Native click', () => {
  const root = new URL('../src/', import.meta.url)
  const failures = []
  for (const path of readdirSync(root, { recursive: true }).filter((path) => path.endsWith('.tsx') && !path.startsWith('phone/'))) {
    const file = ts.createSourceFile(path, readFileSync(new URL(path, root), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const visit = (node) => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(file) === 'Pressable') {
        const setting = node.attributes.properties.find((prop) => ts.isJsxAttribute(prop) && prop.name.text === 'android_disableSound')
        if (!setting || (setting.initializer && setting.initializer.getText(file) !== '{true}')) failures.push(path)
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  assert.deepEqual(failures, [], `automatic click still enabled under ${fileURLToPath(root)}`)
})

// The players keep the interface quiet, so a press there has no click to give
const PLAYER_SCREENS = ['screens/PlayerScreen.tsx', 'screens/MusicPlayerScreen.tsx']
const PLAYER_ONLY = /^components\/(player|music)\//

test('every focusable shares the focus hook and every press clicks through the gate', () => {
  const root = new URL('../src/', import.meta.url)
  const focusOutsideHook = []
  const silentPress = []
  const playerOnlyElsewhere = []
  for (const path of readdirSync(root, { recursive: true }).filter((path) => path.endsWith('.tsx') && !path.startsWith('phone/'))) {
    const source = readFileSync(new URL(path, root), 'utf8')
    const silentRoute = PLAYER_SCREENS.includes(path) || PLAYER_ONLY.test(path)
    if (!silentRoute && /from '[./]+(components\/)?(player|music)[/]/.test(source)) playerOnlyElsewhere.push(path)
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    let focusable = false
    let pressable = false
    const visit = (node) => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(file) === 'Pressable') {
        const names = node.attributes.properties.filter(ts.isJsxAttribute).map((prop) => prop.name.text)
        if (names.includes('onFocus')) focusable = true
        if (names.includes('onPress')) pressable = true
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
    if (focusable && !/\buseFocusState\(/.test(source)) focusOutsideHook.push(path)
    if (pressable && !silentRoute && !/\bplayUiSound\(/.test(source)) silentPress.push(path)
  }
  assert.deepEqual(focusOutsideHook, [], 'focus state kept outside useFocusState')
  assert.deepEqual(silentPress, [], 'a press that skips the gated click')
  assert.deepEqual(playerOnlyElsewhere, [], 'a player component used outside the silent player screens')
})
