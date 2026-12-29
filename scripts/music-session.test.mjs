// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for repeat, shuffle and the sleep timer on the TV

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
mock('../src/connectivity.ts', { onServerRecovered: () => () => {} })
let settings = { audiobookRate: 1, volumeLeveling: false, repeatMode: 'off' }
let started = []
let stopped = []
let refused = null
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, TVEventControl: {},
  TVEventHandler: { addListener: () => ({ remove() {} }) },
} })
test.mock.module('react-native-video', { exports: { default: ({ ref, ...props }) => {
  React.useImperativeHandle(ref, () => ({ seek() {} }))
  return React.createElement('Video', props)
} } })
mock('../src/api.ts', {
  startStream: async (fileId) => {
    if (refused) throw refused
    started.push(fileId)
    return { sessionId: `session-${started.length}`, url: `http://fixture/${fileId}`, hls: false }
  },
  stopStream(id) { if (id) stopped.push(id) },
})
mock('../src/appSettings.ts', {
  getCachedTVSettings: () => settings,
  PLAYBACK_RATES: [1],
  updateTVSettings: async (patch) => { settings = { ...settings, ...patch } },
})
mock('../src/usePlaybackReporting.ts', { usePlaybackReporting: () => ({ report() {} }) })
mock('../src/i18n.ts', { t: (key) => key })
const { MusicSessionProvider, useMusicSession } = await import('../src/components/MusicSession.tsx')

const tracks = (mediaType, ...ids) => ids.map((id) => ({ mediaFileId: id, title: id, album: 'Album', mediaType, durationSeconds: 200 }))
const songs = tracks('music', 'a', 'b', 'c', 'd')

async function mount(t, queue, startIndex = 0, { repeat = 'off', before } = {}) {
  settings = { audiobookRate: 1, volumeLeveling: false, repeatMode: repeat }
  started = []
  const handle = React.createRef()
  const music = {}
  function Probe() {
    Object.assign(music, useMusicSession())
    return null
  }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(MusicSessionProvider, { ref: handle, onOpenPlayer() {} }, React.createElement(Probe))))
  if (before) await act(async () => before(music))
  await act(async () => handle.current.play(queue, startIndex))
  t.after(async () => { await act(async () => tree.unmount()) })
  const audio = () => one(tree.container, 'Video')
  return {
    music,
    audio,
    players: () => all(tree.container, 'Video'),
    order: () => music.queue.map((track) => track.mediaFileId),
    end: () => act(async () => audio().props.onEnd()),
    run: (action) => act(async () => action(music)),
  }
}

test('the end of the last track stops the queue with repeat off, starts over with repeat all and plays the track again with repeat one', async (t) => {
  const off = await mount(t, songs, 3)
  await off.end()
  assert.deepEqual([off.music.index, off.music.paused], [3, true])
  assert.deepEqual(started, ['d'])

  const everything = await mount(t, songs, 3, { repeat: 'all' })
  await everything.end()
  assert.deepEqual([everything.music.index, everything.music.paused], [0, false])
  assert.deepEqual(started, ['d', 'a'])

  const one = await mount(t, songs, 1, { repeat: 'one' })
  const first = one.audio()
  await one.end()
  assert.deepEqual([one.music.index, one.music.paused, one.music.position], [1, false, 0])
  assert.deepEqual(started, ['b'], 'the track plays again from the stream it has')
  assert.notEqual(one.audio(), first, 'a player that ended is replaced, since a seek alone does not start it again everywhere')
  assert.equal(one.audio().props.source.uri, 'http://fixture/b')
})

test('the skip key moves on from the last track only while the queue repeats, and repeat one never holds it', async (t) => {
  const off = await mount(t, songs, 3)
  await off.run((music) => music.next())
  assert.equal(off.music.index, 3)
  const held = await mount(t, songs, 3, { repeat: 'one' })
  await held.run((music) => music.next())
  assert.equal(held.music.index, 0)
  await held.run((music) => music.next())
  assert.equal(held.music.index, 1)
})

