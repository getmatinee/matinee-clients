// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the home cache and the focus after Back

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
mock('../src/connectivity.ts', { onServerRecovered: () => () => {} })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.require = () => 'mock-image'
let calls = 0
let finish
let libraryName = 'Adult private library'
let libraryType = 'movie'
let played = []
const playedRequests = []
const mediaRequests = []
let continueItems = []
let details = []
let scrolls = []
const removed = []
let removeAnswer = () => Promise.resolve()
const watchedCalls = []
let afterWatched = () => {}
const platform = { OS: 'android' }

test.mock.module('react-native', { exports: {
  Platform: platform,
  View: 'View', Image: 'Image', Pressable: 'Pressable',
  ScrollView: ({ ref, ...props }) => {
    React.useImperativeHandle(ref, () => ({ scrollTo: (target) => scrolls.push(target.y) }))
    return React.createElement('Scroll', props)
  },
  StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  useWindowDimensions: () => ({ width: 1920, height: 1080 }),
} })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
test.mock.module('expo-linear-gradient', { exports: { LinearGradient: 'Gradient' } })
mock('../src/api.ts', {
  assetUrl: (url) => url,
  getContinueItems: async () => continueItems,
  getLibraries: async () => {
    calls++
    return [{ id: 'library', name: libraryName, library_type: libraryType }]
  },
  getRecentMusic: async (limit) => {
    playedRequests.push(limit)
    return played
  },
  removeFromContinueWatching: (id) => {
    removed.push(id)
    return removeAnswer()
  },
  setWatched: async (...args) => {
    watchedCalls.push(args)
    afterWatched()
  },
  getMediaDetail: async (id) => {
    details.push(id)
    return { id, title: 'Resumed', release_date: '2010-09-27', rating_average: 7.3, overview: 'A dragon.' }
  },
  getLibraryMedia: (libraryId, page, limit, options) => new Promise((resolve) => {
    mediaRequests.push({ libraryId, page, limit, options })
    finish = (media) => resolve({ media, total: 7 })
  }),
})
const { cardTitleGap, firstRailScroll, heroFit, heroRailGap, heroShare, safeMarginY } = await import('../src/layout.ts')
const realTheme = await import('../src/theme.ts')
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/components/HeroBanner.tsx', { HeroBackdrop: 'HeroBackdrop', HeroDetails: 'HeroDetails' })
let nowPlaying = { track: null }
mock('../src/components/MusicSession.tsx', { useNowPlaying: () => nowPlaying })
mock('../src/theme.ts', { colors: {}, focus: realTheme.focus, innerRadius: () => 0, radius: {}, space: realTheme.space, textStyles: realTheme.textStyles })
mock('../src/layout.ts', {
  cardTitleGap, firstRailScroll, heroFit, heroRailGap, heroShare, safeMarginY,
  isAudioType: (type) => type === 'audiobook', pagePadding: 24, railPosterWidth: () => 180, textColumnShare: 0.55,
})
mock('../src/appSettings.ts', { getCachedTVSettings: () => ({ coverSizeStep: 0 }) })
mock('../src/lib/uiSound.ts', { playUiSound: () => {} })
mock('../src/hooks/usePlaybackSummaries.ts', {
  usePlaybackSummaries: () => ({ watchedFor: () => false, progressFor: () => 0, summaries: [] }),
})
mock('../src/components/Skeleton.tsx', { SkeletonRail: 'Skeleton' })
for (const component of ['EntryMenu', 'ErrorView', 'IconButton', 'FocusPressable', 'FocusRow', 'Notice', 'NowPlayingChip', 'PosterCard', 'ProfileAvatar', 'Rail', 'Txt']) {
  mock(`../src/components/${component}.tsx`, { default: component })
}
const { default: HomeScreen, focusAfterRemoval } = await import('../src/screens/HomeScreen.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')

