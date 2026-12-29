// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for covers without a picture

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.require = () => 'cover-mark'
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, View: 'View', Pressable: 'Pressable', Image: 'Image', TVFocusGuideView: 'Guide',
  StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  FlatList: ({ data, renderItem, ...props }) => React.createElement('List', props,
    data.map((item, index) => React.createElement(React.Fragment, { key: props.keyExtractor(item) }, renderItem({ item, index })))),
} })
const mock = (path, exports) => test.mock.module(new URL(path, import.meta.url).href, { exports })
const recovered = new Set()
mock('../src/connectivity.ts', { onServerRecovered: (listener) => { recovered.add(listener); return () => recovered.delete(listener) } })
mock('../src/api.ts', { assetUrl: (path) => path, currentAssetTokenEpoch: () => 0, onAssetTokenChange: () => () => {} })
mock('../src/lib/uiSound.ts', { playUiSound() {} })
mock('../src/components/Txt.tsx', { default: 'Text' })
mock('../src/i18n.ts', { t: (key) => key })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mockMotion(test)

const { default: PosterCard } = await import('../src/components/PosterCard.tsx')
const { default: EntityRail } = await import('../src/components/EntityRail.tsx')
const { colors } = await import('../src/theme.ts')

const marks = (node) => all(node, (child) => child.type === 'Image' && child.props.source === 'cover-mark')
const words = (node) => all(node, 'Text').map((text) => text.props.children)

async function mount(t, element) {
  const root = createRoot()
  await act(async () => root.render(element))
  t.after(async () => { await act(async () => root.unmount()) })
  return root
}

const poster = (props) => React.createElement(PosterCard, { title: 'Johnny English', onPress() {}, ...props })

test('a poster without a picture shows the grey mark and the label, with the title only below the frame and as its name', async (t) => {
  const root = await mount(t, poster({ width: 150 }))
  const frame = one(root.container, 'Pressable')
  assert.equal(frame.props.accessibilityLabel, 'Johnny English')
  assert.deepEqual(marks(frame)[0].props.style, { width: 60, height: 71, tintColor: colors.text, opacity: 0.34 }, 'sized by the art inside the focus ring')
  assert.deepEqual(words(frame), ['common.noImage'])
  assert.deepEqual(words(root.container), ['common.noImage', 'Johnny English'])
})

test('a poster narrower than the label limit shows the mark alone', async (t) => {
  const root = await mount(t, poster({ width: 100 }))
  assert.equal(marks(root.container).length, 1)
  assert.deepEqual(words(one(root.container, 'Pressable')), [])
})

test('a poster keeps retrying its picture and only shows the mark once the last retry failed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t, poster({ width: 150, posterUrl: '/poster.jpg?token=a' }))
  for (const wait of [1500, 3000, 4500]) {
    await act(async () => one(root.container, 'Image').props.onError())
    assert.equal(marks(root.container).length, 0)
    await act(async () => t.mock.timers.tick(wait))
  }
  assert.equal(one(root.container, 'Image').props.source.uri, '/poster.jpg?token=a&retry=3')
  await act(async () => one(root.container, 'Image').props.onError())
  assert.equal(marks(root.container).length, 1)
  assert.equal(all(root.container, (node) => node.type === 'Image' && node.props.source?.uri).length, 0)
  await act(async () => root.render(poster({ width: 150, posterUrl: '/other.jpg?token=a' })))
  assert.equal(one(root.container, 'Image').props.source.uri, '/other.jpg?token=a', 'a new picture gets its own try')
})

test('a track cover in the search rail shows the mark, sized by the frame it measures, while people and artists keep their initial', async (t) => {
  const covers = await mount(t, React.createElement(EntityRail, { title: 'Tracks', cards: [{ key: 't', name: 'Song' }], shape: 'square', covers: true, onOpen() {} }))
  const card = one(covers.container, 'Pressable')
  assert.equal(card.props.accessibilityLabel, 'Song')
  assert.equal(marks(card).length, 0, 'without a frame from the caller the mark waits for the layout')
  const frame = one(card, (node) => node.type === 'View' && typeof node.props.onLayout === 'function')
  await act(async () => frame.props.onLayout({ nativeEvent: { layout: { width: 132, height: 132 } } }))
  assert.equal(marks(card)[0].props.style.width, 55)
  assert.deepEqual(words(card), ['common.noImage'])

  for (const shape of ['portrait', 'square']) {
    const people = await mount(t, React.createElement(EntityRail, { title: 'People', cards: [{ key: 'p', name: 'Rowan' }], shape, onOpen() {} }))
    const person = one(people.container, 'Pressable')
    assert.deepEqual(words(person), ['R'], shape)
    assert.equal(all(person, (node) => typeof node.props.onLayout === 'function').length, 0, shape)
  }
})

test('a picture that fails to load gives way to the initial or to the mark, whichever the card shows without one', async (t) => {
  const person = await mount(t, React.createElement(EntityRail, { title: 'People', cards: [{ key: 'p', name: 'Rowan', picture: '/rowan.jpg' }], shape: 'portrait', onOpen() {} }))
  await act(async () => one(person.container, 'Image').props.onError())
  assert.deepEqual(words(one(person.container, 'Pressable')), ['R'])

  const track = await mount(t, React.createElement(EntityRail, { title: 'Tracks', cards: [{ key: 't', name: 'Song', picture: '/song.jpg' }], shape: 'square', covers: true, onOpen() {} }))
  await act(async () => one(track.container, 'Image').props.onError())
  const frame = one(track.container, (node) => node.type === 'View' && typeof node.props.onLayout === 'function')
  await act(async () => frame.props.onLayout({ nativeEvent: { layout: { width: 132, height: 132 } } }))
  assert.equal(marks(track.container).length, 1)
})
