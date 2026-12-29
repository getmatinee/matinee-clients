// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The home hero shows a backdrop sharp and blurs a poster that stands in for one, opens its fade to the art, and names the facts of the focused title

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
test.mock.module('react-native', { exports: { View: 'View', StyleSheet: { create: (styles) => styles, absoluteFill: {} } } })
test.mock.module('expo-linear-gradient', { exports: { LinearGradient: 'Gradient' } })
const mock = (path, exports) => test.mock.module(new URL(path, import.meta.url).href, { exports })
mock('../src/theme.ts', {
  gradients: { heroFade: ['clear', 'espresso'], heroSide: ['dark', 'dim', 'clear'], heroTop: ['dark', 'dim', 'clear'] },
  gradientStops: { heroSide: [0, 0.6, 0.95], heroTop: [0, 0.3, 0.55] },
  space: {},
})
mock('../src/i18n.ts', { t: (key, values) => `${key}:${JSON.stringify(values)}` })
mock('../src/components/Txt.tsx', { default: 'Text' })
mock('../src/components/MetaRow.tsx', { MetaRow: 'Meta', MetaText: 'MetaText', RatingBadge: 'Rating' })
mockMotion(test)

const { HeroBackdrop, HeroDetails } = await import('../src/components/HeroBanner.tsx')

async function mount(t, element) {
  const root = createRoot()
  await act(async () => root.render(element))
  t.after(async () => { await act(async () => root.unmount()) })
  return root
}

test('a backdrop stays sharp while a poster in its place is blurred, and both zoom slowly', async (t) => {
  const root = await mount(t, React.createElement(HeroBackdrop, { item: { title: 'Title', backdropUrl: 'backdrop.jpg' }, height: 594 }))
  const picture = () => one(root.container, 'CrossFadeImage').props
  assert.deepEqual([picture().uri, picture().blurRadius, picture().kenBurns], ['backdrop.jpg', 0, true])
  await act(async () => root.render(React.createElement(HeroBackdrop, { item: { title: 'Title', backdropUrl: 'poster.jpg', blurred: true }, height: 594 })))
  assert.deepEqual([picture().uri, picture().blurRadius > 0], ['poster.jpg', true])
})

test('the fade stays clear down to 45 percent of the hero, the top bar and the text column sit on scrims, and the backdrop dims once the page has moved on', async (t) => {
  const root = await mount(t, React.createElement(HeroBackdrop, { item: { title: 'Title', backdropUrl: 'b.jpg' }, height: 594 }))
  const [top, bottom, side] = all(root.container, 'Gradient')
  assert.deepEqual(top.props.locations, [0, 0.3, 0.55])
  assert.deepEqual(bottom.props.locations, [0.45, 1])
  assert.deepEqual([side.props.locations, side.props.end], [[0, 0.6, 0.95], { y: 0.5, x: 1 }])
  assert.equal(one(root.container, 'Fade').props.visible, true)
  await act(async () => root.render(React.createElement(HeroBackdrop, { item: { title: 'Title', backdropUrl: 'b.jpg' }, height: 594, dimmed: true })))
  assert.deepEqual([one(root.container, 'Fade').props.visible, one(root.container, 'Fade').props.floor], [false, 0.35])
})

test('the details carry the meta line in the order of the web and two lines of overview', async (t) => {
  const root = await mount(t, React.createElement(HeroDetails, { item: {
    title: 'Sintel', backdropUrl: 'b.jpg', eyebrow: 'Continue watching', year: '2010', runtimeMinutes: 15, rating: 7.3, minutesLeft: 7, overview: 'A dragon.',
  } }))
  const meta = one(root.container, 'Meta').children.map((child) => child.type === 'Rating' ? `rating ${child.props.value}` : child.props.children)
  assert.deepEqual(meta, ['2010', 'detailCommon.minutes:{"count":15}', 'rating 7.3', 'detailCommon.remaining:{"minutes":7}'])
  const overview = all(root.container, 'Text').find((text) => text.props.children === 'A dragon.')
  assert.equal(overview.props.numberOfLines, 2)
  assert.ok(all(root.container, 'Text').some((text) => text.props.children === 'Continue watching'))
})

test('an episode shows its code in place of a runtime', async (t) => {
  const root = await mount(t, React.createElement(HeroDetails, { item: { title: 'Show', backdropUrl: 'b.jpg', episode: 'S2 E3', runtimeMinutes: 42 } }))
  assert.deepEqual(one(root.container, 'Meta').children.map((child) => child.props.children), ['S2 E3'])
})