test('late adult home data stays out of a new account or Kids Mode home', async (t) => {
  let first
  let second
  t.after(async () => {
    await act(async () => { first?.unmount(); second?.unmount() })
    clearScreenCaches()
  })
  first = createRoot()
  await act(async () => first.render(React.createElement(HomeScreen, {})))
  assert.equal(calls, 1)
  assert.equal(typeof finish, 'function')
  await act(async () => first.unmount())
  first = null
  clearScreenCaches()
  libraryName = 'Child library'
  await act(async () => finish([{ id: 'adult-film', title: 'Adult private film', media_type: 'movie' }]))
  second = createRoot()
  await act(async () => second.render(React.createElement(HomeScreen, {})))
  assert.equal(calls, 2)
  assert.equal(all(second.container, 'Skeleton').length, 2)
  await act(async () => finish([{ id: 'child-film', title: 'Child film', media_type: 'movie' }]))
  const rails = all(second.container, 'Rail')
  assert.ok(rails.some((rail) => rail.props.data.some((item) => item.id === 'child-film')))
  assert.ok(!rails.some((rail) => rail.props.data.some((item) => item.id === 'adult-film')))
})

test('one listing request per library fills both its tile count and its recently added rail', async (t) => {
  mediaRequests.length = 0
  clearScreenCaches()
  const root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  assert.deepEqual(mediaRequests, [{ libraryId: 'library', page: 1, limit: 12, options: { sort: 'created_at', order: 'desc' } }])
  const libraries = all(root.container, 'Rail').find((rail) => rail.props.title === 'nav.libraries')
  assert.equal(libraries.props.data[0].row.total, 7)
  assert.deepEqual(libraries.props.data[0].row.recent.map((item) => item.id), ['film'])
})

test('only a server with a music library is asked for the played albums, and Back to Home returns to the album the viewer left', async (t) => {
  clearScreenCaches()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  playedRequests.length = 0
  let root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    libraryType = 'movie'
    played = []
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([]))
  assert.deepEqual(playedRequests, [], 'a server without music is not asked')
  assert.equal(all(root.container, 'Rail').some((rail) => rail.props.title === 'home.recentlyPlayed'), false)
  await act(async () => root.unmount())

  clearScreenCaches()
  libraryType = 'music'
  played = [{ id: 'one', title: 'One', media_type: 'music' }, { id: 'two', title: 'Two', media_type: 'music' }]
  root = createRoot()
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([]))
  assert.deepEqual(playedRequests, [12])
  const titles = all(root.container, 'Rail').map((rail) => rail.props.title)
  assert.equal(titles.indexOf('home.recentlyPlayed'), titles.indexOf('nav.libraries') + 1, 'the played albums follow the libraries')
  const rail = all(root.container, 'Rail').find((entry) => entry.props.title === 'home.recentlyPlayed')
  assert.deepEqual(rail.props.data.map((item) => item.id), ['one', 'two'])
  const card = rail.props.renderItem(rail.props.data[1], 1, false)
  assert.equal(card.props.square, true)
  await act(async () => card.props.onFocusChange())
  await act(async () => root.unmount())

  root = createRoot()
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  assert.deepEqual(playedRequests, [12], 'the cached home is shown without a second request')
  const back = all(root.container, 'Rail').find((entry) => entry.props.title === 'home.recentlyPlayed')
  assert.deepEqual([back.props.initialFocus, back.props.initialIndex], [true, 1])
})

test('a poster that stands in for a missing backdrop reaches the hero marked as blurred', async (t) => {
  clearScreenCaches()
  continueItems = [{ media_file_id: 'file', media_id: 'resumed', title: 'Resumed', media_type: 'movie', poster_url: 'poster.jpg' }]
  const root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    continueItems = []
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie', backdrop_url: 'backdrop.jpg', poster_url: 'film.jpg' }]))
  const hero = () => one(root.container, 'HeroBackdrop').props.item
  assert.deepEqual([hero().backdropUrl, hero().blurred], ['backdrop.jpg', false])
  const watching = all(root.container, 'Rail').find((rail) => rail.props.title === 'home.continueWatching')
  await act(async () => {
    watching.props.renderItem(continueItems[0], 0, false).props.onFocusChange()
    await new Promise((resolve) => setTimeout(resolve, 200))
  })
  assert.deepEqual([hero().backdropUrl, hero().blurred], ['poster.jpg', true])
})

