// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps the series and detail pages on what the viewer chose, whichever order a slow server answers in, and out of reach under an open sheet

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
test.mock.module('react-native', { exports: {
  View: 'View', Image: 'Image', ScrollView: 'ScrollView', TVFocusGuideView: 'Guide', Platform: { OS: 'android' },
  Dimensions: { get: () => ({ width: 960, height: 540 }) }, StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  useWindowDimensions: () => ({ width: 960, height: 540 }),
  FlatList: ({ data, renderItem, ListHeaderComponent, ListEmptyComponent, ListFooterComponent, keyExtractor }) => React.createElement('Rows', null,
    ListHeaderComponent, data.length === 0 && ListEmptyComponent,
    data.map((item, index) => React.createElement(React.Fragment, { key: keyExtractor(item) }, renderItem({ item, index }))), ListFooterComponent),
} })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })

// Every request waits until the test answers it, so the order of the answers is the test's to choose
let pending = []
const request = (name) => (...args) => new Promise((resolve, reject) => pending.push({ name, args, resolve, reject }))
mock('../src/api.ts', {
  assetUrl: (path) => path, getEpisodes: request('episodes'), getMediaDetail: request('detail'), getMediaPlaybackState: request('states'),
  getSeasons: request('seasons'), getSeriesResume: request('resume'), getUserListsFor: async () => [], getMediaCast: request('cast'), setWatched: async () => {},
})
mock('../src/i18n.ts', { t: (key, params) => (params ? `${key} ${Object.values(params).join()}` : key), formatEndsAt: () => 'later' })
mock('../src/layout.ts', { pagePadding: 24, safeMarginY: 27, textColumnShare: 0.55 })
mock('../src/theme.ts', { colors: {}, focus: {}, motion: {}, radius: {}, space: {}, textStyles: { secondary: {} } })
mock('../src/components/MetaRow.tsx', { MetaRow: 'Meta', MetaText: 'MetaText', MetaPair: 'MetaPair', GenreLinks: 'Genres', RatingBadge: 'Rating', CertificationBadge: 'Certification' })
mock('../src/components/Skeleton.tsx', { Skeleton: 'Skeleton', SkeletonDetail: 'Skeleton' })
let trailerDialog = null
mock('../src/components/ExtrasRail.tsx', { default: 'Extras', useTrailerDialog: () => ({ open() {}, dialog: trailerDialog, refocus: false }) })
mockMotion(test)
for (const [component, host] of [
  ['FocusRow', 'Row'], ['ErrorView', 'Error'], ['Txt', 'Text'], ['OverviewBlock', 'Overview'], ['BackdropScrim', 'Scrim'],
  ['EntityRail', 'People'], ['RelatedRail', 'Related'], ['NowPlayingChip', 'NowPlaying'], ['ListMenu', 'ListMenu'], ['Picture', 'Picture'],
]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
// The claim of Play lasts one render, so every request for the focus is written down
let claims = []
mock('../src/components/FocusButton.tsx', { default: (props) => {
  if (props.hasTVPreferredFocus) claims.push(props.label)
  return React.createElement('Button', props)
} })
mock('../src/components/FocusPressable.tsx', { default: ({ children, ...props }) => React.createElement('Pressable', props, typeof children === 'function' ? children(false) : children) })
const { default: SeriesScreen } = await import('../src/screens/SeriesScreen.tsx')
const { default: DetailScreen } = await import('../src/screens/DetailScreen.tsx')
const { default: CastRail } = await import('../src/components/CastRail.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')

const seasons = [{ id: 's1', season_number: 1 }, { id: 's2', season_number: 2 }]
const resumeAt = (season, number) => ({
  media_file_id: `file-${season}-${number}`, episode_id: `s${season}e${number}`, season_number: season, episode_number: number, episode_title: 'Part', position_seconds: 60, status: 'resume',
})
const episode = (season, number) => ({ id: `s${season}e${number}`, title: `Season ${season} part ${number}`, episode_number: number, media_file_id: `file-${season}-${number}` })

async function mount(t, Screen, props = {}) {
  pending = []
  claims = []
  clearScreenCaches()
  const played = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(Screen, {
    mediaId: 'title', title: 'Title', onBack() {}, onPlay: (...args) => played.push(args), onPlayExtra() {}, onOpenPerson() {}, onOpenMedia() {}, ...props,
  })))
  t.after(async () => { await act(async () => root.unmount()); trailerDialog = null; clearScreenCaches() })
  const take = (name) => {
    const index = pending.findIndex((entry) => entry.name === name)
    assert.notEqual(index, -1, `the page asks for its ${name}`)
    return pending.splice(index, 1)[0]
  }
  const button = (label) => all(root.container, (node) => node.type === 'Button' && node.props.label === label)[0]
  return {
    root, played, take, button,
    answer: async (name, value) => { const entry = take(name); await act(async () => entry.resolve(value)) },
    refuse: async (name) => { const entry = take(name); await act(async () => entry.reject(new Error('offline'))) },
    preferred: () => all(root.container, (node) => node.type === 'Button' && node.props.hasTVPreferredFocus).map((node) => node.props.label),
    texts: () => all(root.container, 'Text').map((node) => [].concat(node.props.children).join('')),
    press: (label) => act(async () => button(label).props.onPress()),
  }
}

