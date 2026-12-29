// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps lazy library pages owned by the sort and genre that requested them, a failed page repeatable on its own, and the grid out of reach under a sheet

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let requests = []
let sortValue = 'created_at_desc'
let languagePrefs = async () => ({})
let saveLanguage = async () => {}
test.mock.module('react-native', { exports: {
  View: 'View', TVFocusGuideView: 'Guide', StyleSheet: { create: (styles) => styles }, useWindowDimensions: () => ({ width: 1920, height: 1080 }),
} })
mock('../src/api.ts', {
  getLibraryMedia: (id, page, limit, options) => new Promise((resolve, reject) => requests.push({ page, options, resolve, reject })),
  getAudiobooks: async () => ({ media: [], total: 0 }), getGenres: async () => [{ id: 'g1', name: 'Comedy' }], getMediaLetters: async () => [],
  getLibraryLanguagePrefs: () => languagePrefs(), setLibraryLanguagePrefs: (id, patch) => saveLanguage(patch),
  currentAssetTokenEpoch: () => 0, onAssetTokenChange: () => () => {},
})
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/theme.ts', { space: {}, focus: {} })
mock('../src/appSettings.ts', { getCachedTVSettings: () => ({ librarySort: { library: sortValue }, coverSizeStep: 0 }), updateTVSettings: async () => {} })
mock('../src/layout.ts', { gridColumns: () => 6, gridRowHeight: () => 300, pagePadding: 24 })
mock('../src/hooks/usePlaybackSummaries.ts', { usePlaybackSummaries: () => ({}) })
mock('../src/components/AlphabetBar.tsx', { default: 'Alphabet', ALPHABET_BAR_WIDTH: 30 })
mock('../src/components/LanguagePicker.tsx', { default: 'Language', INHERIT: 'inherit' })
mock('../src/components/Skeleton.tsx', { SkeletonGrid: 'Loading' })
for (const [component, host] of [['FocusButton', 'Button'], ['FocusRow', 'Row'], ['IconButton', 'IconButton'], ['Txt', 'Text'], ['ErrorView', 'Error'], ['ChoiceSheet', 'Choice'], ['LibraryLanguagesSheet', 'Languages'], ['PosterGrid', 'Grid'], ['NowPlayingChip', 'NowPlaying']]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
const { default: LibraryScreen, clearLibraryBrowseState } = await import('../src/screens/LibraryScreen.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')
const isSort = (node) => node.type === 'Button' && node.props.label.startsWith('sortSelect.')
const isGenre = (node) => node.type === 'Button' && ['mediaList.allGenres', 'Comedy', 'Jazz', 'Western'].includes(node.props.label)
const chooseGenre = async (root, genre) => {
  await act(async () => one(root.container, isGenre).props.onPress())
  await act(async () => {
    one(root.container, 'Choice').props.onSelect(genre)
    one(root.container, 'Choice').props.onClose()
  })
}
const page = (id) => ({ media: [{ id, title: id, media_type: 'movie' }], total: 3 })

for (const response of ['success', 'failure']) {
  test(`a stale page ${response} cannot change the new genre or its pending request`, async (t) => {
    requests = []
    sortValue = 'created_at_desc'
    clearScreenCaches()
    const root = createRoot()
    await act(async () => root.render(React.createElement(LibraryScreen, { library: { id: 'library', library_type: 'movie' }, onBack() {}, onOpenMedia() {} })))
    t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
    await act(async () => requests[0].resolve(page('old-first')))
    await act(async () => { void one(root.container, 'Grid').props.onEndReached() })
    const old = requests[1]
    assert.equal(old.page, 2)
    await chooseGenre(root, 'Comedy')
    await act(async () => requests[2].resolve(page('new-first')))
    await act(async () => { void one(root.container, 'Grid').props.onEndReached() })
    assert.equal(requests.length, 4)
    await act(async () => response === 'success' ? old.resolve(page('stale')) : old.reject(new Error('stale error')))
    assert.deepEqual(one(root.container, 'Grid').props.items.map((item) => item.id), ['new-first'])
    assert.equal(all(root.container, 'Error').length, 0)
    await act(async () => { void one(root.container, 'Grid').props.onEndReached() })
    assert.equal(requests.length, 4)
    assert.equal(requests[3].page, 2)
    assert.equal(requests[3].options.genre, 'Comedy')
    await act(async () => requests[3].resolve(page('new-second')))
    assert.deepEqual(one(root.container, 'Grid').props.items.map((item) => item.id), ['new-first', 'new-second'])
  })
}

test('returning from a title resumes an unfinished library without moving its viewport or focus', async (t) => {
  requests = []
  sortValue = 'title_asc'
  clearScreenCaches()
  const props = { library: { id: 'library', library_type: 'movie' }, onBack() {}, onOpenMedia() {} }
  let root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, props)))
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  const items = (start, count) => Array.from({ length: count }, (_, i) => ({ id: String(start + i), title: String(start + i), media_type: 'movie' }))
  await act(async () => requests[0].resolve({ media: items(0, 500), total: 1200 }))
  await act(async () => requests[1].resolve({ media: items(500, 500), total: 1200 }))
  assert.equal(requests[2].page, 3)
  const grid = one(root.container, 'Grid')
  await act(async () => {
    grid.props.onFocusIndexChange(840)
    grid.props.onScrollOffsetChange(41812.5)
    grid.props.onOpenMedia(grid.props.items[840])
    root.unmount()
  })
  await act(async () => requests[2].resolve({ media: items(1000, 200), total: 1200 }))
  root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, props)))
  assert.equal(requests.length, 4)
  assert.equal(requests[3].page, 3)
  const restored = one(root.container, 'Grid')
  assert.equal(restored.props.items.length, 1000)
  assert.equal(restored.props.initialIndex, 840)
  assert.equal(restored.props.initialOffset, 41812.5)
  await act(async () => requests[3].resolve({ media: items(1000, 200), total: 1200 }))
  assert.equal(one(root.container, 'Grid').props.items.length, 1200)
  assert.equal(new Set(one(root.container, 'Grid').props.items.map((item) => item.id)).size, 1200)
})

