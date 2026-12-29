// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for actor, artist and album pages

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let person = null
let albums = []
let artist = null
let detail = null
let calls = []
let windowHeight = 1080
let answers = null
let states = []
let stateCalls = 0
const platform = { OS: 'android' }
const mock = (name, options) => test.mock.module(new URL(name, import.meta.url).href, options)
mock('../src/connectivity.ts', { exports: { onServerRecovered: () => () => {} } })

test.mock.module('react-native', { exports: {
  Platform: platform,
  View: 'View', Image: 'Image', Pressable: 'Pressable', ScrollView: 'Scroll', TVFocusGuideView: 'Guide',
  StyleSheet: { create: (styles) => styles },
  useWindowDimensions: () => ({ width: 1920, height: windowHeight }),
  FlatList: ({ data, renderItem, ...props }) => React.createElement('List', props, props.ListHeaderComponent,
    data.length ? data.map((item, index) => React.createElement(React.Fragment, { key: item.id ?? index }, renderItem({ item, index }))) : props.ListEmptyComponent),
} })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/api.ts', { exports: {
  getPerson: async (id) => (answers ? answers(id) : person),
  getArtistAlbums: async (name) => { calls.push(['albums', name]); return answers ? answers(name) : albums },
  getMusicArtist: async (name) => { calls.push(['artist', name]); return artist },
  getMediaDetail: async (id) => (answers ? answers(id) : detail),
  getMediaPlaybackState: async (id) => { stateCalls++; return typeof states === 'function' ? states(id) : states },
  getAudiobooks: async ({ bookSeries }) => answers(bookSeries),
  setWatched: async () => {},
  assetUrl: (value) => value || undefined,
  currentAssetTokenEpoch: () => 0, onAssetTokenChange: () => () => {},
} })
mock('../src/i18n.ts', { exports: { t: (key) => key, getLanguageTag: () => 'en-US' } })
mock('../src/theme.ts', { exports: {
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 }, colors: {}, radius: {}, focus: {},
  textStyles: { section: {}, caption: { lineHeight: 20 } },
} })
mock('../src/appSettings.ts', { exports: { getCachedTVSettings: () => ({ coverSizeStep: 0 }) } })
mock('../src/layout.ts', { exports: {
  gridColumns: () => 6, gridRowHeight: () => 300, pagePadding: 24, gridCellPadding: 4, safeMarginY: 27,
} })
mock('../src/hooks/usePlaybackSummaries.ts', { exports: { usePlaybackSummaries: () => ({}) } })
mock('../src/components/Skeleton.tsx', { exports: { SkeletonGrid: 'Loading', Skeleton: 'Skeleton' } })
mock('../src/components/MetaRow.tsx', { exports: { MetaRow: 'Meta', MetaText: 'MetaText' } })
mock('../src/components/TrackRow.tsx', { exports: { default: 'Track', TRACK_ROW_HEIGHT: 60 } })
mock('../src/components/CoverPlaceholder.tsx', { exports: { default: 'CoverPlaceholder' } })
mockMotion(test)
for (const [component, host] of [['FocusButton', 'Button'], ['ErrorView', 'Error'], ['Txt', 'Text'], ['PosterCard', 'Poster'], ['OverviewBlock', 'Overview'], ['TextLink', 'Link'], ['NowPlayingChip', 'NowPlaying']]) {
  mock(`../src/components/${component}.tsx`, { exports: { default: host } })
}

const { default: ActorScreen } = await import('../src/screens/ActorScreen.tsx')
const { default: ArtistScreen } = await import('../src/screens/ArtistScreen.tsx')
const { default: AlbumScreen } = await import('../src/screens/AlbumScreen.tsx')
const { default: BookSeriesScreen } = await import('../src/screens/BookSeriesScreen.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')

async function mount(t, Screen, props) {
  calls = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(Screen, { onBack() {}, onOpenMedia() {}, ...props })))
  await act(async () => {})
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  return root
}


test('the actor page names the actor once, in the header that scrolls with the titles', async (t) => {
  person = { person: { id: 'p', name: 'A Very Long Actor Name', biography: 'Bio' }, media: [{ id: 'm', title: 'Film', media_type: 'movie' }] }
  const root = await mount(t, ActorScreen, { personId: 'p' })
  const list = one(root.container, 'List')
  assert.equal(all(list, 'Overview').length, 1)
  assert.equal(all(list, 'Poster').length, 1)
  assert.equal(all(list, 'Button').length, 0)
  const names = all(root.container, (node) => node.type === 'Text' && node.props.children === 'A Very Long Actor Name')
  assert.equal(names.length, 1)
  assert.equal(all(list, (node) => node === names[0]).length, 1)
  assert.equal(names[0].props.numberOfLines, 1)
})

