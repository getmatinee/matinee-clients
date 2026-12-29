// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Component regressions keep arriving search results from requesting keyboard focus

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let requests = []
let scrolls = []
const request = (term, signal) => new Promise((resolve, reject) => requests.push({ term, signal, reject,
  resolve: (answer) => resolve({ episodes: [], ...answer }) }))
const mock = (name, options) => test.mock.module(new URL(name, import.meta.url).href, options)

test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
test.mock.module('react-native', { exports: {
  View: 'View', TVFocusGuideView: 'Guide',
  StyleSheet: { create: (styles) => styles },
  useWindowDimensions: () => ({ width: 1920, height: 1080 }),
  FlatList: ({ ref, data, renderItem, ...props }) => {
    React.useImperativeHandle(ref, () => ({
      scrollToIndex: (value) => scrolls.push(value),
      scrollToOffset: (value) => scrolls.push(value),
    }))
    return React.createElement('List', props, props.ListHeaderComponent,
      data.length ? data.map((item, index) => React.createElement(React.Fragment, { key: item.id }, renderItem({ item, index }))) : props.ListEmptyComponent, props.ListFooterComponent)
  },
} })
mock('../src/api.ts', { exports: {
  SEARCH_LIMITS: { titles: 60, episodes: 20, actors: 12, artists: 10, tracks: 20 },
  searchLibrary: (term, signal) => request(term, signal),
  getMediaCast: async () => [],
  assetUrl: (value) => value,
  currentAssetTokenEpoch: () => 0, onAssetTokenChange: () => () => {},
} })
mock('../src/i18n.ts', { exports: { t: (key) => key } })
const recent = { searches: [], remembered: [], forgotten: 0 }
mock('../src/recentSearches.ts', { exports: { useRecentSearches: () => ({
  searches: recent.searches, remember: (query) => recent.remembered.push(query), forget: () => { recent.forgotten++ },
}) } })
mock('../src/theme.ts', { exports: { space: {}, textStyles: {} } })
mock('../src/appSettings.ts', { exports: { getCachedTVSettings: () => ({ coverSizeStep: 0 }) } })
mock('../src/layout.ts', { exports: {
  gridColumns: () => 6, gridRowHeight: () => 300, pagePadding: 24, gridCellPadding: 4,
} })
mock('../src/hooks/usePlaybackSummaries.ts', { exports: { usePlaybackSummaries: () => ({}) } })
mock('../src/components/EntityRail.tsx', { exports: { default: 'EntityRail' } })
mock('../src/components/Skeleton.tsx', { exports: { SkeletonGrid: 'Loading' } })
for (const [component, host] of [['FocusInput', 'Input'], ['FocusButton', 'Button'], ['ErrorView', 'Error'], ['Txt', 'Text'], ['MenuRow', 'Entry'], ['PosterCard', 'Poster'], ['NowPlayingChip', 'NowPlaying']]) {
  mock(`../src/components/${component}.tsx`, { exports: { default: host } })
}

const { default: SearchScreen } = await import('../src/screens/SearchScreen.tsx')
const { default: PosterGrid } = await import('../src/components/PosterGrid.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')

async function mount(t, props = {}) {
  requests = []
  scrolls = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(SearchScreen, { kidsMode: false, onOpenMedia() {}, onOpenPerson() {}, onOpenArtist() {}, onPlayTracks() {}, onPlayEpisode() {}, onOpenSeries() {}, ...props })))
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  return root
}

async function type(root, text) {
  await act(async () => one(root.container, 'Input').props.onChangeText(text))
}

async function send(t) {
  await act(async () => t.mock.timers.tick(400))
}

async function complete(term, title) {
  await act(async () => {
    for (const request of requests.filter((entry) => entry.term === term)) {
      request.resolve({ media: [{ id: title, title, media_type: 'movie' }], artists: [], tracks: [], people: [] })
    }
  })
}

const railsOf = (node, title) => all(node, (child) => child.type === 'EntityRail' && child.props.title === title)
const rail = (root, title) => railsOf(root.container, title)[0]

test('new search results never request preferred focus from the input', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  assert.equal(one(root.container, 'Input').props.autoFocus, true)
  for (const term of ['ga', 'gar', 'garfield']) {
    await type(root, term)
    await send(t)
    await complete(term, term)
    const poster = one(root.container, 'Poster')
    assert.equal(poster.props.title, term)
    assert.equal(poster.props.hasTVPreferredFocus, false)
  }
})

