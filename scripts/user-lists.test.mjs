// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for watchlists on the TV, own and shared

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let owner = true
let removed = []
let reordered = []
let listAnswer = null
let changeAnswer = async () => {}
test.mock.module('react-native', { exports: {
  View: 'View', TVFocusGuideView: 'Guide', StyleSheet: { create: (styles) => styles },
  useWindowDimensions: () => ({ width: 1920, height: 1080 }),
} })
mock('../src/api.ts', {
  getUserList: async (id) => listAnswer ? listAnswer() : ({ list: { id, name: 'List', is_favorites: false, owner, item_count: 1 }, items: [{ id: 'film', title: 'Film', media_type: 'movie' }] }),
  removeUserListItem: async (listId, mediaId) => { removed.push([listId, mediaId]); return changeAnswer() },
  reorderUserList: async (listId, mediaIds) => { reordered.push([listId, mediaIds]); return changeAnswer() },
})
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/theme.ts', { colors: {}, space: {} })
mock('../src/appSettings.ts', { getCachedTVSettings: () => ({ coverSizeStep: 0 }) })
mock('../src/layout.ts', { gridColumns: () => 6, gridRowHeight: () => 300, pagePadding: 24 })
mock('../src/components/Skeleton.tsx', { SkeletonGrid: 'Loading' })
for (const [component, host] of [['FocusButton', 'Button'], ['FocusRow', 'Row'], ['Txt', 'Text'], ['ErrorView', 'Error'], ['PosterGrid', 'Grid'], ['NowPlayingChip', 'NowPlaying'], ['EntryMenu', 'Menu'], ['Notice', 'Notice']]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
const { default: UserListScreen } = await import('../src/screens/UserListScreen.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')

async function mount(t, isOwner) {
  owner = isOwner
  removed = []
  reordered = []
  listAnswer = null
  const root = createRoot()
  await act(async () => root.render(React.createElement(UserListScreen, { listId: 'list', title: 'List', onOpenMedia() {}, onBack() {} })))
  t.after(async () => { await act(async () => root.unmount()) })
  return root
}

const film = (id) => ({ id, title: id.toUpperCase(), media_type: 'movie' })
const listOf = (...ids) => async () => ({ list: { id: 'list', name: 'List', is_favorites: false, owner: true, item_count: ids.length }, items: ids.map(film) })

// The focus settles on a timer, so these pages run on mocked timers
async function ownList(t, answer, { fresh = true } = {}) {
  if (fresh) {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    clearScreenCaches()
    removed = []
    reordered = []
    t.after(() => { listAnswer = null; changeAnswer = async () => {}; clearScreenCaches() })
  }
  listAnswer = answer
  const opened = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(UserListScreen, { listId: 'list', title: 'List', onOpenMedia: (item) => opened.push(item.id), onBack() {} })))
  const close = () => act(async () => root.unmount())
  t.after(close)
  const grid = () => one(root.container, 'Grid')
  const ids = () => grid().props.items.map((item) => item.id)
  const hold = (index) => act(async () => grid().props.onLongPressMedia(grid().props.items[index]))
  const choose = (label) => act(async () => action(root, label).onPress())
  const settle = () => act(async () => t.mock.timers.tick(50))
  const focused = () => (grid().props.initialFocus ? ids()[grid().props.initialIndex ?? 0] : null)
  return { root, opened, close, grid, ids, hold, choose, settle, focused }
}

test('a shared list offers no long-press menu', async (t) => {
  const root = await mount(t, false)
  assert.equal(one(root.container, 'Grid').props.onLongPressMedia, undefined)
})

test('the grid sits inside the page padding that its column math leaves out', async (t) => {
  const root = await mount(t, true)
  assert.equal(one(root.container, 'Grid').parent.props.style.paddingHorizontal, 24)
})

const action = (root, label) => one(root.container, 'Menu').props.actions.find((entry) => entry.label === label)

test('a long press on an own list opens a menu that removes the item', async (t) => {
  const root = await mount(t, true)
  const grid = one(root.container, 'Grid')
  await act(async () => grid.props.onLongPressMedia(grid.props.items[0]))
  const menu = one(root.container, 'Menu')
  assert.equal(menu.props.title, 'Film')
  assert.deepEqual(menu.props.actions.map((entry) => entry.label), ['common.remove'], 'the only item of a list has nowhere to move')
  assert.deepEqual(removed, [], 'the long press alone removes nothing')
  await act(async () => action(root, 'common.remove').onPress())
  assert.deepEqual(removed, [['list', 'film']])
  assert.equal(all(root.container, 'Grid').length, 0)
  assert.equal(all(root.container, 'Menu').length, 0)
})

