// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for moving and removing playlist tracks on the TV

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let removed = []
let reordered = []
let playlist = { owner: true }
let scrolled = []
let changeAnswer = async () => {}
let playlistAnswer = null
const track = (id, extra = {}) => ({ media_file_id: id, track_title: id, album_id: 'album', album_title: 'Album', ...extra })
const mix = (...ids) => ({ playlist: { id: 'mix', name: 'Mix', track_count: ids.length, contains: false, ...playlist }, tracks: ids.map((id) => track(id, id === 'gone' ? { unavailable: true } : {})), ghosts: [] })
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, View: 'View', Pressable: 'Pressable', TVFocusGuideView: 'Guide',
  StyleSheet: { create: (styles) => styles },
  FlatList: ({ ref, data, renderItem, keyExtractor }) => {
    React.useImperativeHandle(ref, () => ({ scrollToIndex: ({ index }) => scrolled.push(index) }))
    return React.createElement('List', null, data.map((item, index) => React.createElement(React.Fragment, { key: keyExtractor(item) }, renderItem({ item, index }))))
  },
} })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
let favoritesAsked = 0
mock('../src/api.ts', {
  FAVORITES_ID: 'favorites',
  getFavoriteTracks: async () => { favoritesAsked++; return [track('loved')] },
  getPlaylist: async (id) => (playlistAnswer ? playlistAnswer(id) : mix('one', 'gone', 'two')),
  removePlaylistTrack: async (playlistId, mediaFileId) => { removed.push([playlistId, mediaFileId]); return changeAnswer() },
  reorderPlaylist: async (playlistId, entries) => { reordered.push([playlistId, entries.map((entry) => entry.track_id)]); return changeAnswer() },
})
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/theme.ts', { colors: {}, focus: {}, radius: {}, space: {} })
mock('../src/layout.ts', { pagePadding: 24 })
mock('../src/lib/uiSound.ts', { playUiSound() {} })
mockMotion(test)
mock('../src/components/Skeleton.tsx', { Skeleton: 'Skeleton' })
for (const [component, host] of [['FocusButton', 'Button'], ['Txt', 'Text'], ['ErrorView', 'Error'], ['NowPlayingChip', 'NowPlaying'], ['EntryMenu', 'Menu'], ['Notice', 'Notice']]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
const { default: PlaylistScreen } = await import('../src/screens/PlaylistScreen.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')

// The focus settles on a timer, so these pages run on mocked timers
async function mountPlaylist(t, kind = { owner: true }, { returning = false } = {}) {
  if (!returning) {
    t.mock.timers.reset()
    t.mock.timers.enable({ apis: ['setTimeout'] })
    clearScreenCaches()
    playlistAnswer = null
  }
  removed = []
  reordered = []
  scrolled = []
  playlist = kind
  const played = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(PlaylistScreen, { playlistId: 'mix', title: 'Mix', onPlay: (queue, index) => played.push([queue.map((entry) => entry.mediaFileId), index]), onBack() {} })))
  const close = () => act(async () => root.unmount())
  t.after(async () => { await close(); playlist = { owner: true }; playlistAnswer = null; changeAnswer = async () => {}; clearScreenCaches() })
  const rows = () => all(root.container, 'Pressable')
  const menu = () => one(root.container, 'Menu')
  const action = (label) => menu().props.actions.find((entry) => entry.label === label)
  const names = () => rows().map((row) => all(row, 'Text')[1].props.children)
  const hold = (index) => act(async () => rows()[index].props.onLongPress())
  const choose = (label) => act(async () => action(label).onPress())
  const settle = (ms = 50) => act(async () => t.mock.timers.tick(ms))
  const focused = () => names().filter((_, index) => rows()[index].props.hasTVPreferredFocus)
  return { root, played, close, rows, menu, action, names, hold, choose, settle, focused }
}