test('a poster cell takes a fixed share of the row, so an incomplete last row is no wider than a full one', async (t) => {
  person = { person: { id: 'p', name: 'Actor' }, media: [{ id: 'm', title: 'Film', media_type: 'movie' }] }
  const root = await mount(t, ActorScreen, { personId: 'p' })
  const cell = one(root.container, 'Poster').parent
  assert.equal(cell.props.style.width, `${100 / 6}%`)
  assert.equal(cell.props.style.flex, undefined)
})

test('the top row is a focus guide on Apple TV, so Up from any card reaches Now playing, and it offers Back only on an empty page', async (t) => {
  t.after(() => { platform.OS = 'android' })
  person = { person: { id: 'p', name: 'Actor' }, media: [{ id: 'm', title: 'Film', media_type: 'movie' }] }
  const topRow = (root) => one(root.container, 'NowPlaying').parent
  const android = await mount(t, ActorScreen, { personId: 'p' })
  assert.equal(topRow(android).type, 'View')
  platform.OS = 'ios'
  const apple = await mount(t, ActorScreen, { personId: 'p' })
  assert.deepEqual([topRow(apple).type, topRow(apple).props.autoFocus], ['Guide', true])
  assert.equal(all(topRow(apple), 'NowPlaying').length, 1)
  assert.equal(all(topRow(apple), 'Button').length, 0)
  person = { person: { id: 'q', name: 'Nobody' }, media: [] }
  const empty = await mount(t, ActorScreen, { personId: 'q' })
  const back = one(topRow(empty), 'Button')
  assert.deepEqual([back.props.label, back.props.hasTVPreferredFocus], ['common.back', true])
})

test('the first grid row scrolls only as far as it needs to show whole, and later rows snap to the centre', async (t) => {
  const media = Array.from({ length: 7 }, (_, i) => ({ id: `m${i}`, title: `Film ${i}`, media_type: 'movie' }))
  person = { person: { id: 'p', name: 'Actor' }, media }
  const root = await mount(t, ActorScreen, { personId: 'p' })
  const snaps = all(root.container, 'Poster').map((poster) => poster.parent.props.scrollSnapAlign)
  assert.deepEqual(snaps, ['end', 'end', 'end', 'end', 'end', 'end', 'center'])
})

test('the heading above the titles carries their number, with a zero for an actor without any', async (t) => {
  for (const titles of [2, 0]) {
    person = { person: { id: `p${titles}`, name: 'Actor' }, media: Array.from({ length: titles }, (_, i) => ({ id: `m${i}`, title: 'Film', media_type: 'movie' })) }
    const root = await mount(t, ActorScreen, { personId: `p${titles}` })
    const heading = one(root.container, (node) => node.type === 'Text' && node.props.variant === 'section')
    assert.deepEqual([heading.props.children[0], one(heading, (node) => node.props.variant === 'secondary').props.children], ['search.sectionTitles', titles])
  }
})

test('the artist page asks for the albums by name and shows no picture rather than the cover of an album below', async (t) => {
  albums = [
    { id: 'newest', title: 'Newest', media_type: 'music' },
    { id: 'older', title: 'Older', media_type: 'music', poster_url: 'older.jpg' },
  ]
  artist = { name: 'ABBA', biography: 'Bio' }
  const root = await mount(t, ArtistScreen, { artistName: 'ABBA' })
  assert.deepEqual(calls, [['albums', 'ABBA'], ['artist', 'ABBA']])
  const list = one(root.container, 'List')
  assert.equal(all(list, 'Image').length, 0)
  assert.equal(all(list, 'Overview').length, 1)
  assert.deepEqual(all(list, 'Poster').map((poster) => poster.props.square), [true, true])
})

test('the catalogue picture of an artist wins over the album covers', async (t) => {
  albums = [{ id: 'album', title: 'Album', media_type: 'music', poster_url: 'album.jpg' }]
  artist = { name: 'ABBA', thumb_url: 'thumb.jpg' }
  const root = await mount(t, ArtistScreen, { artistName: 'ABBA' })
  assert.equal(one(one(root.container, 'List'), 'Image').props.source.uri, 'thumb.jpg')
})

test('a music album links its artist while an audiobook author stays plain text', async (t) => {
  const opened = []
  detail = { id: 'gold', title: 'Gold', media_type: 'music', album_artist: 'ABBA', files: [] }
  const album = await mount(t, AlbumScreen, { mediaId: 'gold', onPlay() {}, onOpenArtist: (name) => opened.push(name) })
  const link = one(album.container, 'Link')
  assert.equal(link.props.label, 'ABBA')
  await act(async () => link.props.onPress())
  assert.deepEqual(opened, ['ABBA'])

  detail = { id: 'book', title: 'Book', media_type: 'audiobook', album_artist: 'Author', files: [] }
  const book = await mount(t, AlbumScreen, { mediaId: 'book', onPlay() {}, onOpenArtist: (name) => opened.push(name) })
  assert.equal(all(book.container, 'Link').length, 0)
  assert.equal(all(book.container, (n) => n.type === 'Text' && n.props.children === 'Author').length, 1)
})