test('leaving a library forgets its viewport and new filters start at the top', async (t) => {
  requests = []
  sortValue = 'created_at_desc'
  clearScreenCaches()
  const props = { library: { id: 'library', library_type: 'movie' }, onBack() {}, onOpenMedia() {} }
  let root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, props)))
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  await act(async () => requests[0].resolve(page('first')))
  const remember = async () => {
    const grid = one(root.container, 'Grid')
    await act(async () => {
      grid.props.onFocusIndexChange(6)
      grid.props.onScrollOffsetChange(241.5)
      grid.props.onOpenMedia(grid.props.items[0])
      root.unmount()
    })
  }
  await remember()
  root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, props)))
  assert.equal(one(root.container, 'Grid').props.initialOffset, 241.5)
  await chooseGenre(root, 'Comedy')
  await act(async () => requests[1].resolve(page('filtered')))
  assert.equal(one(root.container, 'Grid').props.initialIndex, undefined)
  assert.equal(one(root.container, 'Grid').props.initialOffset, undefined)
  await remember()
  clearLibraryBrowseState()
  root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, props)))
  assert.equal(requests[2].page, 1)
  assert.equal(requests[2].options.genre, undefined)
  await act(async () => requests[2].resolve(page('fresh')))
  assert.equal(one(root.container, 'Grid').props.initialIndex, undefined)
  assert.equal(one(root.container, 'Grid').props.initialOffset, undefined)
})

test('the sort order, the genre, the languages and Now playing stand in a focus row that spans the library, so Up from any column reaches them, and the remote alone goes back', async (t) => {
  requests = []
  clearScreenCaches()
  const root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, { library: { id: 'library', library_type: 'movie' }, onBack() {}, onOpenMedia() {} })))
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  await act(async () => requests[0].resolve(page('first')))
  const header = one(root.container, 'Row')
  assert.deepEqual([all(header, isSort).length, all(header, isGenre).length, all(header, 'IconButton').length, all(header, 'NowPlaying').length], [1, 1, 1, 1])
  assert.equal(one(header, (node) => node.type === 'Text' && node.props.variant === 'display').props.numberOfLines, 1)
  assert.equal(all(header, 'Grid').length, 0)
  assert.equal(header.parent, one(root.container, 'Grid').parent.parent.parent)
})

