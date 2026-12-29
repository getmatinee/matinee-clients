// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Actor rail offsets match the rendered card width, the real spacing and the rail's page padding

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, View: 'View', Pressable: 'Pressable', Image: 'Image', TVFocusGuideView: 'Guide',
  StyleSheet: { create: (styles) => styles },
  FlatList: ({ data, renderItem, ...props }) => React.createElement('List', props,
    data.map((item, index) => React.createElement(React.Fragment, { key: props.keyExtractor(item) }, renderItem({ item, index })))),
} })
const mock = (path, exports) => test.mock.module(new URL(path, import.meta.url).href, { exports })
mock('../src/connectivity.ts', { onServerRecovered: () => () => {} })
mock('../src/api.ts', { assetUrl: () => '', getMediaCast: async () => [], currentAssetTokenEpoch: () => 0, onAssetTokenChange: () => () => {} })
mock('../src/lib/uiSound.ts', { playUiSound() {} })
mockMotion(test)
mock('../src/components/Txt.tsx', { default: 'Text' })
mock('../src/components/CoverPlaceholder.tsx', { default: 'CoverPlaceholder' })
mock('../src/i18n.ts', { t: (key) => key })

const { default: EntityRail } = await import('../src/components/EntityRail.tsx')
const { personCard } = await import('../src/components/CastRail.tsx')
const { pagePadding } = await import('../src/layout.ts')

const peopleRail = (people, initialKey) =>
  React.createElement(EntityRail, { title: 'Actors', cards: people.map(personCard), shape: 'portrait', initialKey, onOpen() {} })

test('horizontal actor offsets follow their actual card dimensions', async (t) => {
  const people = Array.from({ length: 4 }, (_, index) => ({ person_id: String(index), name: 'Actor' }))
  const root = createRoot()
  await act(async () => root.render(peopleRail(people)))
  t.after(async () => { await act(async () => root.unmount()) })
  const card = all(root.container, 'Pressable')[0].parent.parent.props.style
  const width = card.width + card.marginRight
  assert.equal(width, 122)
  assert.deepEqual(one(root.container, 'List').props.getItemLayout(null, 3), { length: width, offset: pagePadding + 3 * width, index: 3 })
})

test('returning to an offscreen actor scrolls to its identity and focuses it only once', async (t) => {
  const people = Array.from({ length: 12 }, (_, index) => ({ person_id: String(index), name: `Actor ${index}` }))
  const root = createRoot()
  await act(async () => root.render(peopleRail(people, '11')))
  t.after(async () => { await act(async () => root.unmount()) })
  const list = one(root.container, 'List')
  assert.equal(list.props.initialScrollIndex, 11)
  const cards = all(root.container, 'Pressable')
  assert.deepEqual(cards.map((card) => card.props.hasTVPreferredFocus), people.map((_, index) => index === 11))
  await act(async () => cards[11].props.onFocus())
  assert.ok(all(root.container, 'Pressable').every((card) => !card.props.hasTVPreferredFocus))
})

test('missing actor identities never focus a different actor at the old position', async (t) => {
  const root = createRoot()
  await act(async () => root.render(peopleRail([{ person_id: 'kept', name: 'Kept actor' }], 'gone')))
  t.after(async () => { await act(async () => root.unmount()) })
  assert.equal(one(root.container, 'List').props.initialScrollIndex, undefined)
  assert.equal(one(root.container, 'Pressable').props.hasTVPreferredFocus, false)
})

test('square artist cards restore with the same offscreen focus and scroll behavior', async (t) => {
  const artists = Array.from({ length: 10 }, (_, index) => ({ key: `Artist ${index}`, name: `Artist ${index}` }))
  const root = createRoot()
  await act(async () => root.render(React.createElement(EntityRail, { title: 'Artists', cards: artists, shape: 'square', initialKey: 'Artist 9', onOpen() {} })))
  t.after(async () => { await act(async () => root.unmount()) })
  assert.equal(one(root.container, 'List').props.initialScrollIndex, 9)
  const cards = all(root.container, 'Pressable')
  assert.equal(cards[9].props.hasTVPreferredFocus, true)
  await act(async () => cards[9].props.onFocus())
  assert.ok(all(root.container, 'Pressable').every((card) => !card.props.hasTVPreferredFocus))
})

test('a person card grows like a poster, to the card scale with the gold glow, and names itself in gold while focused', async (t) => {
  const root = createRoot()
  await act(async () => root.render(peopleRail([{ person_id: 'p', name: 'Actor' }])))
  t.after(async () => { await act(async () => root.unmount()) })
  const grow = one(root.container, 'FocusGrow')
  assert.equal(grow.props.scale, 1.08)
  assert.ok(grow.props.glowRadius > 0)
  await act(async () => one(root.container, 'Pressable').props.onFocus())
  assert.equal(one(root.container, (node) => node.type === 'Text' && node.props.children === 'Actor').props.color, 'primaryLight')
})

test('Left and Right stay inside a rail, so the last card keeps the focus, while Up and Down leave it', async (t) => {
  const root = createRoot()
  await act(async () => root.render(peopleRail([{ person_id: 'p', name: 'Actor' }])))
  t.after(async () => { await act(async () => root.unmount()) })
  const guide = one(root.container, 'Guide')
  assert.deepEqual([guide.props.trapFocusLeft, guide.props.trapFocusRight, guide.props.trapFocusUp, guide.props.trapFocusDown], [true, true, undefined, undefined])
  assert.equal(one(root.container, 'List').props.fadingEdgeLength, pagePadding, 'a focused card scrolls in only as far as the page margin')
})
