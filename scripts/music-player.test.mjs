// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Drives the phone music provider over a fake native player, for the queue rules that only show across several calls

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })

const listeners = new Map()
const queues = []
const call = () => async () => {}
mock('../modules/media-player/index.ts', { default: {
  addListener: (name, listener) => { listeners.set(name, listener); return { remove() {} } },
  getState: async () => ({}),
  setQueue: async (tracks, index) => { queues.push({ ids: tracks.map((track) => track.mediaFileId), index }) },
  play: call(), pause: call(), stop: call(), seek: call(), skipTo: call(), setRepeatMode: call(), setShuffleMode: call(),
  setPlaybackRate: call(), setGain: call(), setFavorite: call(), setQuality: call(), setSleepTimer: call(),
} })
test.mock.module('@react-native-async-storage/async-storage', { exports: { default: { getItem: async () => null, setItem: async () => {} } } })
const responders = []
let requests = 0
mock('../src/api.ts', { request: async () => { requests++; return (responders.shift() ?? (() => Promise.reject(new Error('down'))))() } })
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/phone/feedback.tsx', { showToast() {} })
mock('../src/audio/sessionContext.ts', { syncSessionContext: async () => {} })
const noFavorites = new Set()
mock('../src/audio/favorites.ts', {
  ensureFavoriteTracks: async () => {}, favoriteTrackIds: () => noFavorites, refreshFavoriteTracks: async () => {}, subscribeFavoriteTracks: () => () => {},
})
let catalog = []
mock('../src/offline/catalog.ts', { getCatalogSnapshot: () => catalog })
let online = true
mock('../src/connectivity.ts', { isServerOnline: () => online })

const { MusicPlayerProvider, useMusicPlayer } = await import('../src/audio/MusicPlayerProvider.tsx')

const files = (ids) => ids.map((id, index) => ({ id, title: id, track_number: index + 1 }))
const album = { id: 'album', title: 'Album', media_type: 'music', files: files(['a1', 'a2', 'a3', 'a4', 'a5']) }
const pair = { id: 'album', title: 'Album', media_type: 'music', files: files(['a1', 'a2']) }
const book = { id: 'book', title: 'Book', media_type: 'audiobook', files: files(['ch1', 'ch2']) }
const held = { owner: 'x', storageId: 's', mediaId: 'dl', mediaType: 'music', title: 'Held', files: [{ mediaFileId: 'd1', localPath: 'm/d1.flac', sizeBytes: 1, container: 'flac' }], artwork: {}, status: 'ready', progress: 100 }

async function mount() {
  const player = {}
  function Probe() {
    Object.assign(player, useMusicPlayer())
    return null
  }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(MusicPlayerProvider, null, React.createElement(Probe))))
  return { player, unmount: () => act(async () => tree.unmount()) }
}

async function settle() {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((resolve) => setImmediate(resolve)) })
}

test('album shuffle shuffles even while an audiobook is loaded', async () => {
  const { player, unmount } = await mount()
  await act(async () => player.playAlbum(book))
  assert.equal(player.currentTrack.mediaFileId, 'ch1')
  queues.length = 0
  await act(async () => {
    player.setShuffleMode('album')
    player.playAlbum(album, 'a4')
  })
  assert.deepEqual(queues.map((queue) => queue.ids.length), [5], 'the book chapters are never reshuffled')
  assert.equal(queues[0].index, 0)
  assert.equal(queues[0].ids[0], 'a4', 'the shuffled queue starts with the chosen track')
  assert.equal(player.shuffleMode, 'album')
  await act(async () => player.setShuffleMode('off'))
  await act(async () => player.stop())
  await unmount()
})

test('switching shuffle off after the car replaced the queue keeps the car order', async () => {
  const { player, unmount } = await mount()
  await act(async () => player.playAlbum(album))
  await act(async () => player.setShuffleMode('album'))
  await act(async () => listeners.get('queue')({ tracks: [{ mediaFileId: 'c1', albumId: 'car' }, { mediaFileId: 'c2', albumId: 'car' }], index: 0 }))
  queues.length = 0
  await act(async () => player.setShuffleMode('off'))
  assert.deepEqual(queues.at(-1)?.ids, ['c1', 'c2'])
  await act(async () => player.stop())
  await unmount()
})

test('shuffle all without the server queues the downloaded music', async () => {
  const { player, unmount } = await mount()
  await act(async () => player.playAlbum(pair))
  await act(async () => player.setShuffleMode('album'))
  catalog = [held]
  queues.length = 0
  await act(async () => player.setShuffleMode('all'))
  await settle()
  assert.equal(player.shuffleMode, 'all')
  assert.deepEqual(queues.at(-1)?.ids.slice().sort(), ['a1', 'd1'])
  await act(async () => player.setShuffleMode('off'))
  await act(async () => player.stop())
  await unmount()
})

test('shuffle all with nothing to draw from hands the previous mode back', async () => {
  const { player, unmount } = await mount()
  await act(async () => player.playAlbum(pair))
  await act(async () => player.setShuffleMode('album'))
  catalog = []
  queues.length = 0
  await act(async () => player.setShuffleMode('all'))
  await settle()
  assert.equal(player.shuffleMode, 'album')
  assert.deepEqual(queues, [])
  await act(async () => player.setShuffleMode('off'))
  await act(async () => player.stop())
  await unmount()
})

test('shuffle all while known offline never asks the server', async () => {
  const { player, unmount } = await mount()
  await act(async () => player.playAlbum(pair))
  catalog = [held]
  online = false
  requests = 0
  queues.length = 0
  await act(async () => player.setShuffleMode('all'))
  await settle()
  online = true
  assert.equal(requests, 0)
  assert.equal(player.shuffleMode, 'all')
  assert.deepEqual(queues.at(-1)?.ids.slice().sort(), ['a1', 'd1'])
  await act(async () => player.setShuffleMode('off'))
  await act(async () => player.stop())
  await unmount()
})

test('an old shuffle all that found nothing leaves a newer one alone', async () => {
  const { player, unmount } = await mount()
  await act(async () => player.playAlbum(pair))
  await act(async () => player.setShuffleMode('album'))
  catalog = []
  let fail
  responders.push(() => new Promise((_, reject) => { fail = reject }))
  responders.push(async () => [{ media_file_id: 's1', album_id: 'other' }, { media_file_id: 'a1', album_id: 'album' }])
  await act(async () => player.setShuffleMode('all'))
  await settle()
  await act(async () => player.setShuffleMode('off'))
  await act(async () => player.setShuffleMode('album'))
  await act(async () => player.setShuffleMode('all'))
  await settle()
  assert.equal(player.shuffleMode, 'all')
  await act(async () => fail(new Error('timeout')))
  await settle()
  assert.equal(player.shuffleMode, 'all', 'the newer shuffle all keeps its mode')
  await act(async () => player.setShuffleMode('off'))
  await act(async () => player.stop())
  await unmount()
})