test('a one-character title can be searched without adding another character', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, ' M ')
  await send(t)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].term, 'M')
  await complete('M', 'M')
  assert.equal(one(root.container, 'Poster').props.title, 'M')
})

test('the limit notice follows the server rather than treating an exact count as truncated', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  for (const [term, hasMore] of [['complete', false], ['partial', true]]) {
    await type(root, term)
    await send(t)
    await act(async () => requests.find((entry) => entry.term === term).resolve({
      media: Array.from({ length: 60 }, (_, i) => ({ id: String(i), title: String(i), media_type: 'movie' })),
      artists: [], tracks: [], people: [], hasMore: { media: hasMore },
    }))
    assert.equal(all(root.container, (node) => node.type === 'Text' && node.props.children === 'search.limitedResults').length, hasMore ? 1 : 0)
  }
})

test('a restored grid keeps its exact offset while focus returns, then resumes native focus scrolling', async (t) => {
  let offset
  const root = createRoot()
  await act(async () => root.render(React.createElement(PosterGrid, {
    items: Array.from({ length: 18 }, (_, i) => ({ id: String(i), title: String(i), media_type: 'movie' })),
    columns: 6, rowHeight: 300, initialIndex: 13, initialOffset: 487.5,
    onOpenMedia() {}, onScrollOffsetChange: (next) => { offset = next },
  })))
  t.after(async () => { await act(async () => root.unmount()) })
  const list = one(root.container, 'List')
  assert.deepEqual(list.props.contentOffset, { x: 0, y: 487.5 })
  assert.equal(list.props.initialScrollIndex, 2)
  assert.equal(list.props.scrollsChildToFocus, false)
  const target = all(list, 'Poster')[13]
  assert.equal(target.props.hasTVPreferredFocus, true)
  await act(async () => target.props.onFocusChange())
  assert.equal(one(root.container, 'List').props.scrollsChildToFocus, true)
  assert.deepEqual(one(root.container, 'List').props.contentOffset, { x: 0, y: 487.5 })
  await act(async () => one(root.container, 'List').props.onScroll({ nativeEvent: { contentOffset: { y: 521.25 } } }))
  assert.equal(offset, 521.25)
})

test('old replies cannot replace a newer query or repopulate a cleared search', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, 'old')
  await send(t)
  await type(root, 'new')
  assert.ok(requests.filter((r) => r.term === 'old').every((r) => r.signal?.aborted))
  await send(t)
  await complete('new', 'new result')
  await complete('old', 'old result')
  assert.equal(one(root.container, 'Poster').props.title, 'new result')
  await type(root, 'pending')
  await send(t)
  await type(root, '')
  await complete('pending', 'discarded')
  assert.equal(all(root.container, 'Poster').length, 0)
  assert.equal(all(root.container, 'Loading').length, 0)
})

test('a late failure does not dismiss the current loading state', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, 'old')
  await send(t)
  await type(root, 'new')
  await send(t)
  await act(async () => { for (const r of requests.filter((r) => r.term === 'old')) r.reject(new Error('old failure')) })
  assert.equal(all(root.container, 'Error').length, 0)
  assert.equal(all(root.container, 'Loading').length, 1)
  await complete('new', 'current')
  assert.equal(one(root.container, 'Poster').props.title, 'current')
})

test('returning from a result restores focus until the query is edited', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const first = await mount(t)
  await type(first, 'film')
  await send(t)
  await complete('film', 'film')
  await act(async () => one(first.container, 'Poster').props.onPress())
  await act(async () => first.unmount())
  const restored = await mount(t)
  assert.equal(one(restored.container, 'Input').props.autoFocus, false)
  assert.equal(one(restored.container, 'Poster').props.hasTVPreferredFocus, true)
  await type(restored, 'next')
  await send(t)
  await complete('next', 'next')
  assert.equal(one(restored.container, 'Poster').props.hasTVPreferredFocus, false)
})

test('leaving search cancels pending requests', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, 'pending')
  await send(t)
  await act(async () => root.unmount())
  assert.ok(requests.every((r) => r.signal?.aborted))
  await complete('pending', 'discarded')
})

