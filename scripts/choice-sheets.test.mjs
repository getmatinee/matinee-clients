// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Opens the track and language sheets on the choice in use, so OK pressed by reflex changes nothing

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
test.mock.module('react-native', { exports: { View: 'View', ActivityIndicator: 'Loading', Dimensions: { get: () => ({ width: 960, height: 540 }) }, Platform: { OS: 'android' }, StyleSheet: { create: (styles) => styles } } })
let requests = []
mock('../src/api.ts', { getMediaLanguages: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) })
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/theme.ts', { colors: {}, space: {} })
mock('../src/trackLanguage.ts', { languageName: (code) => code })
mock('../src/hooks/useBackHandler.ts', { useBackHandler() {} })
mock('../src/components/SideSheet.tsx', { default: 'Sheet', SheetList: 'List', MenuTab: 'Tab', sheetStyles: {} })
mock('../src/components/MenuRow.tsx', { default: 'Entry' })
mock('../src/components/Txt.tsx', { default: 'Text' })
const { default: TrackMenu } = await import('../src/components/player/TrackMenu.tsx')
const { default: LanguagePicker } = await import('../src/components/LanguagePicker.tsx')

async function mount(t, element) {
  const root = createRoot()
  const render = (next) => act(async () => root.render(next))
  await render(element)
  t.after(async () => { await act(async () => root.unmount()) })
  return {
    root, render,
    row: (label) => one(root.container, (node) => node.type === 'Entry' && node.props.label === label),
    preferred: () => all(root.container, (node) => node.type === 'Entry' && node.props.hasTVPreferredFocus).map((node) => node.props.label),
    ticked: () => all(root.container, (node) => node.type === 'Entry' && node.props.active).map((node) => node.props.label),
  }
}

const tracks = [{ key: 'de', label: 'German' }, { key: 'en', label: 'English' }]
const trackMenu = (props) => React.createElement(TrackMenu, {
  quality: 'original', serverHeight: 2160, trackHeight: null, playingHeight: null, directPlay: true, audioOptions: tracks, selectedAudioKey: 'de',
  textOptions: tracks, selectedTextKey: '', timing: null, subtitleOffsetMs: 0, autoplay: true, onClose() {}, ...props,
})

test('each section of the track sheet starts on its choice in use, and on its first row when the choice is not in the list', async (t) => {
  const cases = [
    [{ initialSection: 'audio', selectedAudioKey: 'en' }, 'English'],
    [{ initialSection: 'audio', selectedAudioKey: 'gone' }, 'German'],
    [{ initialSection: 'subtitles', selectedTextKey: 'en' }, 'English'],
    [{ initialSection: 'subtitles', selectedTextKey: '' }, 'player.subtitlesOff'],
    [{ initialSection: 'subtitles', selectedTextKey: 'gone' }, 'player.subtitlesOff'],
    [{ initialSection: 'quality', quality: '720p' }, '720p'],
    [{ initialSection: 'quality', quality: 'original' }, 'quality.original'],
    [{ initialSection: 'quality', quality: '1080p', serverHeight: 720 }, 'quality.original'],
  ]
  for (const [props, expected] of cases) {
    const sheet = await mount(t, trackMenu(props))
    assert.deepEqual(sheet.preferred(), [expected], JSON.stringify(props))
  }
})

const picker = (props) => React.createElement(LanguagePicker, { kind: 'audio', selected: 'fr', onSelect() {}, onClose() {}, ...props })
const answer = { audio: [{ language: 'de', count: 9 }, { language: 'fr', count: 4 }], subtitle: [{ language: 'fr', count: 2 }] }

test('the language sheet starts on Cancel until the language in use has loaded, and then on that language', async (t) => {
  requests = []
  const sheet = await mount(t, picker())
  assert.deepEqual(sheet.preferred(), ['common.cancel'])
  await act(async () => requests[0].resolve(answer))
  assert.deepEqual(sheet.preferred(), ['fr (4)'])
})

test('a language that loads late leaves a viewer in the list alone', async (t) => {
  requests = []
  const sheet = await mount(t, picker())
  await act(async () => sheet.row('common.originalLanguage').props.onFocus())
  await act(async () => requests[0].resolve(answer))
  assert.deepEqual(sheet.preferred(), [])
  assert.deepEqual(sheet.ticked(), ['fr (4)'])
})

test('a choice that needs no list takes the focus at once', async (t) => {
  const cases = [
    [{ selected: '' }, 'lang.auto'],
    [{ selected: 'original' }, 'common.originalLanguage'],
    [{ kind: 'subtitle', selected: '' }, 'player.subtitlesOff'],
    [{ variant: 'library', selected: '' }, 'userSettings.libraryInherit'],
    [{ variant: 'library', selected: 'inherit' }, 'userSettings.libraryInherit'],
    [{ variant: 'library', kind: 'subtitle', selected: 'inherit' }, 'userSettings.libraryInherit'],
    [{ variant: 'library', kind: 'subtitle', selected: '' }, 'player.subtitlesOff'],
  ]
  for (const [props, expected] of cases) {
    const sheet = await mount(t, picker(props))
    assert.deepEqual([sheet.preferred(), sheet.ticked()], [[expected], [expected]], JSON.stringify(props))
  }
})

test('while the caller still loads the choice no row is ticked and Cancel holds the focus', async (t) => {
  requests = []
  const sheet = await mount(t, picker({ variant: 'library', selected: null }))
  assert.deepEqual([sheet.preferred(), sheet.ticked()], [['common.cancel'], []])
  await act(async () => requests[0].resolve(answer))
  assert.deepEqual(sheet.preferred(), ['common.cancel'])
  await sheet.render(picker({ variant: 'library', selected: 'de' }))
  assert.deepEqual([sheet.preferred(), sheet.ticked()], [['de (9)'], ['de (9)']])
})

test('Retry goes back to Cancel and then to the language in use', async (t) => {
  requests = []
  const sheet = await mount(t, picker())
  await act(async () => requests[0].reject(new Error('offline')))
  assert.deepEqual(sheet.preferred(), [])
  await act(async () => sheet.row('common.originalLanguage').props.onFocus())
  await act(async () => sheet.row('common.retry').props.onPress())
  assert.deepEqual(sheet.preferred(), ['common.cancel'])
  await act(async () => requests[1].resolve(answer))
  assert.deepEqual(sheet.preferred(), ['fr (4)'])
})

test('an answer for the audio languages that comes after the sheet moved on to subtitles is dropped', async (t) => {
  requests = []
  const sheet = await mount(t, picker())
  await sheet.render(picker({ kind: 'subtitle' }))
  await act(async () => requests[1].resolve(answer))
  await act(async () => requests[0].resolve(answer))
  assert.deepEqual(all(sheet.root.container, 'Entry').map((node) => node.props.label), ['player.subtitlesOff', 'fr (2)', 'common.cancel'])
})
