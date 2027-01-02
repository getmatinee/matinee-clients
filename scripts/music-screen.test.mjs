// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps a focused view on the music screen while it is faded or under a sheet, since Android hands keys to nothing else

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let sendKey = () => {}
test.mock.module('react-native', { exports: {
  View: 'View', Image: 'Image', ActivityIndicator: 'Loading', TVFocusGuideView: 'Guide', Platform: { OS: 'android' },
  Dimensions: { get: () => ({ width: 960, height: 540 }) }, StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  useWindowDimensions: () => ({ width: 960, height: 540 }),
} })
mock('../src/api.ts', { assetUrl: () => undefined, getFavoriteTrackIds: async () => [], addFavoriteTrack: async () => {}, removeFavoriteTrack: async () => {} })
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/theme.ts', { colors: {}, radius: {}, space: {} })
mock('../src/layout.ts', { pagePadding: 24 })
mock('../src/hooks/useBackHandler.ts', { useBackHandler() {} })
mock('../src/hooks/useLyrics.ts', { useLyrics: () => ({ lyrics: '', loading: false }) })
mock('../src/hooks/useRemoteEvents.ts', { useRemoteEvents: (handler) => { sendKey = handler } })
let session
mock('../src/components/MusicSession.tsx', { useMusicSession: () => session })
mockMotion(test)
for (const [component, host] of [
  ['FocusButton', 'Button'], ['FocusPressable', 'Pressable'], ['FocusRow', 'Row'], ['IconButton', 'IconButton'], ['Picture', 'Picture'], ['Txt', 'Text'],
  ['player/SeekBar', 'SeekBar'], ['player/PlaylistMenu', 'PlaylistMenu'], ['music/LyricsPanel', 'Lyrics'], ['music/QueuePanel', 'Queue'], ['music/SleepMenu', 'SleepMenu'],
]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
const { default: MusicPlayerScreen } = await import('../src/screens/MusicPlayerScreen.tsx')

const IDLE_MS = 15000

async function mount(t, state = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const track = { mediaFileId: 'song', title: 'Song', album: 'Album', mediaType: 'music' }
  session = {
    track, queue: [track], index: 0, paused: false, position: 0, duration: 300, buffering: false, error: '', adminStopped: false,
    rate: 1, streaming: true, shuffle: false, repeat: 'off', sleepTimer: null, seek() {}, stop() {}, ...state,
  }
  const root = createRoot()
  const render = (next = {}) => {
    session = { ...session, ...next }
    return act(async () => root.render(React.createElement(MusicPlayerScreen, { onExit() {} })))
  }
  await render()
  t.after(async () => { await act(async () => root.unmount()) })
  const button = (label) => one(root.container, (node) => node.type === 'IconButton' && node.props.accessibilityLabel === label)
  return {
    root, render, button,
    page: () => one(root.container, 'Guide'),
    awake: () => one(root.container, 'SeekBar').props.focusable,
    focusable: () => all(root.container, (node) => node.props.focusable === true && node.type !== 'Guide').map((node) => [node.type, node.props.hasTVPreferredFocus]),
    tick: (ms) => act(async () => t.mock.timers.tick(ms)),
    key: (eventType) => act(async () => sendKey({ eventType, eventKeyAction: 1 })),
    press: (label) => act(async () => button(label).props.onPress()),
  }
}

test('the faded screen holds the focus itself, and gives it back to the controls once a key wakes it', async (t) => {
  const music = await mount(t)
  assert.equal(music.focusable().some(([type]) => type === 'View'), false)
  await music.tick(IDLE_MS)
  assert.equal(music.awake(), false)
  assert.deepEqual(music.focusable(), [['View', true]])
  await music.key('select')
  assert.equal(music.awake(), true)
  assert.equal(music.focusable().some(([type]) => type === 'View'), false)
  assert.equal(music.button('common.pause').props.hasTVPreferredFocus, true)
})

test('an error on the faded screen keeps the focus on Retry', async (t) => {
  const music = await mount(t)
  await music.tick(IDLE_MS)
  await music.render({ error: 'Playback error' })
  assert.deepEqual(music.focusable(), [])
  assert.equal(one(music.root.container, 'Button').props.hasTVPreferredFocus, true)
})

for (const [label, menu] of [['player.addToPlaylist', 'PlaylistMenu'], ['player.sleepTimer', 'SleepMenu']]) {
  test(`${menu} takes the page out of the focus search, holds the fade off and gives the focus back to its button`, async (t) => {
    const music = await mount(t)
    assert.equal(music.page().props.focusable, true)
    await music.press(label)
    assert.equal(music.page().props.focusable, false)
    assert.equal(all(music.page(), menu).length, 0)
    await music.tick(2 * IDLE_MS)
    assert.equal(music.awake(), true, 'the screen stays up under a sheet')
    assert.equal(music.button(label).props.hasTVPreferredFocus, false)
    await act(async () => one(music.root.container, menu).props.onClose())
    assert.deepEqual([music.page().props.focusable, music.button(label).props.hasTVPreferredFocus], [true, true])
    await music.tick(IDLE_MS - 1)
    assert.equal(music.awake(), true)
    await music.tick(1)
    assert.equal(music.awake(), false, 'the wait starts over once the sheet closes')
  })
}

test('the playlist sheet stays with the song it was opened for when the next one starts', async (t) => {
  const music = await mount(t)
  await music.press('player.addToPlaylist')
  assert.equal(one(music.root.container, 'PlaylistMenu').props.mediaFileId, 'song')
  await music.render({ track: { mediaFileId: 'next', title: 'Next', album: 'Album', mediaType: 'music' } })
  assert.equal(one(music.root.container, 'PlaylistMenu').props.mediaFileId, 'song')
})

test('every control of the music screen has a name for the screen reader', async (t) => {
  const music = await mount(t)
  const labels = all(music.root.container, 'IconButton').map((node) => node.props.accessibilityLabel)
  assert.equal(labels.includes(undefined), false, labels.join())
  assert.ok(labels.includes('player.previousTrack') && labels.includes('player.nextTrack'))
})
