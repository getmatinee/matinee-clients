// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the trailers and extras rail

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, View: 'View', Pressable: 'Pressable', Image: 'Image', TVFocusGuideView: 'Guide',
  StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  BackHandler: { addEventListener: () => ({ remove() {} }) }, TVEventControl: {}, TVEventHandler: { addListener: () => ({ remove() {} }) },
  FlatList: ({ data, renderItem, ...props }) => React.createElement('List', props,
    data.map((item, index) => React.createElement(React.Fragment, { key: props.keyExtractor(item) }, renderItem({ item, index })))),
} })
const mock = (path, exports) => test.mock.module(new URL(path, import.meta.url).href, { exports })
let answer
const asked = []
mock('../src/api.ts', {
  assetUrl: (path, width) => (path ? `https://server.example${path}?w=${width}` : undefined),
  getTitleExtras: async (id) => {
    asked.push(id)
    return answer
  },
  currentAssetTokenEpoch: () => 0, onAssetTokenChange: () => () => {},
})
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/lib/uiSound.ts', { playUiSound() {} })
mockMotion(test)
mock('../src/components/Txt.tsx', { default: 'Text' })
mock('../src/components/FocusButton.tsx', { default: 'Button' })
mock('../src/components/QRCode.tsx', { default: 'QR' })
mock('../src/i18n.ts', { t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key) })

const { default: ExtrasRail, useTrailerDialog } = await import('../src/components/ExtrasRail.tsx')
const { parseTitleExtras } = await import('../src/extras.ts')

async function rail(t, data, props = {}) {
  answer = parseTitleExtras(data)
  const played = []
  const trailers = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(ExtrasRail, {
    mediaId: 'heist', artwork: '/api/assets/backdrop.jpg',
    onPlay: (extra, label) => played.push([extra.id, label]), onOpenTrailer: (url) => trailers.push(url), ...props,
  })))
  t.after(async () => { await act(async () => root.unmount()) })
  const cards = () => all(root.container, 'Pressable')
  const labels = () => all(root.container, (node) => node.type === 'Text' && node.props.variant === 'caption' && node.props.numberOfLines === 1).map((node) => node.props.children)
  return { root, cards, labels, played, trailers }
}

test('a title without extras or a trailer link shows no rail', async (t) => {
  const page = await rail(t, { trailer_url: null, extras: [] })
  assert.equal(page.cards().length, 0)
  assert.equal(all(page.root.container, 'Text').length, 0, 'not even the heading')
})

test('every extra plays under its own title or its kind, and the provider trailer comes last as a QR code', async (t) => {
  const page = await rail(t, {
    trailer_url: 'https://www.youtube.com/watch?v=abc123',
    extras: [
      { id: 'trailer-1', extra_type: 'trailer', title: '', duration_seconds: 142, still_url: '/api/extras/trailer-1/still?v=1' },
      { id: 'making-of', extra_type: 'featurette', title: 'Making of', duration_seconds: 611 },
    ],
  })
  assert.deepEqual(asked.at(-1), 'heist')
  assert.deepEqual(page.labels(), ['extras.type.trailer', 'Making of', 'extras.watchTrailerOn {"site":"YouTube"}'])
  assert.equal(page.cards()[0].props.accessibilityLabel, 'extras.type.trailer, 2:22')
  await act(async () => page.cards()[1].props.onPress())
  assert.deepEqual(page.played, [['making-of', 'Making of']])
  assert.equal(one(page.cards()[2], 'QR').props.value, 'https://www.youtube.com/watch?v=abc123')
  await act(async () => page.cards()[2].props.onPress())
  assert.deepEqual(page.trailers, ['https://www.youtube.com/watch?v=abc123'])
})

test('a card shows the extra still, falls back to the title backdrop when the still fails, and never loads a picture from the trailer site', async (t) => {
  const page = await rail(t, {
    trailer_url: 'https://vimeo.com/123',
    extras: [{ id: 'clip', extra_type: 'scene', title: '', still_url: '/api/extras/clip/still?v=2' }],
  })
  const image = (index) => one(page.cards()[index], 'Image')
  assert.equal(image(0).props.source.uri, 'https://server.example/api/extras/clip/still?v=2?w=480')
  await act(async () => image(0).props.onError())
  assert.equal(image(0).props.source.uri, 'https://server.example/api/assets/backdrop.jpg?w=480')
  assert.equal(image(1).props.source.uri, 'https://server.example/api/assets/backdrop.jpg?w=480')
  assert.ok(all(page.root.container, 'Image').every((node) => !node.props.source.uri.includes('vimeo')))
})

test('in Kids mode the provider trailer gets no card, since a code would lead out of the app', async (t) => {
  const page = await rail(t, {
    trailer_url: 'https://www.youtube.com/watch?v=abc123',
    trailer_in_app_only: true,
    extras: [{ id: 'making-of', extra_type: 'featurette', title: 'Making of' }],
  })
  assert.deepEqual(page.labels(), ['Making of'])
  assert.equal(all(page.root.container, 'QR').length, 0)
})

test('a trailer link to an unknown site or over plain http never becomes a card', async (t) => {
  const page = await rail(t, { trailer_url: 'http://www.youtube.com/watch?v=abc', extras: [{ id: 'other', extra_type: 'brand_new_kind', title: '' }] })
  assert.deepEqual(page.labels(), ['extras.type.other'])
})

test('the trailer dialog shows the link as a large code, and closing it hands the focus back to the trailer card once', async (t) => {
  let dialog
  function Host() {
    dialog = useTrailerDialog()
    return dialog.dialog
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = createRoot()
  await act(async () => root.render(React.createElement(Host)))
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => dialog.open('https://www.youtube.com/watch?v=abc123'))
  assert.equal(one(root.container, 'QR').props.value, 'https://www.youtube.com/watch?v=abc123')
  const close = one(root.container, 'Button')
  assert.equal(close.props.hasTVPreferredFocus, true)
  await act(async () => close.props.onPress())
  assert.equal(all(root.container, 'QR').length, 0)
  assert.equal(dialog.refocus, true)
  await act(async () => t.mock.timers.tick(399))
  assert.equal(dialog.refocus, true, 'the request stays up until the mounted card has seen it')
  await act(async () => t.mock.timers.tick(1))
  assert.equal(dialog.refocus, false)
})

test('the trailer card takes the focus back when the dialog asks for it', async (t) => {
  const page = await rail(t, {
    trailer_url: 'https://www.youtube.com/watch?v=abc123',
    extras: [{ id: 'a', extra_type: 'trailer', title: '' }, { id: 'b', extra_type: 'short', title: '' }],
  }, { focusTrailer: true })
  assert.deepEqual(page.cards().map((card) => card.props.hasTVPreferredFocus), [false, false, true])
})