test('actors and media share one scrolling body below the fixed search controls', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, 'actor')
  await send(t)
  await act(async () => {
    for (const r of requests) r.resolve({
      media: [{ id: 'film', title: 'Film', media_type: 'movie' }],
      artists: [], tracks: [],
      people: [{ person_id: 'person', name: 'Actor' }],
    })
  })
  const list = one(root.container, 'List')
  assert.equal(railsOf(list, 'search.sectionActors').length, 1)
  assert.equal(all(list, 'Poster').length, 1)
  assert.equal(all(list, 'Input').length, 0)
  assert.equal(all(list, 'Button').length, 0)
  const header = list.props.ListHeaderComponent
  await act(async () => header.props.onLayout({ nativeEvent: { layout: { height: 220 } } }))
  assert.deepEqual(list.props.getItemLayout(null, 2), { length: 300, offset: 820, index: 2 })
  assert.equal(one(list, 'Poster').parent.props.style.height, 300)
  await type(root, 'film')
  await send(t)
  await complete('film', 'Film')
  assert.deepEqual(one(root.container, 'List').props.getItemLayout(null, 2), { length: 300, offset: 600, index: 2 })
})

test('actor-only and empty searches still have the shared scrolling body', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, 'actor')
  await send(t)
  await act(async () => {
    for (const r of requests) r.resolve({ media: [], artists: [], tracks: [], people: [{ person_id: 'person', name: 'Actor' }] })
  })
  assert.equal(railsOf(one(root.container, 'List'), 'search.sectionActors').length, 1)
  await type(root, 'nothing')
  await send(t)
  await act(async () => { for (const r of requests.filter((r) => r.term === 'nothing')) r.resolve({ media: [], artists: [], tracks: [], people: [] }) })
  assert.equal(one(one(root.container, 'List'), 'Text').props.children, 'search.noResults')
})

test('restoring a lower result accounts for the actor header without moving later focus', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, 'film')
  await send(t)
  await act(async () => {
    for (const r of requests) r.resolve({
      media: Array.from({ length: 14 }, (_, i) => ({ id: String(i), title: String(i), media_type: 'movie' })),
      artists: [], tracks: [],
      people: [{ person_id: 'person', name: 'Actor' }],
    })
  })
  const target = all(root.container, 'Poster')[13]
  await act(async () => target.props.onFocusChange())
  await act(async () => target.props.onPress())
  await act(async () => root.unmount())
  const restored = await mount(t)
  const list = one(restored.container, 'List')
  const header = list.props.ListHeaderComponent
  await act(async () => header.props.onLayout({ nativeEvent: { layout: { height: 220 } } }))
  assert.deepEqual(scrolls, [{ offset: 820, animated: false }])
  assert.deepEqual(list.props.getItemLayout(null, 2), { length: 300, offset: 820, index: 2 })
  await act(async () => all(restored.container, 'Poster')[13].props.onFocusChange())
  await act(async () => header.props.onLayout({ nativeEvent: { layout: { height: 240 } } }))
  assert.equal(scrolls.length, 1)
})

test('artist hits ride in the scrolling header and open the artist', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const opened = []
  const root = await mount(t, { onOpenArtist: (name) => opened.push(name) })
  await type(root, 'abba')
  await send(t)
  await act(async () => {
    for (const r of requests) r.resolve({ media: [], artists: [{ name: 'ABBA', album_count: 3 }], tracks: [], people: [] })
  })
  const list = one(root.container, 'List')
  const artists = railsOf(list, 'mediaType.artists')[0]
  assert.deepEqual(artists.props.cards.map((card) => [card.key, card.name, card.caption]), [['ABBA', 'ABBA', 'artists.albumsCount']])
  assert.equal(artists.props.shape, 'square')
  assert.equal(all(list, 'Text').length, 0)
  await act(async () => artists.props.onOpen('ABBA'))
  assert.deepEqual(opened, ['ABBA'])
})

for (const mixed of [false, true]) {
  test(`returning from an actor restores its identity in ${mixed ? 'mixed' : 'actor-only'} results`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const root = await mount(t)
    await type(root, 'actor')
    await send(t)
    await act(async () => {
      requests[0].resolve({
        media: mixed ? [{ id: 'film', title: 'Film', media_type: 'movie' }] : [], artists: [], tracks: [],
        people: Array.from({ length: 12 }, (_, index) => ({ person_id: String(index), name: `Actor ${index}` })),
      })
    })
    await act(async () => rail(root, 'search.sectionActors').props.onOpen('11'))
    await act(async () => root.unmount())
    const restored = await mount(t)
    assert.equal(rail(restored, 'search.sectionActors').props.initialKey, '11')
    assert.equal(one(restored.container, 'Input').props.autoFocus, false)
    assert.equal(one(restored.container, 'List').props.initialScrollIndex, undefined)
    assert.ok(all(restored.container, 'Poster').every((poster) => !poster.props.hasTVPreferredFocus))
    await type(restored, 'new query')
    assert.equal(rail(restored, 'search.sectionActors').props.initialKey, undefined)
    assert.equal(one(restored.container, 'Input').props.autoFocus, true)
  })
}