test('only a music library that can open its artists offers them, and leaving for the artists keeps the place in the albums', async (t) => {
  requests = []
  sortValue = 'created_at_desc'
  clearScreenCaches()
  let opened = 0
  const isArtists = { label: 'mediaType.artists' }
  const whole = (id) => ({ media: [{ id, title: id, media_type: 'music' }], total: 1 })
  const mount = async (props) => {
    const root = createRoot()
    await act(async () => root.render(React.createElement(LibraryScreen, { onBack() {}, onOpenMedia() {}, onOpenArtists() { opened++ }, ...props })))
    return root
  }
  const film = await mount({ library: { id: 'films', library_type: 'movie' } })
  await act(async () => requests[0].resolve(whole('film')))
  assert.equal(all(film.container, isArtists).length, 0, 'a film library has no artists')
  await act(async () => film.unmount())

  const visit = await mount({ library: { id: 'library', library_type: 'music' }, genre: 'Jazz', onOpenArtists: undefined })
  await act(async () => requests[1].resolve(whole('album')))
  assert.equal(all(visit.container, isArtists).length, 0, 'a genre visit stays with its genre')
  await act(async () => visit.unmount())

  let music = await mount({ library: { id: 'library', library_type: 'music' } })
  t.after(async () => { await act(async () => music.unmount()); clearScreenCaches() })
  await act(async () => requests[2].resolve(whole('album')))
  const artists = one(one(music.container, 'Row'), isArtists)
  await act(async () => one(music.container, 'Grid').props.onFocusIndexChange(0))
  await act(async () => one(music.container, 'Grid').props.onScrollOffsetChange(420))
  await act(async () => artists.props.onPress())
  assert.equal(opened, 1)
  await act(async () => music.unmount())
  music = await mount({ library: { id: 'library', library_type: 'music' } })
  assert.equal(requests.length, 3, 'the albums come back from the remembered visit')
  assert.equal(one(music.container, 'Grid').props.initialOffset, 420)
})

test('a genre visit from a title keeps the scroll and focus of the library it came from and names its genre', async (t) => {
  requests = []
  sortValue = 'created_at_desc'
  clearScreenCaches()
  const library = { id: 'library', library_type: 'movie' }
  let root = createRoot()
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  const visit = async (props, focus, offset) => {
    root = createRoot()
    await act(async () => root.render(React.createElement(LibraryScreen, { library, onBack() {}, onOpenMedia() {}, ...props })))
    if (requests.length > 0 && !requests.at(-1).done) {
      requests.at(-1).done = true
      await act(async () => requests.at(-1).resolve(page(props.genre ?? 'plain')))
    }
    const grid = one(root.container, 'Grid')
    const restored = { index: grid.props.initialIndex, offset: grid.props.initialOffset }
    await act(async () => {
      grid.props.onFocusIndexChange(focus)
      grid.props.onScrollOffsetChange(offset)
      grid.props.onOpenMedia(grid.props.items[0])
      root.unmount()
    })
    return restored
  }
  await visit({}, 6, 241.5)
  await visit({ genre: 'Comedy' }, 2, 80)
  assert.equal(requests[1].options.genre, 'Comedy')
  assert.deepEqual(await visit({}, 6, 241.5), { index: 6, offset: 241.5 })
  assert.equal(requests.length, 2, 'the library comes back from its cache')
  assert.deepEqual(await visit({ genre: 'Comedy' }, 2, 80), { index: 2, offset: 80 }, 'and the genre visit from its own')
  root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, { library, genre: 'Comedy', onBack() {}, onOpenMedia() {} })))
  assert.equal(one(root.container, isGenre).props.label, 'Comedy', 'the header says the list is filtered')
})

test('an empty library or genre says so instead of showing a blank grid, and offers Back with the focus', async (t) => {
  requests = []
  sortValue = 'created_at_desc'
  clearScreenCaches()
  const backs = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, { library: { id: 'library', library_type: 'movie' }, genre: 'Western', onBack: () => backs.push('back'), onOpenMedia() {} })))
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  await act(async () => requests[0].resolve({ media: [], total: 0 }))
  const [text, back] = one(root.container, 'Grid').props.empty.props.children
  assert.equal(text.props.children, 'grid.noMedia')
  assert.deepEqual([back.props.label, back.props.hasTVPreferredFocus], ['common.back', true])
  back.props.onPress()
  assert.deepEqual(backs, ['back'])
})

async function browse(t, sort) {
  requests = []
  sortValue = sort
  clearScreenCaches()
  const root = createRoot()
  await act(async () => root.render(React.createElement(LibraryScreen, { library: { id: 'library', library_type: 'movie' }, onBack() {}, onOpenMedia() {} })))
  t.after(async () => { await act(async () => root.unmount()); clearScreenCaches() })
  return {
    root,
    ids: () => one(root.container, 'Grid').props.items.map((item) => item.id),
    errors: () => all(root.container, 'Error').map((node) => node.props.message),
    retry: () => act(async () => one(root.container, 'Error').props.onRetry()),
    end: () => act(async () => { void one(root.container, 'Grid').props.onEndReached() }),
    openLanguages: () => act(async () => one(root.container, 'IconButton').props.onPress()),
  }
}