async function home(t, os, resumed) {
  platform.OS = os
  clearScreenCaches()
  scrolls = []
  continueItems = resumed ? [{ media_file_id: 'file', media_id: 'resumed', title: 'Resumed', media_type: 'movie', poster_url: 'poster.jpg' }] : []
  const root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    platform.OS = 'android'
    continueItems = []
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie', backdrop_url: 'backdrop.jpg' }]))
  const rail = (title) => all(root.container, 'Rail').find((entry) => entry.props.title === title)
  const snaps = () => Object.fromEntries(all(root.container, 'Rail').map((entry) => [entry.props.title, entry.props.snapOffset]))
  const layout = async (bar, first) => {
    await act(async () => one(root.container, 'FocusRow').props.onLayout({ nativeEvent: { layout: bar } }))
    await act(async () => rail(first.title).props.onLayout({ nativeEvent: { layout: first } }))
  }
  return { page: one(root.container, 'Scroll'), snaps, rail, layout, tree: root.container }
}

for (const os of ['android', 'ios']) {
  test(`on ${os === 'ios' ? 'Apple TV' : 'Android TV'} the hero block shrinks until the whole first rail fits with the page at its top`, async (t) => {
    const page = await home(t, os, true)
    assert.equal(page.page.props.snapToAlignment, 'item')
    await page.layout({ y: 27, height: 54 }, { title: 'home.continueWatching', y: 453, height: 600 })
    const fit = heroFit({ viewport: 1080, topBarBottom: 81, railHeight: 600, eyebrow: false })
    assert.equal(fit.fits, true)
    assert.equal(one(page.tree, 'HeroDetails').parent.parent.props.style[1].height, 1080 - safeMarginY - 600 - heroRailGap, 'the rail ends at the bottom safe margin')
    assert.equal(page.rail('home.continueWatching').props.snapOffset, 453, 'every card of the first rail keeps the page at its top')
    assert.deepEqual(scrolls, [0])
    assert.deepEqual([one(page.tree, 'HeroDetails').props.titleRole, one(page.tree, 'HeroDetails').props.overviewLines], [fit.titleRole, fit.overviewLines])
    assert.equal(one(page.tree, 'HeroBackdrop').props.height, Math.round(1080 * heroShare), 'the backdrop keeps its full share behind the page')
  })
}

test('a first rail too tall for any hero text falls back to a snap that takes the top bar off the screen entirely', async (t) => {
  const page = await home(t, 'android', true)
  await page.layout({ y: 27, height: 54 }, { title: 'home.continueWatching', y: 618, height: 900 })
  assert.equal(one(page.tree, 'HeroDetails').parent.parent.props.style[1].height, Math.round(1080 * heroShare))
  const target = firstRailScroll({ railTop: 618, railHeight: 900, viewport: 1080, topBarBottom: 81 })
  assert.equal(page.rail('home.continueWatching').props.snapOffset, 618 - target)
})

test('the first rail that has cards holds the page at its top, which is the libraries when nothing is resumed, and every rail below rests inside the top safe margin', async (t) => {
  const page = await home(t, 'android', false)
  await page.layout({ y: 27, height: 54 }, { title: 'nav.libraries', y: 300, height: 210 })
  assert.deepEqual(page.snaps(), {
    'home.continueWatching': safeMarginY, 'home.continueListening': safeMarginY, 'nav.libraries': 300, 'home.recentlyAddedIn': safeMarginY,
  })
})

test('the backdrop dims only once the focus has left the first rail downwards, and lights up again above it', async (t) => {
  const page = await home(t, 'android', true)
  const dimmed = () => one(page.tree, 'HeroBackdrop').props.dimmed
  assert.equal(dimmed(), false)
  const libraries = page.rail('nav.libraries')
  await act(async () => libraries.props.renderItem(libraries.props.data[0], 0, false).props.onFocus())
  assert.equal(dimmed(), true)
  const watching = page.rail('home.continueWatching')
  await act(async () => watching.props.renderItem(watching.props.data[0], 0, false).props.onFocusChange())
  assert.equal(dimmed(), false)
  await act(async () => libraries.props.renderItem(libraries.props.data[0], 0, false).props.onFocus())
  await act(async () => all(one(page.tree, 'FocusRow'), 'IconButton')[0].props.onFocus())
  assert.equal(dimmed(), false)
})

