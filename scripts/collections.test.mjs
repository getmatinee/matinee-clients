// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The playlists and watchlists overview of the TV lists what other accounts share, puts the favorite tracks first, looks the same while empty and returns to the entry the viewer opened

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let favoriteIds = async () => ['a', 'b']
let listsAnswer = null
const twoPlaylists = async () => [
  { id: 'own', name: 'Mine', owner: true, track_count: 3, contains: false },
  { id: 'theirs', name: 'Theirs', owner: false, track_count: 5, contains: false },
]
let playlistsAnswer = twoPlaylists
test.mock.module('react-native', { exports: { View: 'View', ScrollView: 'Scroll', StyleSheet: { create: (styles) => styles, absoluteFill: {} } } })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/api.ts', {
  FAVORITES_ID: 'favorites',
  getFavoriteTrackIds: () => favoriteIds(),
  getPlaylists: () => playlistsAnswer(),
  getUserLists: async () => (listsAnswer ? listsAnswer() : [
    { id: 'list', name: 'Later', is_favorites: false, owner: true, item_count: 4 },
    { id: 'shared', name: 'Family', is_favorites: false, owner: false, item_count: 9 },
  ]),
})
mock('../src/i18n.ts', { t: (key, params) => (params?.count === undefined ? key : `${key} ${params.count}`) })
mock('../src/theme.ts', { colors: {}, radius: {}, space: {}, textStyles: { body: {} } })
mock('../src/layout.ts', { pagePadding: 24 })
mock('../src/components/Skeleton.tsx', { Skeleton: 'Skeleton' })
for (const [component, host] of [['FocusPressable', 'Pressable'], ['FocusRow', 'Row'], ['Txt', 'Text'], ['ErrorView', 'Error'], ['CollectionCard', 'Entry'], ['NowPlayingChip', 'NowPlaying']]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
const { default: CollectionScreen } = await import('../src/screens/CollectionScreen.tsx')

async function labels(t, kind) {
  const opened = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(CollectionScreen, { kind, onOpen: (id, name) => opened.push([id, name]), onBack() {} })))
  t.after(async () => { await act(async () => root.unmount()) })
  const entries = all(root.container, 'Entry')
  return { root, entries, opened, names: entries.map((entry) => `${entry.props.name}: ${entry.props.detail}`) }
}

test('the favorite tracks stand first, and a playlist of another account is listed as shared', async (t) => {
  const page = await labels(t, 'playlists')
  assert.deepEqual(page.names, ['favorites.title: playlists.trackCount 2', 'Mine: playlists.trackCount 3', 'Theirs: playlists.trackCount 5, share.sharedTag'])
  assert.equal(page.entries[0].props.hasTVPreferredFocus, true)
  await act(async () => page.entries[0].props.onPress())
  await act(async () => page.entries[2].props.onPress())
  assert.deepEqual(page.opened, [['favorites', 'favorites.title'], ['theirs', 'Theirs']])
})

test('the playlists are listed when the favorites cannot be counted', async (t) => {
  favoriteIds = async () => { throw new Error('offline') }
  t.after(() => { favoriteIds = async () => ['a', 'b'] })
  const page = await labels(t, 'playlists')
  assert.deepEqual(page.names, ['Mine: playlists.trackCount 3', 'Theirs: playlists.trackCount 5, share.sharedTag'])
})

test('a watchlist of another account is listed as shared', async (t) => {
  const page = await labels(t, 'watchlist')
  assert.deepEqual(page.names, ['Later: personDetail.titlesCount 4', 'Family: personDetail.titlesCount 9, share.sharedTag'])
})

test('the overview returns to the entry the viewer opened, once, and starts at the top when it is gone', async (t) => {
  t.after(() => { listsAnswer = null })
  const focused = (page) => page.entries.findIndex((entry) => entry.props.hasTVPreferredFocus)
  const first = await labels(t, 'watchlist')
  assert.equal(focused(first), 0)
  await act(async () => first.entries[1].props.onPress())
  const back = await labels(t, 'watchlist')
  assert.equal(focused(back), 1)
  assert.equal(focused(await labels(t, 'watchlist')), 0)
  await act(async () => back.entries[1].props.onPress())
  listsAnswer = async () => [{ id: 'list', name: 'Later', is_favorites: false, owner: true, item_count: 4 }]
  assert.equal(focused(await labels(t, 'watchlist')), 0)
})

test('Retry asks again, and the answer to an overview the viewer left is dropped', async (t) => {
  t.after(() => { listsAnswer = null })
  listsAnswer = async () => { throw new Error('offline') }
  const page = await labels(t, 'watchlist')
  let answer
  listsAnswer = () => new Promise((resolve) => { answer = resolve })
  await act(async () => one(page.root.container, 'Error').props.onRetry())
  assert.equal(all(page.root.container, 'Error').length, 0)
  await act(async () => page.root.render(React.createElement(CollectionScreen, { kind: 'playlists', onOpen() {}, onBack() {} })))
  await act(async () => answer([{ id: 'list', name: 'Later', owner: true, item_count: 4 }]))
  assert.deepEqual(all(page.root.container, 'Entry').map((entry) => entry.props.name), ['favorites.title', 'Mine', 'Theirs'])
})

test('without an entry both pages show the same centered block, which holds the focus of the remote and offers no Back button', async (t) => {
  t.after(() => { favoriteIds = async () => ['a', 'b']; playlistsAnswer = twoPlaylists; listsAnswer = null })
  favoriteIds = async () => []
  playlistsAnswer = async () => []
  listsAnswer = async () => []
  for (const [kind, heading] of [['playlists', 'playlists.none'], ['watchlist', 'addToList.empty']]) {
    const page = await labels(t, kind)
    assert.deepEqual(page.names, [], 'no card for favorites without a track')
    const block = one(page.root.container, 'Pressable')
    assert.deepEqual([block.props.focusable, block.props.hasTVPreferredFocus], [true, true])
    assert.equal(all(block, 'Text')[0].props.children, heading)
    assert.equal(all(page.root.container, 'Pressable').length, 1)
  }
})

test('with favorites but no playlist the card keeps the focus and the block stays where it is', async (t) => {
  t.after(() => { playlistsAnswer = twoPlaylists })
  playlistsAnswer = async () => []
  const page = await labels(t, 'playlists')
  assert.equal(page.entries[0].props.hasTVPreferredFocus, true)
  const block = one(page.root.container, 'Pressable')
  assert.deepEqual([block.props.focusable, block.props.hasTVPreferredFocus], [false, false])
})