test('a row of an own playlist opens a menu on a long press, and its remove entry takes the track out', async (t) => {
  const page = await mountPlaylist(t)
  assert.deepEqual(page.rows().map((row) => row.props.accessibilityHint), ['common.moreActions', 'common.moreActions', 'common.moreActions'])
  await act(async () => one(page.root.container, { label: 'common.play' }).props.onPress())
  assert.deepEqual(page.played, [[['one', 'two'], 0]])
  await act(async () => page.rows()[0].props.onLongPress())
  assert.equal(page.menu().props.title, 'one')
  assert.deepEqual(page.menu().props.actions.map((entry) => entry.label), ['common.moveDown', 'common.remove'])
  assert.deepEqual(removed, [], 'the long press alone removes nothing')
  await act(async () => page.action('common.remove').onPress())
  assert.deepEqual(removed, [['mix', 'one']])
  assert.equal(page.rows().length, 2)
  assert.equal(all(page.root.container, 'Menu').length, 0)
  await page.settle()
  assert.deepEqual(page.rows().map((row) => row.props.hasTVPreferredFocus), [true, false], 'the row that follows the removed one takes the focus')
})

test('a move stores the tracks in their new order and hands the focus to the moved row', async (t) => {
  const page = await mountPlaylist(t)
  await act(async () => page.rows()[2].props.onLongPress())
  assert.deepEqual(page.menu().props.actions.map((entry) => entry.label), ['common.moveUp', 'common.moveToTop', 'common.remove'])
  await act(async () => page.action('common.moveToTop').onPress())
  assert.deepEqual(reordered, [['mix', ['two', 'one', 'gone']]])
  assert.equal(all(page.root.container, 'Menu').length, 0)
  assert.deepEqual([page.focused(), scrolled], [[], []], 'the row first has to stand on its new place')
  await page.settle()
  assert.deepEqual([page.focused(), scrolled], [['two'], [0]], 'the list shows the row before it asks for the focus')
  await page.settle(400)
  assert.deepEqual(page.focused(), [], 'the request ends, so a row that scrolls back into the list cannot pull the focus')
})

const pageGuide = (root) => all(root.container, 'Guide').find((guide) => all(guide, 'NowPlaying').length === 1)

test('the page behind the menu gives up the focus, and closing the menu returns it to its row without scrolling', async (t) => {
  const page = await mountPlaylist(t)
  assert.equal(pageGuide(page.root).props.focusable, true)
  await page.hold(2)
  assert.equal(pageGuide(page.root).props.focusable, false)
  assert.equal(all(pageGuide(page.root), 'Menu').length, 0, 'the menu is no part of the blocked page')
  await act(async () => page.menu().props.onClose())
  assert.equal(pageGuide(page.root).props.focusable, true)
  await page.settle()
  assert.deepEqual([page.focused(), scrolled], [['two'], []])
})

test('removing the last playable track hands the focus to Back once the menu is gone', async (t) => {
  const page = await mountPlaylist(t)
  await page.hold(0)
  await page.choose('common.remove')
  await page.settle()
  await page.hold(1)
  await page.choose('common.remove')
  const back = () => one(page.root.container, { label: 'common.back' }).props.hasTVPreferredFocus
  assert.equal(back(), false)
  await page.settle()
  assert.equal(back(), true)
})

test('a refused removal or move is taken back with a message, and its row takes the focus', async (t) => {
  const page = await mountPlaylist(t)
  const message = () => one(page.root.container, 'Notice').props.message
  const refusing = () => {
    let fail
    changeAnswer = () => new Promise((_, reject) => { fail = () => act(async () => reject(new Error('refused'))) })
    return () => fail()
  }
  assert.equal(message(), '')
  let refuse = refusing()
  await page.hold(0)
  await page.choose('common.remove')
  await page.settle()
  assert.deepEqual(page.names(), ['gone', 'two'])
  await refuse()
  assert.equal(message(), 'common.changeSaveFailed', 'reading the playlist again does not wipe the message')
  assert.deepEqual(page.names(), ['one', 'gone', 'two'])
  assert.equal(all(page.root.container, 'Error').length, 0)
  await page.settle()
  assert.deepEqual(page.focused(), ['one'])

  await page.settle(400)
  refuse = refusing()
  await page.hold(2)
  await page.choose('common.moveToTop')
  await page.settle()
  assert.deepEqual([page.names(), page.focused()], [['two', 'one', 'gone'], ['two']])
  scrolled = []
  await refuse()
  await page.settle()
  assert.deepEqual([page.names(), page.focused(), scrolled], [['one', 'gone', 'two'], ['two'], [2]])
})