test('returning from an artist restores only that rail', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, 'artist')
  await send(t)
  await act(async () => requests[0].resolve({ media: [], artists: [{ name: 'Artist' }], tracks: [], people: [] }))
  await act(async () => rail(root, 'mediaType.artists').props.onOpen('Artist'))
  await act(async () => root.unmount())
  const restored = await mount(t)
  assert.equal(rail(restored, 'mediaType.artists').props.initialKey, 'Artist')
  assert.equal(rail(restored, 'search.sectionActors').props.initialKey, undefined)
  assert.equal(rail(restored, 'mediaType.tracks').props.initialKey, undefined)
  assert.equal(one(restored.container, 'Input').props.autoFocus, false)
})

test('a removed saved actor leaves the search field as the focus destination', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const people = [{ person_id: 'gone', name: 'Removed actor' }, { person_id: 'kept', name: 'Kept actor' }]
  const root = await mount(t)
  await type(root, 'actor')
  await send(t)
  await act(async () => requests[0].resolve({ media: [], artists: [], tracks: [], people }))
  await act(async () => rail(root, 'search.sectionActors').props.onOpen('gone'))
  await act(async () => root.unmount())
  people.shift()
  const restored = await mount(t)
  assert.equal(rail(restored, 'search.sectionActors').props.initialKey, undefined)
  assert.equal(one(restored.container, 'Input').props.autoFocus, true)
})

test('bounded results disclose their limits and keep the refinement field available', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  for (const [term, mediaCount, peopleCount, artistCount, trackCount, limited] of [
    ['titles', 60, 0, 0, 0, true], ['actors', 0, 12, 0, 0, true], ['artists', 0, 0, 10, 0, true], ['tracks', 0, 0, 0, 20, true],
    ['refined', 1, 1, 1, 1, false],
  ]) {
    await type(root, term)
    await send(t)
    await act(async () => requests.find((request) => request.term === term).resolve({
      media: Array.from({ length: mediaCount }, (_, index) => ({ id: String(index), title: String(index), media_type: 'movie' })),
      people: Array.from({ length: peopleCount }, (_, index) => ({ person_id: String(index), name: String(index) })),
      artists: Array.from({ length: artistCount }, (_, index) => ({ name: String(index) })),
      tracks: Array.from({ length: trackCount }, (_, index) => ({ media_file_id: String(index), track_title: String(index), album_id: 'album', album_title: 'Album' })),
    }))
    assert.equal(all(root.container, 'Text').some((text) => text.props.children === 'search.limitedResults'), limited)
    assert.equal(one(root.container, 'Input').props.value, term)
    assert.equal(all(one(root.container, 'List'), 'Input').length, 0)
  }
})

const song = { media_file_id: 'song-file', track_title: 'Song', artist: 'Singer', album_id: 'album', album_title: 'Album', poster_url: '/cover', duration_seconds: 200 }

test('track hits play the chosen track and bring focus back to it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const played = []
  const root = await mount(t, { onPlayTracks: (queue, startIndex) => played.push({ queue, startIndex }) })
  await type(root, 'song')
  await send(t)
  await act(async () => requests[0].resolve({ media: [], artists: [], tracks: [song], people: [] }))
  const tracks = rail(root, 'mediaType.tracks')
  assert.deepEqual(tracks.props.cards.map((card) => [card.key, card.name, card.caption, card.picture]), [['song-file', 'Song', 'Singer', '/cover']])
  assert.equal(all(root.container, 'Text').some((text) => text.props.children === 'search.noResults'), false)
  await act(async () => tracks.props.onOpen('song-file'))
  assert.equal(played.length, 1)
  assert.equal(played[0].startIndex, 0)
  assert.deepEqual(played[0].queue.map((entry) => [entry.mediaFileId, entry.title, entry.album, entry.artist, entry.mediaType]), [['song-file', 'Song', 'Album', 'Singer', 'music']])
  await act(async () => root.unmount())
  const restored = await mount(t)
  assert.equal(rail(restored, 'mediaType.tracks').props.initialKey, 'song-file')
  assert.equal(rail(restored, 'search.sectionActors').props.initialKey, undefined)
  assert.equal(one(restored.container, 'Input').props.autoFocus, false)
})