test('the repeat button walks all, one, off, keeps the choice for the next queue, and shows off for an audiobook', async (t) => {
  const music = await mount(t, songs, 0, { repeat: 'all' })
  assert.equal(music.music.repeat, 'all')
  await music.run((session) => session.cycleRepeat())
  assert.deepEqual([music.music.repeat, settings.repeatMode], ['one', 'one'])
  await music.run((session) => session.cycleRepeat())
  assert.deepEqual([music.music.repeat, settings.repeatMode], ['off', 'off'])

  const book = await mount(t, tracks('audiobook', 'ch1', 'ch2'), 1, { repeat: 'all' })
  assert.deepEqual([book.music.repeat, book.music.shuffle], ['off', false])
  await book.run((session) => { session.cycleRepeat(); session.toggleShuffle() })
  assert.deepEqual([book.music.repeat, book.music.shuffle, settings.repeatMode], ['off', false, 'all'], 'the buttons leave a book alone')
  assert.deepEqual(book.order(), ['ch1', 'ch2'])
  await book.end()
  assert.deepEqual([book.music.index, book.music.paused], [1, true], 'a book ends after its last chapter whatever the music repeats')
})

test('shuffle plays on from the track that is playing and switching it off returns to the order the queue came in', async (t) => {
  t.mock.method(Math, 'random', () => 0)
  const music = await mount(t, songs, 2)
  const playing = music.audio()
  await music.run((session) => session.toggleShuffle())
  assert.equal(music.music.shuffle, true)
  assert.equal(music.order()[0], 'c', 'the playing track leads the shuffled queue')
  assert.notDeepEqual(music.order(), ['c', 'a', 'b', 'd'])
  assert.deepEqual(music.order().slice().sort(), ['a', 'b', 'c', 'd'])
  assert.deepEqual([music.music.index, music.audio(), started], [0, playing, ['c']], 'the track is not started a second time')
  await music.run((session) => session.toggleShuffle())
  assert.deepEqual([music.order(), music.music.index, music.audio(), started], [['a', 'b', 'c', 'd'], 2, playing, ['c']])
})

test('a queue started while shuffle is on begins with the chosen track and shuffles the rest', async (t) => {
  t.mock.method(Math, 'random', () => 0)
  const music = await mount(t, songs, 1, { before: (session) => session.toggleShuffle() })
  assert.deepEqual([music.music.shuffle, music.order()[0], music.music.index, started], [true, 'b', 0, ['b']])
  assert.notDeepEqual(music.order(), ['b', 'a', 'c', 'd'])
})

test('a sleep timer for the end of the track leaves the next track ready but paused and switches itself off', async (t) => {
  const music = await mount(t, songs, 0)
  await music.run((session) => session.setSleepTimer('track'))
  assert.deepEqual(music.music.sleepTimer, { kind: 'track' })
  await music.end()
  assert.deepEqual([music.music.index, music.music.paused, music.music.sleepTimer], [1, true, null])
  await music.run((session) => session.setPaused(false))
  await music.end()
  assert.deepEqual([music.music.index, music.music.paused], [2, false], 'the next end plays on, since the timer is spent')
})

test('a sleep timer in minutes pauses when its time is up, and switching it off before that keeps the music playing', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const music = await mount(t, songs, 0)
  await music.run((session) => session.setSleepTimer(15))
  assert.deepEqual(music.music.sleepTimer, { kind: 'minutes', endsAt: 1_000_000 + 15 * 60_000 })
  await act(async () => t.mock.timers.tick(14 * 60_000))
  assert.equal(music.music.paused, false)
  await music.run((session) => session.setSleepTimer(null))
  await act(async () => t.mock.timers.tick(5 * 60_000))
  assert.deepEqual([music.music.paused, music.music.sleepTimer], [false, null])
  await music.run((session) => session.setSleepTimer(30))
  await act(async () => t.mock.timers.tick(30 * 60_000))
  assert.deepEqual([music.music.paused, music.music.sleepTimer], [true, null])
})

test('a track that cannot play ends its session and shows the reason of the server', async (t) => {
  const page = await mount(t, songs)
  stopped = []
  refused = Object.assign(new Error('the file is gone'), { code: 'detailCommon.fileMissing' })
  t.after(() => { refused = null })
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  for (let i = 0; i < 4 && page.music.error === ''; i++) {
    await act(async () => page.audio().props.onError())
    await act(async () => t.mock.timers.tick(8000))
  }
  assert.equal(page.music.error, 'the file is gone')
  assert.deepEqual(stopped, ['session-1'])
})