test('the album column ends inside the overscan band, with the cover taking what the facts and the three overview lines leave', async (t) => {
  t.after(() => { windowHeight = 1080 })
  const column = async (height, factsHeight) => {
    windowHeight = height
    detail = { id: `album-${height}-${factsHeight}`, title: 'Book', media_type: 'audiobook', poster_url: 'book.jpg', overview: 'A long overview.', files: [] }
    const album = await mount(t, AlbumScreen, { mediaId: detail.id, onPlay() {}, onOpenArtist() {} })
    const facts = one(album.container, (node) => node.type === 'View' && typeof node.props.onLayout === 'function')
    await act(async () => facts.props.onLayout({ nativeEvent: { layout: { height: factsHeight } } }))
    const cover = all(album.container, 'Image').find((image) => image.props.blurRadius === undefined).parent.props.style[1].width
    const overview = all(album.container, (node) => node.type === 'Text' && node.props.children === 'A long overview.').length === 1
    return [cover, overview]
  }
  const reserve = 16 + 3 * 20
  assert.deepEqual(await column(540, 200), [540 - 2 * 27 - 200 - reserve, true], 'the cover shrinks so the overview fits')
  assert.deepEqual(await column(540, 260), [540 - 2 * 27 - 260, false], 'below the cover floor the overview stays out and the cover takes its room')
  assert.deepEqual(await column(1080, 200), [300, true], 'a tall screen keeps the largest cover')
  assert.deepEqual(await column(540, 400), [180, false], 'the cover never goes below its floor')
})

test('the actions follow the facts and the overview, cut to three lines, comes after them without a Back button', async (t) => {
  detail = { id: 'book-order', title: 'Book', media_type: 'audiobook', album_artist: 'Author', overview: 'A long overview.', files: [{ id: 'c1', duration_seconds: 60 }] }
  const album = await mount(t, AlbumScreen, { mediaId: 'book-order', onPlay() {}, onOpenArtist() {} })
  const column = one(album.container, 'Scroll').children
  const overview = one(album.container, (node) => node.type === 'Text' && node.props.children === 'A long overview.')
  const actions = one(album.container, (node) => node.type === 'View' && all(node, 'Button').length === 2 && node.parent.type === 'Scroll')
  assert.ok(column.indexOf(actions) < column.indexOf(overview))
  assert.equal(overview.props.numberOfLines, 3)
  assert.deepEqual(all(actions, 'Button').map((button) => button.props.label), ['audiobook.playAudiobook', 'watched.markFinished'])
  assert.equal(all(album.container, (node) => node.type === 'Button' && node.props.label === 'common.back').length, 0)
})

test('an album lies over its own blurred cover', async (t) => {
  detail = { id: 'blur', title: 'Gold', media_type: 'music', poster_url: 'gold.jpg', files: [] }
  const album = await mount(t, AlbumScreen, { mediaId: 'blur', onPlay() {}, onOpenArtist() {} })
  const blurred = one(album.container, (node) => node.type === 'Image' && node.props.blurRadius > 0)
  assert.equal(blurred.props.source.uri, 'gold.jpg')
  assert.equal(blurred.parent.type, 'Fade')
})

const track = (id, missing) => ({ id, title: id, duration_seconds: 60, missing_since: missing ? '2026-12-01T00:00:00Z' : null })

test('an album with a gone track plays the others from the first one that is there, and one with every track gone offers no Play', async (t) => {
  t.after(() => { states = [] })
  const played = []
  const open = async (id, files) => {
    detail = { id, title: 'Gold', media_type: 'music', files }
    const root = await mount(t, AlbumScreen, { mediaId: id, onOpenArtist() {}, onPlay: (queue, index) => played.push([queue.map((entry) => entry.mediaFileId), index, queue[index].resumeSeconds]) })
    return { root, play: () => all(root.container, 'Button')[0].props, rows: () => all(root.container, 'Track') }
  }
  const album = await open('partly-gone', [track('t1', true), track('t2'), track('t3'), track('t4', true), track('t5')])
  assert.deepEqual([album.play().disabled, album.play().label], [false, 'musicAlbum.playAlbum'])
  await act(async () => album.play().onPress())
  await act(async () => album.rows()[4].props.onPress())
  await act(async () => album.rows()[3].props.onPress())
  assert.deepEqual(played, [[['t2', 't3', 't5'], 0, 0], [['t2', 't3', 't5'], 2, 0]], 'a row that is gone starts nothing')
  assert.deepEqual(album.rows().map((row) => row.props.unavailable), [true, false, false, true, false])

  states = [{ media_file_id: 't2', watched: true }]
  const resumed = await open('partly-heard', [track('t1', true), track('t2'), track('t3')])
  assert.equal(resumed.play().label, 'detailCommon.resume')
  await act(async () => resumed.play().onPress())
  assert.deepEqual(played.at(-1).slice(0, 2), [['t2', 't3'], 1])

  const gone = await open('all-gone', [track('t1', true), track('t2', true)])
  assert.equal(gone.play().disabled, true)
})