test('a move stores the new order of the whole list and hands the focus to the moved item', async (t) => {
  const page = await ownList(t, listOf('a', 'b', 'c'))
  await page.hold(2)
  assert.deepEqual(one(page.root.container, 'Menu').props.actions.map((entry) => entry.label), ['common.moveUp', 'common.moveToTop', 'common.remove'])
  await page.choose('common.moveToTop')
  assert.deepEqual(page.ids(), ['c', 'a', 'b'])
  assert.deepEqual(reordered, [['list', ['c', 'a', 'b']]])
  assert.equal(all(page.root.container, 'Menu').length, 0)
  await page.settle()
  assert.equal(page.focused(), 'c', 'the grid places its focus on the item that moved')
})

const pageGuide = (root) => one(root.container, (node) => node.type === 'Guide' && all(node, 'Row').length === 1)

test('the page behind the menu gives up the focus, and no card asks for it before the closed menu has freed the page', async (t) => {
  const page = await ownList(t, listOf('a', 'b', 'c'))
  assert.equal(pageGuide(page.root).props.focusable, true)
  await page.hold(1)
  assert.equal(pageGuide(page.root).props.focusable, false)
  assert.equal(all(pageGuide(page.root), 'Menu').length, 0, 'the menu is no part of the blocked page')
  await act(async () => one(page.root.container, 'Menu').props.onClose())
  assert.equal(pageGuide(page.root).props.focusable, true)
  assert.equal(page.focused(), null)
  await page.settle()
  assert.equal(page.focused(), 'b')
})

test('removing the last title of a list hands the focus to Back once the menu is gone', async (t) => {
  const page = await ownList(t, listOf('a'))
  await page.hold(0)
  await page.choose('common.remove')
  const back = () => one(page.root.container, 'Button').props
  assert.deepEqual([back().label, back().hasTVPreferredFocus], ['common.back', false])
  await page.settle()
  assert.equal(back().hasTVPreferredFocus, true)
})

test('a refused removal or move is taken back with a message, without the skeleton, and the focus stays with its title', async (t) => {
  const page = await ownList(t, listOf('a', 'b', 'c'))
  const message = () => one(page.root.container, 'Notice').props.message
  const refuse = () => {
    let fail
    changeAnswer = () => new Promise((_, reject) => { fail = () => act(async () => reject(new Error('refused'))) })
    return () => fail()
  }
  assert.equal(message(), '')
  let refused = refuse()
  await page.hold(1)
  await page.choose('common.remove')
  await page.settle()
  assert.deepEqual([page.ids(), page.focused()], [['a', 'c'], 'c'])
  let answer
  listAnswer = () => new Promise((resolve) => { answer = () => act(async () => resolve(listOf('a', 'b', 'c')())) })
  await refused()
  assert.equal(message(), 'common.changeSaveFailed')
  assert.equal(all(page.root.container, 'Loading').length, 0, 'the titles stay on screen while the list is read again')
  assert.deepEqual([page.ids(), page.focused()], [['a', 'b', 'c'], 'c'])
  await answer()
  assert.equal(message(), 'common.changeSaveFailed', 'reading the list again does not wipe the message')
  assert.equal(all(page.root.container, 'Error').length, 0)

  listAnswer = listOf('a', 'b', 'c')
  refused = refuse()
  await page.hold(2)
  await page.choose('common.moveToTop')
  await page.settle()
  assert.deepEqual([page.ids(), page.focused()], [['c', 'a', 'b'], 'c'])
  await refused()
  assert.deepEqual([page.ids(), page.focused(), page.grid().props.initialIndex], [['a', 'b', 'c'], 'c', 2])
})