test('the top bar is a focus row inside the block that snaps the page to its start, with Now playing before Search', async (t) => {
  const { tree } = await home(t, 'ios', true)
  const bar = one(tree, 'FocusRow')
  assert.equal(all(bar, 'NowPlayingChip').length, 1)
  assert.deepEqual(all(bar, 'IconButton').map((button) => button.props.accessibilityLabel), ['tv.searchTitle', 'topbar.settings'])
  assert.equal(bar.parent.props.scrollSnapAlign, 'start')
})

test('the hero leaves out its rail name when that rail sits right under it, and keeps it for a title from further down', async (t) => {
  const page = await home(t, 'android', true)
  const watching = page.rail('home.continueWatching')
  await act(async () => {
    watching.props.renderItem(continueItems[0], 0, false).props.onFocusChange()
    await new Promise((resolve) => setTimeout(resolve, 200))
  })
  await act(async () => {})
  assert.equal(one(page.tree, 'HeroBackdrop').props.item.eyebrow, 'home.continueWatching')
  assert.equal(one(page.tree, 'HeroDetails').props.item.eyebrow, undefined)
  const recent = page.rail('home.recentlyAddedIn')
  await act(async () => {
    recent.props.renderItem(recent.props.data[0], 0, false).props.onFocusChange()
    await new Promise((resolve) => setTimeout(resolve, 200))
  })
  assert.equal(one(page.tree, 'HeroDetails').props.item.eyebrow, 'home.recentlyAddedIn')
})

const resumed = (id) => ({ media_file_id: id, media_id: id, title: id, media_type: 'movie', poster_url: `${id}.jpg` })
const focusOf = (root) => all(root.container, 'Rail').map((entry) => [entry.props.title, entry.props.initialFocus, entry.props.initialIndex])
const railIn = (root, title) => all(root.container, 'Rail').find((entry) => entry.props.title === title)

test('Back to Home focuses the top bar button the viewer left, and the chip only while music plays', async (t) => {
  clearScreenCaches()
  // The armed focus request is dropped in a timer, which must not fire between the render and the assertion
  t.mock.timers.enable({ apis: ['setTimeout'] })
  continueItems = [resumed('a')]
  let root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    continueItems = []
    nowPlaying = { track: null }
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  const settings = () => all(one(root.container, 'FocusRow'), 'IconButton')[1]
  await act(async () => settings().props.onFocus())
  await act(async () => root.unmount())
  root = createRoot()
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  assert.equal(settings().props.hasTVPreferredFocus, true)
  assert.equal(focusOf(root)[0][1], false, 'the first rail leaves the focus to Settings')
  nowPlaying = { track: { title: 'Song' } }
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => one(root.container, 'NowPlayingChip').props.onFocus())
  await act(async () => root.unmount())
  nowPlaying = { track: null }
  root = createRoot()
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  assert.equal(focusOf(root)[0][1], true, 'a chip that is gone hands the focus back to the first card')
})

test('Back to Home focuses the library tile the viewer left rather than the first card', async (t) => {
  clearScreenCaches()
  // The armed focus request is dropped in a timer, which must not fire between the render and the assertion
  t.mock.timers.enable({ apis: ['setTimeout'] })
  continueItems = [resumed('a'), resumed('b')]
  let root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    continueItems = []
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  assert.deepEqual(focusOf(root)[0], ['home.continueWatching', true, undefined], 'a first visit starts at the first card')
  const libraries = railIn(root, 'nav.libraries')
  await act(async () => libraries.props.renderItem(libraries.props.data[1], 1, false).props.onFocus())
  await act(async () => root.unmount())
  root = createRoot()
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  assert.deepEqual(focusOf(root).slice(0, 3), [
    ['home.continueWatching', false, undefined], ['home.continueListening', false, undefined], ['nav.libraries', true, 1],
  ])
})