test('episodes that answer after the viewer moved on to another season never show under its tab', async (t) => {
  const page = await mount(t, SeriesScreen)
  await page.answer('states', [])
  await page.answer('resume', null)
  await page.answer('detail', { id: 'title', title: 'Title' })
  await page.answer('seasons', seasons)
  const first = page.take('episodes')
  assert.deepEqual(first.args, ['title', 1])
  const pill = all(page.root.container, (node) => node.type === 'Pressable' && node.props.accessibilityState?.selected === false)[0]
  await act(async () => pill.props.onPress())
  const second = page.take('episodes')
  assert.deepEqual(second.args, ['title', 2])
  await act(async () => second.resolve([episode(2, 1)]))
  await act(async () => first.resolve([episode(1, 1)]))
  assert.ok(page.texts().includes('1. Season 2 part 1'))
  assert.equal(page.texts().includes('1. Season 1 part 1'), false)
})

test('a channel with the newest video on top opens its newest year, under the year alone', async (t) => {
  const page = await mount(t, SeriesScreen)
  await page.answer('states', [])
  await page.answer('resume', resumeAt(1, 1))
  await page.answer('seasons', [...seasons].reverse())
  assert.equal(pending.some((entry) => entry.name === 'episodes'), false, 'no year opens before the order is known')
  await page.answer('detail', { id: 'title', title: 'Title', newest_first: true })
  assert.deepEqual(page.take('episodes').args, ['title', 2])
  const pills = all(page.root.container, (node) => node.type === 'Pressable' && node.props.accessibilityState?.selected !== undefined)
  assert.deepEqual(pills.map((pill) => all(pill, 'Text').map((node) => [].concat(node.props.children).join('')).join('')), ['2', '1'])
})

test('Retry asks for the resume point again, waits for it before it opens a season, and Play takes the focus', async (t) => {
  const page = await mount(t, SeriesScreen)
  for (const name of ['states', 'resume', 'detail', 'seasons']) await page.refuse(name)
  await act(async () => one(page.root.container, 'Error').props.onRetry())
  await page.answer('detail', { id: 'title', title: 'Title' })
  await page.answer('seasons', seasons)
  assert.equal(pending.some((entry) => entry.name === 'episodes'), false, 'no season opens before the resume point is known')
  await page.answer('states', [{ media_file_id: 'file-2-1', watched: true }])
  await page.answer('resume', resumeAt(2, 2))
  assert.deepEqual(page.take('episodes').args, ['title', 2])
  assert.deepEqual([...new Set(claims)], ['player.resumeTitle S2 E2'], 'the button names the episode it plays')
  await page.press('player.resumeTitle S2 E2')
  assert.equal(page.played[0][0], 'file-2-2')
})

