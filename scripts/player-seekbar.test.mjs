// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Exercises the seek bar's ghost cursor against the focus it loses when the controls go away

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let holdDirection
let previewTime = 42
const prefetches = []
const Image = Object.assign((props) => React.createElement('Image', props), {
  prefetch: async (uri) => { prefetches.push(uri) },
})
test.mock.module('react-native', { exports: {
  View: 'View', Image, Pressable: 'Pressable',
  StyleSheet: { create: (styles) => styles },
  Animated: { Value: class { setValue() {} }, spring: () => ({ start() {} }), View: 'View' },
} })
mock('../src/components/FocusGuide.tsx', { default: 'Guide' })
mock('../src/components/Txt.tsx', { default: 'Text' })
mock('../src/theme.ts', { colors: {}, radius: {}, space: {}, focus: {} })
mock('../src/i18n.ts', { t: (key) => key })
mock('../src/hooks/useSeekKeys.ts', { useSeekKeys: ({ onPreview }) => ({
  reset() {}, beginHold: (direction) => { holdDirection = direction; onPreview(previewTime) },
}) })

const { default: SeekBar } = await import('../src/components/player/SeekBar.tsx')
const { trickplayPreview } = await import('../src/trickplay.ts')

function mount(t, ghosts, props = {}) {
  holdDirection = null
  previewTime = 42
  prefetches.length = 0
  const ref = React.createRef()
  const root = createRoot()
  act(() => root.render(React.createElement(SeekBar, {
    ref, position: 10, duration: 100, focusable: true, onCommit() {},
    onGhostChange: (seconds) => ghosts.push(seconds),
    ...props,
  })))
  t.after(() => act(() => root.unmount()))
  return { root, row: one(root.container, 'Pressable'), ref }
}

test('losing focus with no cursor on screen reports nothing', (t) => {
  const ghosts = []
  const { row } = mount(t, ghosts)
  act(() => row.props.onBlur())
  assert.deepEqual(ghosts, [], 'a blur without a cursor must not report one cleared')
})

test('losing focus while a cursor waits clears it once', (t) => {
  const ghosts = []
  const { row, ref } = mount(t, ghosts)
  act(() => ref.current.beginHold('forward'))
  assert.equal(holdDirection, 'forward')
  assert.deepEqual(ghosts, [42])
  act(() => row.props.onBlur())
  assert.deepEqual(ghosts, [42, null])
  act(() => row.props.onBlur())
  assert.deepEqual(ghosts, [42, null], 'a second blur has nothing left to clear')
})

test('cancelling reports whether a cursor was there to cancel', (t) => {
  const ghosts = []
  const { ref } = mount(t, ghosts)
  assert.equal(ref.current.cancelGhost(), false)
  act(() => ref.current.beginHold('back'))
  assert.equal(ref.current.cancelGhost(), true)
  assert.deepEqual(ghosts, [42, null])
})

test('moving the seek ghost crops a retained sheet and prefetches each neighbor only once', (t) => {
  const manifest = { interval: 2, count: 203, width: 320, height: 180, columns: 10, rows: 10,
    url_template: '/api/trickplay/file/{index}.jpg?v=one' }
  const { root, ref } = mount(t, [], {
    duration: 406,
    thumbnailForTime: (time) => trickplayPreview(manifest, 'file', time, 'token', 'https://server.example'),
  })
  const move = (time) => act(() => { previewTime = time; ref.current.beginHold('forward') })
  move(0)
  const image = one(root.container, 'Image')
  const source = image.props.source
  assert.equal(source.uri, 'https://server.example/api/trickplay/file/1.jpg?v=one&token=token')
  assert.equal(image.props.fadeDuration, 0)
  move(22)
  assert.equal(one(root.container, 'Image'), image)
  assert.equal(image.props.source, source)
  assert.deepEqual(image.props.style, { position: 'absolute', width: 2400, height: 1350, left: -240, top: -135 })
  assert.deepEqual(prefetches, [])
  move(180)
  move(182)
  assert.deepEqual(prefetches, ['https://server.example/api/trickplay/file/2.jpg?v=one&token=token'])
  move(9999)
  assert.match(image.props.source.uri, /\/3\.jpg\?/)
  assert.equal(image.props.style.left, -480)
  assert.equal(image.props.style.top, -0)
})

test('every chapter start after zero leaves a mark at its share of the bar, and the cursor names the chapter it is in', (t) => {
  const { root, ref } = mount(t, [], {
    duration: 200,
    chapterStarts: [0, 40, 150, 200],
    chapterAt: (time) => (time < 40 ? 'Opening' : time < 150 ? 'The plan' : 'Escape'),
  })
  const marks = all(root.container, (node) => node.type === 'View' && [].concat(node.props.style).some((style) => typeof style?.left === 'string'))
  assert.deepEqual(marks.map((node) => [].concat(node.props.style).find((style) => typeof style?.left === 'string').left), ['20%', '75%'])
  const texts = () => all(root.container, 'Text').map((node) => node.props.children)
  assert.ok(!texts().includes('The plan'), 'the name shows only while seeking')
  act(() => ref.current.beginHold('forward'))
  assert.ok(texts().includes('The plan'))
})

test('the bar tells the screen reader what it is and the time it stands at, the cursor first', (t) => {
  const { root, ref } = mount(t, [])
  const spoken = () => {
    const { accessibilityLabel, accessibilityValue } = one(root.container, 'Pressable').props
    return [accessibilityLabel, accessibilityValue?.text]
  }
  assert.deepEqual(spoken(), ['player.seek', '0:10 / 1:40'])
  act(() => ref.current.beginHold('forward'))
  assert.deepEqual(spoken(), ['player.seek', '0:42 / 1:40'])
})
