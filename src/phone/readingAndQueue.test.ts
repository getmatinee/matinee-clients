// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for long descriptions and the queue list

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, React })

const host = (name: string) => `(p)=>globalThis.React.createElement("${name}",p)`
const stubs: Record<string, string> = {
  'react-native': [
    'export const StyleSheet={create:(s)=>s}',
    `export const View=${host('View')}`,
    `export const Pressable=${host('Pressable')}`,
    `export const FlatList=${host('FlatList')}`,
  ].join(';'),
  '../../../i18n': 'export const t=(k)=>k',
  '../Txt': `export default ${host('Txt')}`,
  '../IconButton': `export default ${host('IconButton')}`,
  './TrackRow': `export default ${host('TrackRow')}`,
}

registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(specifier, context)
  },
})

const { default: Overview } = await import('./components/video/Overview.tsx')
const { default: QueueView } = await import('./components/audio/QueueView.tsx')

type Node = { type: unknown; props: Record<string, any> }
type Root = { container: { queryAll: (match: (node: Node) => boolean) => Node[] } }
const hosts = (root: Root, type: string) => root.container.queryAll((node) => node.type === type)
const laidOut = (height: number) => ({ nativeEvent: { layout: { height } } })

async function measured(root: Root, clamped: number, full: number) {
  const [shown, copy] = hosts(root, 'Txt')
  assert.equal(copy.props.accessibilityElementsHidden, true, 'the copy that measures stays out of the screen reader')
  await act(async () => {
    shown.props.onLayout(laidOut(clamped))
    copy.props.onLayout(laidOut(full))
  })
}

test('a description that was cut opens on a tap and clamps again on the next', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Overview, { text: 'A long story', lines: 3 })))
  assert.equal(hosts(root, 'Pressable')[0].props.disabled, true, 'nothing to tap before the text is measured')
  await measured(root, 66, 198)
  const block = () => hosts(root, 'Pressable')[0]
  const words = () => hosts(root, 'Txt').map((node) => node.props.children)
  assert.equal(block().props.disabled, false)
  assert.deepEqual(words(), ['A long story', 'common.showMore'])
  assert.equal(hosts(root, 'Txt')[0].props.numberOfLines, 3)
  await act(async () => block().props.onPress())
  assert.equal(hosts(root, 'Txt')[0].props.numberOfLines, undefined)
  assert.equal(hosts(root, 'Txt')[0].props.onLayout, undefined, 'the open height never counts as the clamped one')
  assert.deepEqual(words(), ['A long story', 'common.showLess'])
  assert.deepEqual(block().props.accessibilityState, { expanded: true })
  await act(async () => block().props.onPress())
  assert.equal(hosts(root, 'Txt')[0].props.numberOfLines, 3)
  await act(async () => root.unmount())
})

test('a description that fits takes no tap, so the row around it keeps the press', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Overview, { text: 'Short', lines: 2, toggleLabel: false })))
  await measured(root, 44, 44)
  const [block] = hosts(root, 'Pressable')
  assert.equal(block.props.disabled, true)
  assert.equal(block.props.accessible, false)
  assert.deepEqual(hosts(root, 'Txt').map((node) => node.props.children), ['Short'])
  await act(async () => root.unmount())
})

test('an episode description opens without a label and hands the long press to its row', async () => {
  const root = createRoot()
  let menus = 0
  await act(async () => root.render(React.createElement(Overview, { text: 'A long episode', lines: 2, variant: 'secondary', toggleLabel: false, onLongPress: () => { menus += 1 } })))
  await measured(root, 40, 120)
  const [block] = hosts(root, 'Pressable')
  assert.equal(block.props.disabled, false)
  assert.deepEqual(hosts(root, 'Txt').map((node) => node.props.children), ['A long episode'])
  block.props.onLongPress()
  assert.equal(menus, 1)
  await act(async () => root.unmount())
})

// The platform can report the layout of a page that arrives from the network before the effects of its first render ran
function LaidOutAtOnce({ root, clamped, full, children }: { root: Root; clamped: number; full: number; children: React.ReactNode }) {
  React.useLayoutEffect(() => {
    const [shown, copy] = hosts(root, 'Txt')
    shown.props.onLayout(laidOut(clamped))
    copy.props.onLayout(laidOut(full))
  }, [root, clamped, full])
  return children
}

test('a measurement that arrives with the first render is kept', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(LaidOutAtOnce, { root, clamped: 40, full: 120, children: React.createElement(Overview, { text: 'A long episode', lines: 2 }) })))
  assert.equal(hosts(root, 'Pressable')[0].props.disabled, false)
  await act(async () => root.unmount())
})

test('a new text is laid out and measured anew, also when it clamps to the same height', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Overview, { text: 'The overview of the list', lines: 3 })))
  await measured(root, 66, 66)
  const before = hosts(root, 'Txt')[0]
  await act(async () => root.render(React.createElement(Overview, { text: 'The longer overview of the page', lines: 3 })))
  assert.notEqual(hosts(root, 'Txt')[0], before, 'the platform only reports the layout of a text it has not laid out before')
  assert.equal(hosts(root, 'Pressable')[0].props.disabled, true)
  await measured(root, 66, 198)
  assert.equal(hosts(root, 'Pressable')[0].props.disabled, false)
  await act(async () => root.unmount())
})

const track = (id: string) => ({ mediaFileId: id, trackTitle: `Track ${id}`, artist: 'Artist', albumTitle: 'Album', durationSeconds: 200 })

test('the queue opens at the playing entry only once it knows the height of a row', async () => {
  const root = createRoot()
  const queue = Array.from({ length: 12 }, (_, position) => track(String(position)))
  await act(async () => root.render(React.createElement(QueueView, { queue, index: 7, playing: true, onJump() {}, onRemove() {} } as never)))
  assert.equal(hosts(root, 'FlatList').length, 0, 'no list before a row was measured')
  const [sample] = hosts(root, 'TrackRow')
  assert.equal(sample.props.title, 'Track 7')
  await act(async () => hosts(root, 'View')[0].props.onLayout(laidOut(64)))
  const [list] = hosts(root, 'FlatList')
  assert.equal(list.props.initialScrollIndex, 5)
  assert.deepEqual(list.props.getItemLayout(queue, 5), { length: 64, offset: 320, index: 5 })
  await act(async () => root.unmount())
})

test('a queue near its start opens at the top', async () => {
  const root = createRoot()
  const queue = [track('a'), track('b'), track('c')]
  await act(async () => root.render(React.createElement(QueueView, { queue, index: 2, playing: false, onJump() {}, onRemove() {} } as never)))
  await act(async () => hosts(root, 'View')[0].props.onLayout(laidOut(60)))
  assert.equal(hosts(root, 'FlatList')[0].props.initialScrollIndex, undefined)
  await act(async () => root.unmount())
})