const PAGES = {
  actor: [ActorScreen, 'personId', (name) => ({ person: { id: name, name }, media: [{ id: name, title: name, media_type: 'movie' }] })],
  artist: [ArtistScreen, 'artistName', (name) => [{ id: name, title: name, media_type: 'music' }]],
  'book series': [BookSeriesScreen, 'seriesName', (name) => ({ media: [{ id: name, title: name, media_type: 'audiobook' }] })],
  album: [AlbumScreen, 'mediaId', (name) => ({ id: name, title: name, media_type: 'music', files: [track(name)] })],
}
const shownTitles = (root) => [...all(root.container, 'Poster').map((poster) => poster.props.title), ...all(root.container, 'Track').map((row) => row.props.track.title)]

for (const [page, [Screen, idProp, answer]] of Object.entries(PAGES)) {
  test(`Retry loads the ${page} page again after a failure`, async (t) => {
    t.after(() => { answers = null })
    answers = async () => { throw new Error('offline') }
    const root = await mount(t, Screen, { [idProp]: 'one', onPlay() {}, onOpenArtist() {} })
    const error = one(root.container, 'Error').props
    assert.deepEqual([typeof error.onRetry, typeof error.onBack], ['function', 'function'])
    answers = async (name) => answer(name)
    stateCalls = 0
    await act(async () => error.onRetry())
    assert.equal(all(root.container, 'Error').length, 0)
    assert.deepEqual(shownTitles(root), ['one'])
    assert.equal(stateCalls, page === 'album' ? 1 : 0, 'an album asks for its resume point again as well')
  })

  test(`the ${page} page drops the answer for a page the viewer has left`, async (t) => {
    t.after(() => { answers = null })
    const waiting = {}
    answers = (name) => new Promise((resolve) => { waiting[name] = () => act(async () => resolve(answer(name))) })
    const root = await mount(t, Screen, { [idProp]: 'one', onPlay() {}, onOpenArtist() {} })
    await act(async () => root.render(React.createElement(Screen, { onBack() {}, onOpenMedia() {}, onPlay() {}, onOpenArtist() {}, [idProp]: 'two' })))
    await waiting.two()
    await waiting.one()
    assert.deepEqual(shownTitles(root), ['two'])
  })
}

test('the listening state of an album the viewer has left does not replace the one on screen', async (t) => {
  t.after(() => { answers = null; states = [] })
  const waiting = {}
  answers = async (name) => PAGES.album[2](name)
  states = (name) => new Promise((resolve) => { waiting[name] = () => act(async () => resolve([{ media_file_id: name, watched: true }])) })
  const root = await mount(t, AlbumScreen, { mediaId: 'one', onPlay() {}, onOpenArtist() {} })
  await act(async () => root.render(React.createElement(AlbumScreen, { mediaId: 'two', onBack() {}, onPlay() {}, onOpenArtist() {} })))
  await waiting.two()
  await waiting.one()
  assert.equal(one(root.container, 'Track').props.state?.watched, true)
})

test('an album that cannot be refreshed stays on screen', async (t) => {
  t.after(() => { answers = null })
  detail = { id: 'kept', title: 'Gold', media_type: 'music', files: [track('one')] }
  const first = await mount(t, AlbumScreen, { mediaId: 'kept', onPlay() {}, onOpenArtist() {} })
  await act(async () => first.unmount())
  answers = async () => { throw new Error('offline') }
  const again = await mount(t, AlbumScreen, { mediaId: 'kept', onPlay() {}, onOpenArtist() {} })
  assert.equal(all(again.container, 'Error').length, 0)
  assert.deepEqual(shownTitles(again), ['one'])
})

test('a book series without books says so and focuses Back', async (t) => {
  t.after(() => { answers = null })
  answers = async () => ({ media: [] })
  const root = await mount(t, BookSeriesScreen, { seriesName: 'empty' })
  assert.equal(all(root.container, (node) => node.type === 'Text' && node.props.children === 'grid.noMedia').length, 1)
  const back = one(root.container, 'Button')
  assert.deepEqual([back.props.label, back.props.hasTVPreferredFocus], ['common.back', true])
})