test('a refresh that reorders Continue watching keeps the focus on the title the viewer left, and a title that is gone falls back to the first card', async (t) => {
  clearScreenCaches()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  continueItems = [resumed('a'), resumed('b')]
  let root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    continueItems = []
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  const watching = railIn(root, 'home.continueWatching')
  await act(async () => watching.props.renderItem(watching.props.data[0], 0, false).props.onFocusChange())
  await act(async () => root.unmount())

  t.mock.timers.tick(120000)
  continueItems = [resumed('c'), resumed('b'), resumed('a')]
  root = createRoot()
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  assert.deepEqual(railIn(root, 'home.continueWatching').props.data.map((item) => item.media_file_id), ['c', 'b', 'a'])
  assert.deepEqual(focusOf(root)[0], ['home.continueWatching', true, 2], 'the refreshed rail keeps the focus on the same title at its new place')
  await act(async () => root.unmount())

  t.mock.timers.tick(120000)
  continueItems = [resumed('c')]
  root = createRoot()
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  assert.deepEqual(focusOf(root)[0], ['home.continueWatching', true, undefined], 'a finished title gives the focus to the first card')
})

test('a resumed episode puts its code and the minutes left in the hero, and its detail fills in the year, rating and overview', async (t) => {
  details = []
  clearScreenCaches()
  continueItems = [{
    media_file_id: 'file', media_id: 'series', title: 'Show', media_type: 'tv_series', backdrop_url: 'show.jpg',
    season_number: 2, episode_number: 3, current_time_seconds: 600, duration_seconds: 2400,
  }]
  const root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    continueItems = []
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([]))
  const watching = all(root.container, 'Rail').find((rail) => rail.props.title === 'home.continueWatching')
  await act(async () => {
    watching.props.renderItem(continueItems[0], 0, false).props.onFocusChange()
    await new Promise((resolve) => setTimeout(resolve, 200))
  })
  await act(async () => {})
  const hero = one(root.container, 'HeroBackdrop').props.item
  assert.deepEqual(details, ['series'])
  assert.deepEqual(
    [hero.eyebrow, hero.episode, hero.runtimeMinutes, hero.minutesLeft, hero.year, hero.rating, hero.overview],
    ['home.continueWatching', 'S2 E3', undefined, 30, '2010', 7.3, 'A dragon.'],
  )
})

test('after a removal the focus goes to the card now at its place, the last card, or the rail below an emptied row', () => {
  const cases = [
    ['a middle card hands over to the next one', ['watching', 1, 2, 0], { rail: 'watching', index: 1 }],
    ['the last card hands over to the one before', ['watching', 2, 2, 0], { rail: 'watching', index: 1 }],
    ['an emptied watching row hands over to listening', ['watching', 0, 0, 3], { rail: 'listening', index: 0 }],
    ['an emptied watching row without listening hands over to the libraries', ['watching', 0, 0, 0], { rail: 'libraries', index: 0 }],
    ['an emptied listening row hands over to the libraries below it', ['listening', 0, 0, 0], { rail: 'libraries', index: 0 }],
  ]
  for (const [name, args, expected] of cases) assert.deepEqual(focusAfterRemoval(...args), expected, name)
})

async function removalHome(t, items) {
  clearScreenCaches()
  removed.length = 0
  continueItems = items
  const root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    continueItems = []
    removeAnswer = () => Promise.resolve()
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie', backdrop_url: 'backdrop.jpg' }]))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  const card = (index) => railIn(root, 'home.continueWatching').props.renderItem(railIn(root, 'home.continueWatching').props.data[index], index, false)
  const menu = () => all(root.container, 'EntryMenu')[0]
  const press = (label) => act(async () => menu().props.actions.find((action) => action.label === label).onPress())
  return { root, card, menu, press, remove: () => press('home.removeFromContinueWatching') }
}