test('coming back from the music player focuses the track it was started from, and only that once', async (t) => {
  const page = await mountPlaylist(t)
  const playClaims = (shown) => one(shown.root.container, { label: 'common.play' }).props.hasTVPreferredFocus
  await act(async () => page.rows()[2].props.onPress())
  assert.deepEqual(page.played, [[['one', 'two'], 1]])
  await page.close()
  const back = await mountPlaylist(t, { owner: true }, { returning: true })
  assert.equal(playClaims(back), false)
  await back.settle()
  assert.deepEqual([back.focused(), scrolled], [['two'], [2]])
  await back.close()
  const later = await mountPlaylist(t, { owner: true }, { returning: true })
  assert.equal(playClaims(later), true)
  await later.settle()
  assert.deepEqual([later.focused(), scrolled], [[], []])
})

test('an answer that was under way does not undo a move or turn the menu to another track', async (t) => {
  const page = await mountPlaylist(t)
  await page.close()
  let answer
  playlistAnswer = () => new Promise((resolve) => { answer = (...ids) => act(async () => resolve(mix(...ids))) })
  const moved = await mountPlaylist(t, { owner: true }, { returning: true })
  await moved.hold(2)
  await moved.choose('common.moveToTop')
  await answer('one', 'gone', 'two')
  assert.deepEqual(moved.names(), ['two', 'one', 'gone'])
  await moved.close()
  const back = await mountPlaylist(t, { owner: true }, { returning: true })
  assert.deepEqual(back.names(), ['two', 'one', 'gone'], 'the page opens again in the new order')
  await back.hold(0)
  await answer('new', 'two', 'one')
  assert.equal(back.menu().props.title, 'two')
  await back.choose('common.remove')
  assert.deepEqual(removed, [['mix', 'two']])
})

test('a playlist that cannot be read again keeps the tracks it shows, and one that never loaded shows the error', async (t) => {
  const page = await mountPlaylist(t)
  await page.close()
  playlistAnswer = async () => { throw new Error('offline') }
  const back = await mountPlaylist(t, { owner: true }, { returning: true })
  assert.deepEqual([back.names(), all(back.root.container, 'Error').length], [['one', 'gone', 'two'], 0])
  await back.close()
  clearScreenCaches()
  const first = await mountPlaylist(t, { owner: true }, { returning: true })
  assert.equal(one(first.root.container, 'Error').props.message, 'playlists.loadFailed')
})

test('a synced playlist offers no moves, and a shared one no menu at all', async (t) => {
  const synced = await mountPlaylist(t, { owner: true, synced: true })
  await act(async () => synced.rows()[1].props.onLongPress())
  assert.deepEqual(synced.menu().props.actions.map((entry) => entry.label), ['common.remove'])
  const shared = await mountPlaylist(t, { owner: false })
  assert.deepEqual(shared.rows().map((row) => [row.props.accessibilityHint, row.props.onLongPress]), [[undefined, undefined], [undefined, undefined], [undefined, undefined]])
})

test('the favorite tracks open as a playlist of their own, without the menu of an owner', async (t) => {
  favoritesAsked = 0
  const root = createRoot()
  await act(async () => root.render(React.createElement(PlaylistScreen, { playlistId: 'favorites', title: 'Favorite tracks', onPlay() {}, onBack() {} })))
  t.after(async () => { await act(async () => root.unmount()) })
  const rows = all(root.container, 'Pressable')
  assert.equal(favoritesAsked, 1)
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].props.accessibilityHint, rows[0].props.onLongPress], [undefined, undefined])
})

test('a playlist shows its title in the page title style beside Now playing, and Back only once it is empty', async (t) => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(PlaylistScreen, { playlistId: 'mix', title: 'Mix', onPlay() {}, onBack() {} })))
  t.after(async () => { await act(async () => root.unmount()) })
  const title = one(root.container, (node) => node.type === 'Text' && node.props.children === 'Mix')
  assert.equal(title.props.variant, 'display')
  assert.equal(all(title.parent, 'NowPlaying').length, 1)
  assert.equal(all(root.container, { label: 'common.back' }).length, 0)
})
