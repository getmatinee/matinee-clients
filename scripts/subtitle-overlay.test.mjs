// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The TV subtitle layer shows the cue due at the position minus the offset, keeps top cues at the top and draws the box or the outline the account chose

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, View: 'View', Text: 'Text',
  StyleSheet: { create: (styles) => styles, absoluteFill: { position: 'absolute' } },
} })

const { default: SubtitleOverlay, clockTime } = await import('../src/components/player/SubtitleOverlay.tsx')
const { cueLook, DEFAULT_SUBTITLE_APPEARANCE } = await import('../src/subtitleAppearance.ts')
const { parseWebVtt } = await import('../src/webvtt.ts')

const cues = parseWebVtt([
  'WEBVTT', '',
  '00:00:02.000 --> 00:00:04.000', 'Opening line', '',
  '00:00:08.000 --> 00:00:10.000 line:0', 'A sign at the top', '',
  '00:00:22.000 --> 00:00:24.000', '<i>Whispered</i>', '',
].join('\n'))

function render(t, props) {
  const root = createRoot()
  act(() => root.render(React.createElement(SubtitleOverlay, {
    cues, position: 0, running: false, offsetMs: 0, look: cueLook(DEFAULT_SUBTITLE_APPEARANCE, 26), topInset: 27, bottomInset: 40, sideInset: 48, ...props,
  })))
  t.after(() => act(() => root.unmount()))
  return root
}
const shown = (root) => all(root.container, (node) => node.type === 'Text' && typeof node.props.children === 'string').map((node) => node.props.children)

test('a positive offset shows each cue that much later', (t) => {
  assert.deepEqual(shown(render(t, { position: 3 })), ['Opening line'])
  assert.deepEqual(shown(render(t, { position: 3, offsetMs: 1500 })), [], 'the cue that starts at 2 now starts at 3.5')
  assert.deepEqual(shown(render(t, { position: 5, offsetMs: 1500 })), ['Opening line'], 'the cue that ended at 4 now ends at 5.5')
  assert.deepEqual(shown(render(t, { position: 21, offsetMs: -1500 })), ['Whispered'])
})

test('a cue the file pins to the top sits under the top inset, dialogue above the bottom inset', (t) => {
  const top = render(t, { position: 9 })
  const stack = all(top.container, (node) => node.type === 'View' && [].concat(node.props.style).some((style) => style?.top === 27))
  assert.equal(stack.length, 1)
  const bottom = render(t, { position: 3 })
  assert.equal(all(bottom.container, (node) => node.type === 'View' && [].concat(node.props.style).some((style) => style?.bottom === 40)).length, 1)
})

test('the outline draws an edge layer instead of a box, and italics stay italic', (t) => {
  const outline = render(t, { position: 23, look: cueLook({ ...DEFAULT_SUBTITLE_APPEARANCE, subtitle_background: 'outline' }, 26) })
  assert.equal(shown(outline).length, 2, 'the glow and the edge layer')
  const boxed = render(t, { position: 23 })
  assert.equal(shown(boxed).length, 1)
  const italic = all(boxed.container, (node) => node.type === 'Text' && node.props.children === 'Whispered')[0]
  assert.ok([].concat(...[].concat(italic.props.style)).some((style) => style?.fontStyle === 'italic'))
})

test('between two time reports the layer counts on for at most a second, and not at all while paused', () => {
  assert.equal(clockTime(10, 1000, 1400, true), 10.4)
  assert.equal(clockTime(10, 1000, 5000, true), 11)
  assert.equal(clockTime(10, 1000, 1400, false), 10)
})