test('an episode found by its title plays, opens its series on a long press and gets the focus back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const played = []
  const opened = []
  const hit = { id: 'episode', media_file_id: 'file', media_id: 'series', media_type: 'tv_series', title: 'Channel', season_number: 2024, episode_number: 7, episode_title: 'Video', still_url: '/still' }
  const root = await mount(t, { onPlayEpisode: (episode) => played.push(episode), onOpenSeries: (episode) => opened.push(episode) })
  await type(root, 'video')
  await send(t)
  await act(async () => requests[0].resolve({ media: [{ id: 'film', title: 'Film', media_type: 'movie' }], episodes: [hit], artists: [], tracks: [], people: [] }))
  const episodes = rail(root, 'mediaType.episodes')
  assert.deepEqual(episodes.props.cards, [{ key: 'episode', name: 'Video', picture: '/still', caption: 'Channel, S2024 E7' }])
  const order = all(root.container, (node) => node.type === 'Poster' || node.type === 'EntityRail').map((node) => node.props.title)
  assert.ok(order.indexOf('Film') < order.indexOf('mediaType.episodes'), 'films come before the episodes')
  await act(async () => episodes.props.onOpen('episode'))
  await act(async () => episodes.props.onLongPress('episode'))
  assert.deepEqual([played, opened], [[hit], [hit]])
  await act(async () => root.unmount())
  const restored = await mount(t)
  assert.equal(rail(restored, 'mediaType.episodes').props.initialKey, 'episode')
  assert.equal(one(restored.container, 'Input').props.autoFocus, false)
})

test('a rail scrolls to the screen edges, and the pictures of the grid start where the page text starts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await type(root, 'actor')
  await send(t)
  await act(async () => {
    for (const r of requests) r.resolve({ media: [{ id: 'film', title: 'Film', media_type: 'movie' }], artists: [], tracks: [], people: [{ person_id: 'person', name: 'Actor' }] })
  })
  const list = one(root.container, 'List')
  const flat = (style) => Object.assign({}, ...[].concat(style).filter(Boolean))
  const cellPadding = 4
  assert.equal(flat(list.parent.props.style).marginHorizontal, -(24 + cellPadding))
  assert.equal(list.props.contentContainerStyle.paddingHorizontal, 24)
  assert.equal(rail(root, 'search.sectionActors').parent.props.style.marginHorizontal, -24)
  assert.equal(one(list, 'Poster').parent.props.style.width, `${100 / 6}%`)
})

test('the search field shares its row with Now playing and no Back button, which the remote already has', async (t) => {
  const root = await mount(t)
  const row = one(root.container, 'Input').parent.parent
  assert.equal(all(row, 'NowPlaying').length, 1)
  assert.equal(all(root.container, 'Button').length, 0)
})

test('a grid that rests at its top starts at its first row, since the list would leave the rows above the start blank', async (t) => {
  const startRow = async (count, initialIndex, initialOffset) => {
    const root = createRoot()
    const items = Array.from({ length: count }, (_, index) => ({ id: `film-${index}`, title: 'Film' }))
    await act(async () => root.render(React.createElement(PosterGrid, { items, columns: 6, rowHeight: 300, initialIndex, initialOffset, onOpenMedia() {} })))
    t.after(async () => { await act(async () => root.unmount()) })
    return one(root.container, 'List').props.initialScrollIndex
  }
  assert.equal(await startRow(12, 8), undefined)
  assert.equal(await startRow(30, 8, 0), undefined)
  assert.equal(await startRow(30, 8), 1)
  assert.equal(await startRow(30, 8, 120), 1)
  assert.equal(await startRow(30, 2), 0)
})

test('an empty field offers the last searches, and only a search that opened something is remembered', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  recent.searches = ['Bach', 'Dune']
  recent.remembered = []
  t.after(() => { recent.searches = [] })
  const root = await mount(t)
  const entries = () => all(root.container, 'Entry').map((entry) => entry.props.label)
  assert.deepEqual(entries(), ['Bach', 'Dune', 'search.clearRecent'])
  await act(async () => all(root.container, 'Entry')[1].props.onPress())
  await send(t)
  assert.deepEqual([requests.at(-1).term, one(root.container, 'Input').props.value], ['Dune', 'Dune'])
  await complete('Dune', 'Dune')
  assert.deepEqual([entries(), recent.remembered], [[], []])
  await act(async () => one(root.container, 'Poster').props.onPress())
  assert.deepEqual(recent.remembered, ['Dune'])
})