test('a Play button that got ready behind the error page still takes the focus after Retry', async (t) => {
  const page = await mount(t, SeriesScreen)
  await page.answer('states', [])
  await page.answer('seasons', seasons)
  await page.refuse('detail')
  await page.answer('resume', resumeAt(1, 1))
  assert.equal(all(page.root.container, 'Error').length, 1)
  assert.deepEqual(claims, [])
  await act(async () => one(page.root.container, 'Error').props.onRetry())
  assert.deepEqual([...new Set(claims)], ['player.resumeTitle S1 E1'])
})

for (const [name, Screen] of [['series', SeriesScreen], ['detail', DetailScreen]]) {
  test(`an open list sheet or trailer takes the ${name} page out of the focus search, so a Play button that loads late cannot pull the focus away`, async (t) => {
    const page = await mount(t, Screen)
    await page.answer('detail', { id: 'title', title: 'Title', files: [] })
    const background = () => all(page.root.container, 'Guide').find((guide) => all(guide, 'NowPlaying').length > 0)
    assert.equal(background().props.focusable, true)
    await page.press('addToList.add')
    assert.equal(background().props.focusable, false)
    assert.equal(all(background(), 'ListMenu').length, 0, 'the sheet itself stays reachable')
    await act(async () => one(page.root.container, 'ListMenu').props.onClose())
    assert.equal(background().props.focusable, true)
    assert.equal(page.button('addToList.add').props.hasTVPreferredFocus, true)
    trailerDialog = React.createElement('Trailer')
    await page.press('addToList.add')
    assert.equal(all(background(), 'Trailer').length, 0)
    assert.equal(background().props.focusable, false)
  })
}

test('a title without files gives the focus to Add to list, and one with a file to Play', async (t) => {
  const bare = await mount(t, DetailScreen)
  await bare.answer('detail', { id: 'title', title: 'Title', files: [] })
  assert.deepEqual(bare.preferred(), ['addToList.add'])
  const film = await mount(t, DetailScreen)
  await film.answer('detail', { id: 'title', title: 'Title', files: [{ id: 'file', duration_seconds: 60 }] })
  assert.deepEqual(film.preferred(), ['common.play'])
})

test('the cast of the title before never replaces the cast of the one on screen', async (t) => {
  const rail = await mount(t, CastRail)
  const earlier = rail.take('cast')
  await act(async () => rail.root.render(React.createElement(CastRail, { mediaId: 'next', title: 'Cast', onOpenPerson() {} })))
  await rail.answer('cast', [{ person_id: 'new', name: 'New' }])
  await act(async () => earlier.resolve([{ person_id: 'old', name: 'Old' }]))
  assert.deepEqual(one(rail.root.container, 'People').props.cards.map((card) => card.key), ['new'])
})

test('a series without a playable episode gives the focus to its list button, and only once everything has answered', async (t) => {
  const page = await mount(t, SeriesScreen)
  await page.answer('states', [])
  await page.answer('resume', null)
  await page.answer('detail', { id: 'title', title: 'Title' })
  await page.answer('seasons', seasons)
  assert.deepEqual(claims, [], 'an episode can still turn up')
  await page.answer('episodes', [{ id: 's1e1', title: 'Announced', episode_number: 1 }])
  assert.deepEqual([...new Set(claims)], ['addToList.add'])
  const empty = await mount(t, SeriesScreen)
  await empty.answer('states', [])
  await empty.answer('resume', null)
  await empty.answer('seasons', [])
  await empty.answer('detail', { id: 'title', title: 'Title' })
  assert.deepEqual([...new Set(claims)], ['addToList.add'])
})

test('Play of another season leaves the focus where the viewer is', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = await mount(t, SeriesScreen)
  await page.answer('states', [])
  await page.answer('resume', null)
  await page.answer('detail', { id: 'title', title: 'Title' })
  await page.answer('seasons', seasons)
  await page.answer('episodes', [])
  await act(async () => t.mock.timers.tick(400))
  claims = []
  const pill = all(page.root.container, (node) => node.type === 'Pressable' && node.props.accessibilityState?.selected === false)[0]
  await act(async () => pill.props.onPress())
  await page.answer('episodes', [episode(2, 1)])
  assert.ok(page.button('common.play') ?? all(page.root.container, 'Button').length > 1)
  assert.deepEqual(claims, [])
})