test('a failed later page keeps the loaded ones, and both Retry and further scrolling ask for that page and clear the error', async (t) => {
  const library = await browse(t, 'created_at_desc')
  await act(async () => requests[0].resolve(page('first')))
  await library.end()
  await act(async () => requests[1].reject(new Error('timeout')))
  assert.deepEqual(library.errors(), ['timeout'])
  await library.retry()
  assert.deepEqual([requests.length, requests[2].page], [3, 2])
  assert.deepEqual(library.ids(), ['first'], 'the loaded page stays on screen')
  await act(async () => requests[2].reject(new Error('timeout')))
  assert.deepEqual(library.errors(), ['timeout'])
  await library.end()
  await act(async () => requests[3].resolve(page('second')))
  assert.deepEqual([library.ids(), library.errors()], [['first', 'second'], []])
})

test('in the title order Retry goes on from the page that failed', async (t) => {
  const library = await browse(t, 'title_asc')
  await act(async () => requests[0].resolve(page('first')))
  await act(async () => requests[1].resolve(page('second')))
  assert.equal(requests[2].page, 3)
  await act(async () => requests[2].reject(new Error('timeout')))
  assert.deepEqual([library.ids(), library.errors()], [['first', 'second'], ['timeout']])
  await library.retry()
  assert.deepEqual([requests.length, requests[3].page], [4, 3])
  assert.deepEqual(library.ids(), ['first', 'second'])
  await act(async () => requests[3].resolve(page('third')))
  assert.deepEqual([library.ids(), library.errors()], [['first', 'second', 'third'], []])
})

test('Retry of a library that never loaded starts at its first page', async (t) => {
  for (const sort of ['created_at_desc', 'title_asc']) {
    const library = await browse(t, sort)
    await act(async () => requests[0].reject(new Error('offline')))
    await library.retry()
    assert.deepEqual([requests.length, requests[1].page, library.errors()], [2, 1, []], sort)
  }
})

test('an open sheet takes the page out of the focus search while its first titles load, and hands the focus back to the button that opened it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const library = await browse(t, 'created_at_desc')
  const { container } = library.root
  const background = () => one(container, 'Guide')
  const press = (button) => act(async () => one(container, button).props.onPress())
  const refocused = (button) => one(container, button).props.hasTVPreferredFocus
  await press(isSort)
  assert.equal(background().props.focusable, false)
  await act(async () => requests[0].resolve(page('first')))
  assert.equal(all(background(), 'Grid').length, 1)
  assert.equal(all(background(), 'Choice').length, 0)
  await act(async () => one(container, 'Choice').props.onClose())
  assert.deepEqual([background().props.focusable, refocused(isSort), refocused(isGenre), refocused('IconButton')], [true, true, false, false])
  await act(async () => t.mock.timers.tick(400))
  assert.equal(refocused(isSort), false)
  await chooseGenre(library.root, 'Comedy')
  assert.deepEqual([refocused(isSort), refocused(isGenre), refocused('IconButton')], [false, true, false])
  await act(async () => t.mock.timers.tick(400))
  await press('IconButton')
  await act(async () => one(container, 'Languages').props.onOpen('audio'))
  assert.equal(background().props.focusable, false)
  assert.equal(all(background(), 'Language').length, 0)
  await act(async () => one(container, 'Language').props.onClose())
  assert.deepEqual([background().props.focusable, refocused('IconButton')], [true, true])
})

test('a library language the server refuses goes back to the stored one and says so', async (t) => {
  t.after(() => {
    languagePrefs = async () => ({})
    saveLanguage = async () => {}
  })
  const saved = []
  let answer
  languagePrefs = () => new Promise((resolve) => { answer = resolve })
  saveLanguage = async (patch) => {
    saved.push(patch)
    throw new Error('offline')
  }
  const library = await browse(t, 'created_at_desc')
  await act(async () => requests[0].resolve(page('first')))
  const openPicker = async (kind) => {
    await library.openLanguages()
    await act(async () => one(library.root.container, 'Languages').props.onOpen(kind))
  }
  const picker = () => one(library.root.container, 'Language').props
  await openPicker('audio')
  assert.equal(picker().selected, null, 'nothing is ticked before the stored choice is known')
  await act(async () => answer({ library: { audio_language: 'de', subtitle_language: 'fr' } }))
  assert.equal(picker().selected, 'de')
  await act(async () => {
    picker().onSelect('en')
    picker().onClose()
  })
  assert.deepEqual(saved, [{ audio_language: 'en' }])
  assert.ok(all(library.root.container, 'Text').some((text) => text.props.children === 'common.changeSaveFailed'))
  await openPicker('audio')
  assert.equal(picker().selected, 'de')
  await act(async () => picker().onClose())
  await openPicker('subtitle')
  assert.equal(picker().selected, 'fr')
})