test('a long press on a continue card opens a menu whose remove entry drops the card at once and asks the server after', async (t) => {
  const page = await removalHome(t, [resumed('a'), resumed('b'), resumed('c')])
  await act(async () => page.card(1).props.onLongPress())
  assert.equal(page.menu().props.title, 'b')
  assert.deepEqual(page.menu().props.actions.map((action) => action.label), [
    'detailCommon.resume', 'phone.videoPlayFromStart', 'watched.markWatched', 'mediaExtra.moreInfo', 'home.removeFromContinueWatching',
  ])
  let confirm
  removeAnswer = () => new Promise((resolve) => { confirm = resolve })
  await page.remove()
  assert.equal(page.menu(), undefined)
  assert.deepEqual(railIn(page.root, 'home.continueWatching').props.data.map((item) => item.media_id), ['a', 'c'])
  assert.deepEqual(removed, ['b'])
  assert.deepEqual(focusOf(page.root)[0], ['home.continueWatching', true, 1], 'the card now at its place takes the focus')
  await act(async () => confirm())
  assert.equal(one(page.root.container, 'Notice').props.message, 'home.removedFromContinue')
})

test('an episode marked as watched hands the focus to the next episode of its series, and a film to the card at its place', async (t) => {
  const film = [{ id: 'film', title: 'Film', media_type: 'movie' }]
  t.after(() => { afterWatched = () => {} })
  for (const [left, expected] of [[[{ ...resumed('b'), media_file_id: 'b-next' }, resumed('a'), resumed('c')], 0], [[resumed('a'), resumed('c')], 1]]) {
    const page = await removalHome(t, [resumed('a'), resumed('b'), resumed('c')])
    watchedCalls.length = 0
    afterWatched = () => { continueItems = left }
    await act(async () => page.card(1).props.onLongPress())
    await page.press('watched.markWatched')
    await act(async () => finish(film))
    assert.deepEqual(watchedCalls, [['b', true, { mediaFileId: resumed('b').media_file_id }]])
    assert.deepEqual(focusOf(page.root)[0], ['home.continueWatching', true, expected || undefined])
  }
})

test('the menu of an audiobook offers only what its page does not', async (t) => {
  const page = await removalHome(t, [{ ...resumed('book'), media_type: 'audiobook' }])
  const rail = railIn(page.root, 'home.continueListening')
  await act(async () => rail.props.renderItem(rail.props.data[0], 0, false).props.onLongPress())
  assert.deepEqual(page.menu().props.actions.map((action) => action.label), ['mediaExtra.moreInfo', 'home.removeFromContinueListening'])
})

test('a refused removal reloads the row so the card comes back and says the removal failed', async (t) => {
  const page = await removalHome(t, [resumed('a'), resumed('b')])
  const before = calls
  removeAnswer = () => Promise.reject(new Error('404'))
  await act(async () => page.card(0).props.onLongPress())
  await page.remove()
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  assert.equal(calls, before + 1)
  assert.deepEqual(railIn(page.root, 'home.continueWatching').props.data.map((item) => item.media_id), ['a', 'b'])
  assert.deepEqual([one(page.root.container, 'Notice').props.message, one(page.root.container, 'Notice').props.tone], ['home.removeFromContinueFailed', 'error'])
})

test('Back leaves the row alone and gives the focus back to the card that was pressed', async (t) => {
  const page = await removalHome(t, [resumed('a'), resumed('b')])
  await act(async () => page.card(1).props.onLongPress())
  await act(async () => page.menu().props.onClose())
  assert.equal(page.menu(), undefined)
  assert.deepEqual(removed, [])
  assert.deepEqual(focusOf(page.root)[0], ['home.continueWatching', true, 1])
})

test('the exit question keeps the focus while it is open and gives it back to the card the viewer was on', async (t) => {
  const page = await removalHome(t, [resumed('a'), resumed('b')])
  const cover = (covered) => act(async () => page.root.render(React.createElement(HomeScreen, { covered })))
  const requested = () => focusOf(page.root).filter(([, focused]) => focused)
  await act(async () => page.card(1).props.onFocusChange())
  await cover(true)
  assert.deepEqual(requested(), [])
  await cover(false)
  assert.deepEqual(focusOf(page.root)[0], ['home.continueWatching', true, 1])
  await act(async () => new Promise((resolve) => setTimeout(resolve, 450)))
  assert.deepEqual(requested(), [], 'the request ends once the card had it')
})