test('coming back from a title shows the list at once with the focus on that title, wherever it stands by now', async (t) => {
  const page = await ownList(t, listOf('a', 'b', 'c', 'd'))
  await act(async () => page.grid().props.onFocusIndexChange(2))
  await act(async () => page.grid().props.onOpenMedia(page.grid().props.items[2]))
  assert.deepEqual(page.opened, ['c'])
  await page.close()
  let answer
  const back = await ownList(t, () => new Promise((resolve) => { answer = (...ids) => act(async () => resolve(listOf(...ids)())) }), { fresh: false })
  assert.equal(all(back.root.container, 'Loading').length, 0)
  assert.equal(back.focused(), 'c')
  const before = back.grid()
  await answer('b', 'c', 'd')
  assert.notEqual(back.grid(), before, 'other rows are mounted, so the grid asks for the focus again')
  assert.deepEqual([back.ids(), back.focused()], [['b', 'c', 'd'], 'c'])
})

test('a list that cannot be read again keeps the titles it shows', async (t) => {
  const page = await ownList(t, listOf('a', 'b'))
  await act(async () => page.grid().props.onOpenMedia(page.grid().props.items[1]))
  await page.close()
  const back = await ownList(t, async () => { throw new Error('offline') }, { fresh: false })
  assert.deepEqual(back.ids(), ['a', 'b'])
  assert.equal(all(back.root.container, 'Error').length, 0)
})

test('an answer that was under way when the viewer moved a title does not bring the old order back', async (t) => {
  const page = await ownList(t, listOf('a', 'b', 'c'))
  await act(async () => page.grid().props.onOpenMedia(page.grid().props.items[0]))
  await page.close()
  let answer
  const back = await ownList(t, () => new Promise((resolve) => { answer = () => act(async () => resolve(listOf('a', 'b', 'c')())) }), { fresh: false })
  await back.hold(2)
  await back.choose('common.moveToTop')
  await answer()
  assert.deepEqual(back.ids(), ['c', 'a', 'b'])
})

test('the answer for another list is dropped', async (t) => {
  clearScreenCaches()
  const answers = {}
  listAnswer = null
  const late = (id) => new Promise((resolve) => { answers[id] = (...ids) => act(async () => resolve(listOf(...ids)())) })
  const root = createRoot()
  const open = (listId) => act(async () => {
    listAnswer = () => late(listId)
    root.render(React.createElement(UserListScreen, { listId, title: 'List', onOpenMedia() {}, onBack() {} }))
  })
  t.after(async () => { await act(async () => root.unmount()); listAnswer = null })
  await open('first')
  await open('second')
  await answers.second('b')
  await answers.first('a')
  assert.deepEqual(one(root.container, 'Grid').props.items.map((item) => item.id), ['b'])
})

test('a list with items has no Back button and keeps the grid padding at its end, and an empty list offers Back with the focus', async (t) => {
  const root = await mount(t, true)
  assert.equal(one(root.container, 'Grid').props.endPadding, undefined)
  assert.equal(all(root.container, 'Button').length, 0)
  const header = one(root.container, 'Row')
  assert.equal(all(header, 'NowPlaying').length, 1)
  assert.equal(one(header, 'Text').props.variant, 'display')
  listAnswer = async () => ({ list: { id: 'list', name: 'List', owner: true, item_count: 0 }, items: [] })
  const empty = createRoot()
  await act(async () => empty.render(React.createElement(UserListScreen, { listId: 'list', title: 'List', onOpenMedia() {}, onBack() {} })))
  t.after(async () => { await act(async () => empty.unmount()); listAnswer = null })
  const back = one(empty.container, 'Button')
  assert.deepEqual([back.props.label, back.props.hasTVPreferredFocus], ['common.back', true])
})

test('a list that failed to load shows its error alone, not the empty-list text as well', async (t) => {
  listAnswer = async () => { throw new Error('offline') }
  const root = createRoot()
  await act(async () => root.render(React.createElement(UserListScreen, { listId: 'list', title: 'List', onOpenMedia() {}, onBack() {} })))
  t.after(async () => { await act(async () => root.unmount()); listAnswer = null })
  const error = one(root.container, 'Error')
  assert.equal(error.props.message, 'watchlist.loadFailed')
  assert.equal(all(root.container, 'Text').some((text) => text.props.children === 'watchlist.emptyList'), false)
  assert.equal(all(root.container, 'Button').length, 0, 'Retry and Back of the error hold the focus')
  assert.deepEqual([typeof error.props.onRetry, typeof error.props.onBack], ['function', 'function'])
})
