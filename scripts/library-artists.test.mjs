// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps the artists of a music library opening by name, their place on the way back, and a failed load apart from an empty library

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let requests = []
let answer = async () => []
test.mock.module('react-native', { exports: {
  View: 'View', StyleSheet: { create: (styles) => styles }, useWindowDimensions: () => ({ width: 1920, height: 1080 }),
} })
mock('../src/api.ts', {
  getLibraryArtists: (libraryId) => {
    requests.push(libraryId)
    return answer()
  },
})
mock('../src/i18n.ts', { t: (key, params) => (params ? `${key}:${params.count}` : key) })
mock('../src/theme.ts', { space: {} })
mock('../src/appSettings.ts', { getCachedTVSettings: () => ({ coverSizeStep: 0 }) })
mock('../src/layout.ts', { gridColumns: () => 6, gridRowHeight: () => 300, pagePadding: 24 })
mock('../src/components/AlphabetBar.tsx', { default: 'Alphabet', ALPHABET_BAR_WIDTH: 30 })
mock('../src/components/Skeleton.tsx', { SkeletonGrid: 'Loading' })
for (const [component, host] of [['FocusButton', 'Button'], ['FocusRow', 'Row'], ['Txt', 'Text'], ['ErrorView', 'Error'], ['NowPlayingChip', 'NowPlaying']]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
let jumps = []
mock('../src/components/PosterGrid.tsx', {
  default: ({ ref, ...props }) => {
    React.useImperativeHandle(ref, () => ({ jumpToRow: (row) => jumps.push(row) }))
    return React.createElement('Grid', props)
  },
})
const { default: LibraryArtistsScreen } = await import('../src/screens/LibraryArtistsScreen.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')

const library = { id: 'music', name: 'Music', library_type: 'music' }
const names = ['ABBA', 'Air', 'Beck', 'Blur', 'Can', 'Cream', 'Devo', 'Dido']
const artists = names.map((name, index) => ({ name, album_count: index === 0 ? 0 : index, poster_url: `/covers/${name}` }))

async function mount(t, props = {}) {
  const root = createRoot()
  await act(async () => root.render(React.createElement(LibraryArtistsScreen, { library, onBack() {}, onOpenArtist() {}, ...props })))
  t.after(async () => { await act(async () => root.unmount()) })
  return root
}

test('an artist opens by the name the artist page asks the server for, with the album count as its badge', async (t) => {
  clearScreenCaches()
  requests = []
  answer = async () => artists
  const opened = []
  const root = await mount(t, { onOpenArtist: (name) => opened.push(name) })
  const grid = one(root.container, 'Grid')
  assert.deepEqual(requests, ['music'])
  assert.deepEqual(grid.props.items.slice(0, 2), [
    { id: 'ABBA', title: 'ABBA', poster_url: '/covers/ABBA', media_type: 'artist' },
    { id: 'Air', title: 'Air', poster_url: '/covers/Air', media_type: 'artist' },
  ])
  assert.equal(grid.props.square, true)
  assert.deepEqual(grid.props.items.slice(0, 3).map(grid.props.badgeFor), [undefined, '1', '2'], 'an artist without a count carries no badge')
  await act(async () => grid.props.onOpenMedia(grid.props.items[2]))
  assert.deepEqual(opened, ['Beck'])
})

test('the letter bar offers the letters that have artists and jumps to the row of the first one', async (t) => {
  clearScreenCaches()
  answer = async () => artists
  jumps = []
  const root = await mount(t)
  const bar = one(root.container, 'Alphabet')
  assert.deepEqual([...bar.props.availableLetters], ['A', 'B', 'C', 'D'])
  await act(async () => bar.props.onJump('D'))
  await act(async () => bar.props.onJump('Z'))
  assert.deepEqual(jumps, [1], 'Devo is the seventh artist, which is the second row of six, and a letter without artists moves nothing')
})

test('Back from an artist page returns to the artist the viewer left without asking the server again', async (t) => {
  clearScreenCaches()
  requests = []
  answer = async () => artists
  const first = await mount(t)
  const grid = one(first.container, 'Grid')
  await act(async () => grid.props.onFocusIndexChange(5))
  await act(async () => grid.props.onOpenMedia(grid.props.items[5]))
  const second = await mount(t)
  assert.deepEqual(requests, ['music'])
  assert.equal(one(second.container, 'Grid').props.initialIndex, 5)
  assert.equal(one(second.container, 'Grid').props.items.length, artists.length)
})

test('a failed load shows the error with Retry, which asks again, and never the empty-library text', async (t) => {
  clearScreenCaches()
  requests = []
  answer = async () => { throw new Error('offline') }
  const root = await mount(t)
  const error = one(root.container, 'Error')
  assert.equal(error.props.message, 'grid.loadFailed')
  assert.equal(all(root.container, 'Grid').length, 0)
  answer = async () => []
  await act(async () => error.props.onRetry())
  assert.deepEqual(requests, ['music', 'music'])
  assert.equal(all(root.container, 'Error').length, 0)
  const empty = one(root.container, 'Grid').props.empty
  assert.equal(one(root.container, 'Grid').props.items.length, 0)
  assert.equal(empty.props.children[0].props.children, 'artists.empty')
})
