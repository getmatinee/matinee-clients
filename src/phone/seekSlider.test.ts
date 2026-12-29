// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The video seek bar under a screen reader, whose up and down swipes seek by the step of the player buttons

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const here = (path: string) => new URL(path, import.meta.url).href
test.mock.module('react-native', {
  exports: { Image: { prefetch: async () => true }, PanResponder: { create: () => ({ panHandlers: {} }) }, StyleSheet: { create: (styles: object) => styles }, View: 'View' },
})
test.mock.module(here('../i18n.ts'), { exports: { t: (key: string) => key } })
test.mock.module(here('./components/video/PlayerChrome.tsx'), { exports: { ChromeText: 'ChromeText', useChrome: () => ({}) } })
test.mock.module(here('./components/video/SpriteFrame.tsx'), { exports: { default: 'SpriteFrame' } })

const { default: SeekSlider } = await import('./components/video/SeekSlider.tsx')

test('a screen reader moves the seek bar ten seconds at a time, inside the film and never before its length is known', async (t) => {
  const sought: number[] = []
  const root = createRoot()
  t.after(async () => { await act(async () => root.unmount()) })
  const swipe = async (actionName: string, position: number, duration: number) => {
    sought.length = 0
    await act(async () => root.render(React.createElement(SeekSlider, { position, duration, onScrub: () => {}, onCommit: (seconds: number) => sought.push(seconds) })))
    const bar = root.container.queryAll((node) => node.props.accessibilityRole === 'adjustable')[0]
    assert.deepEqual(bar.props.accessibilityActions, [{ name: 'increment' }, { name: 'decrement' }])
    await act(async () => bar.props.onAccessibilityAction({ nativeEvent: { actionName } }))
    return sought
  }
  assert.deepEqual(await swipe('increment', 100, 6000), [110])
  assert.deepEqual(await swipe('decrement', 100, 6000), [90])
  assert.deepEqual(await swipe('decrement', 4, 6000), [0])
  assert.deepEqual(await swipe('increment', 0, 0), [])
})