test('a Home that finishes loading under the exit question leaves the focus there', async (t) => {
  clearScreenCaches()
  const root = createRoot()
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  const cover = (covered) => act(async () => root.render(React.createElement(HomeScreen, { covered })))
  await cover(true)
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  const focused = () => focusOf(root).filter(([, asks]) => asks).map(([title]) => title)
  assert.deepEqual(focused(), [])
  await cover(false)
  assert.deepEqual(focused(), ['nav.libraries'])
})

test('removing the only resumed title takes its picture out of the hero and its rail off the page', async (t) => {
  const page = await removalHome(t, [{ ...resumed('a'), backdrop_url: 'a-backdrop.jpg' }])
  await act(async () => {
    page.card(0).props.onFocusChange()
    await new Promise((resolve) => setTimeout(resolve, 200))
  })
  assert.equal(one(page.root.container, 'HeroBackdrop').props.item.backdropUrl, 'a-backdrop.jpg')
  await act(async () => page.card(0).props.onLongPress())
  await page.remove()
  assert.equal(railIn(page.root, 'home.continueWatching').props.data.length, 0)
  assert.equal(one(page.root.container, 'HeroBackdrop').props.item.backdropUrl, 'backdrop.jpg')
  assert.equal(railIn(page.root, 'nav.libraries').props.initialFocus, true, 'the libraries below take the focus')
})

test('the card asked for after a removal keeps its focus request until the mounted view could see it', async (t) => {
  const page = await removalHome(t, [resumed('a'), resumed('b')])
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await act(async () => page.card(0).props.onLongPress())
  await page.remove()
  await act(async () => t.mock.timers.tick(1))
  assert.deepEqual(focusOf(page.root)[0], ['home.continueWatching', true, undefined], 'a request dropped in the next tick never reaches the view')
  await act(async () => t.mock.timers.tick(400))
  assert.equal(focusOf(page.root)[0][1], false)
})

test('Back to a card in a rail further down opens the page with that rail in view, once', async (t) => {
  clearScreenCaches()
  scrolls = []
  continueItems = [resumed('a')]
  let root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    continueItems = []
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  const recent = railIn(root, 'home.recentlyAddedIn')
  await act(async () => recent.props.renderItem(recent.props.data[0], 0, false).props.onFocusChange())
  await act(async () => root.unmount())
  root = createRoot()
  scrolls = []
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => railIn(root, 'nav.libraries').props.onLayout({ nativeEvent: { layout: { y: 600, height: 200 } } }))
  assert.deepEqual(scrolls, [], 'a rail the viewer did not leave from moves nothing')
  await act(async () => railIn(root, 'home.recentlyAddedIn').props.onLayout({ nativeEvent: { layout: { y: 900, height: 300 } } }))
  await act(async () => railIn(root, 'home.recentlyAddedIn').props.onLayout({ nativeEvent: { layout: { y: 950, height: 300 } } }))
  assert.deepEqual(scrolls, [900 - safeMarginY])
})

test('without any artwork for a hero the top bar snaps with the page padding above it, so it is never cut', async (t) => {
  clearScreenCaches()
  continueItems = []
  const root = createRoot()
  t.after(async () => {
    await act(async () => root.unmount())
    clearScreenCaches()
  })
  await act(async () => root.render(React.createElement(HomeScreen, {})))
  await act(async () => finish([{ id: 'film', title: 'Film', media_type: 'movie' }]))
  assert.equal(all(root.container, 'HeroBackdrop').length, 0)
  const block = one(root.container, 'FocusRow').parent
  assert.deepEqual([block.props.scrollSnapAlign, block.props.scrollSnapOffset], [undefined, realTheme.space.xxl])
})
