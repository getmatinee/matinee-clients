// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for shared look rules of the phone app

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, React, require: () => 'cover-mark' })

const stubs: Record<string, string> = {
  'react-native': [
    'export const Platform={OS:"android",Version:36}',
    'export const StyleSheet={create:(s)=>s,absoluteFill:{}}',
    'export const View=(p)=>globalThis.React.createElement("View",p)',
    'export const Image=(p)=>globalThis.React.createElement("Image",p)',
    'export const Pressable=(p)=>globalThis.React.createElement("Pressable",p)',
  ].join(';'),
  'react-native-reanimated': 'export default {View:(p)=>globalThis.React.createElement("AnimatedView",p)}',
  './Icon': 'export default (p)=>globalThis.React.createElement("Icon",p)',
  './usePressScale': 'export const usePressScale=()=>({style:{},onPressIn(){},onPressOut(){}})',
  '../../api': 'export const assetUrl=(p)=>p?"https://server.test"+p:undefined',
  '../../hooks/useAssetTokenEpoch': 'export const useAssetTokenEpoch=()=>0',
  '../connectivity': 'export const onServerRecovered=(l)=>{globalThis.serverRecovered=l;return()=>{}}',
  '../ThemeContext': 'export const useColors=()=>({fill2:"#222",text:"#F2EFEA"})',
  '../../i18n': 'export const t=(k)=>k',
  './FadeImage': 'export default (p)=>globalThis.React.createElement("FadeImage",p)',
  './Txt': 'export default (p)=>globalThis.React.createElement("Txt",p)',
  'expo-haptics': 'export const AndroidHaptics={Confirm:"confirm",Context_Click:"context-click",Long_Press:"long-press",Toggle_On:"toggle-on",Toggle_Off:"toggle-off"};export const ImpactFeedbackStyle={};export const NotificationFeedbackType={};export const impactAsync=()=>Promise.resolve();export const notificationAsync=()=>Promise.resolve();export const performAndroidHapticsAsync=()=>Promise.resolve()',
}

registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(specifier, context)
  },
})

const { default: Artwork, artworkCorner, letterOf } = await import('./components/Artwork.tsx')
const { cardMarks } = await import('./components/MediaCard.tsx')
const theme = await import('./theme.ts')
const { androidHapticFor } = await import('./haptics.ts')
const { playerOrientation } = await import('./navigation.ts')

test('artwork takes the web corners, with the control corner for a small cover in a row', () => {
  const cases: [string, Parameters<typeof artworkCorner>, number][] = [
    ['a poster card', ['poster', 116], 12],
    ['a grid cell without a width', ['cover', undefined], 12],
    ['a 44 point track cover', ['cover', 44], 8],
    ['a cast portrait', ['round', 92], 999],
  ]
  for (const [name, args, expected] of cases) assert.equal(artworkCorner(...args), expected, name)
  assert.deepEqual([theme.radius.control, theme.radius.card, theme.radius.dialog], [8, 12, 16])
})

type Node = { type: unknown; props: Record<string, any>; children: unknown[] }
type Root = { container: { queryAll: (match: (node: Node) => boolean) => Node[] } }
const hosts = (root: Root, type: string) => root.container.queryAll((node) => node.type === type)
const marks = (root: Root) => root.container.queryAll((node) => node.type === 'Image' && node.props.source === 'cover-mark')
const words = (root: Root) => hosts(root, 'Txt').map((node) => node.props.children)

test('a cover whose picture is missing or failed shows the grey mark and never the title squeezed into it', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Artwork, { title: 'Sintel', shape: 'cover', width: 140 })))
  const [mark] = marks(root)
  assert.deepEqual(mark.props.style, { width: 59, height: 69, tintColor: '#F2EFEA', opacity: 0.34 })
  assert.deepEqual(words(root), ['common.noImage'])
  await act(async () => root.render(React.createElement(Artwork, { path: '/posters/1.jpg', title: 'Sintel', shape: 'poster', width: 116 })))
  const picture = hosts(root, 'FadeImage')
  assert.equal(picture.length, 1)
  assert.equal(marks(root).length, 0)
  await act(async () => picture[0].props.onError())
  assert.equal(hosts(root, 'FadeImage').length, 0)
  assert.equal(marks(root).length, 1)
  assert.deepEqual(words(root), [], 'a poster narrower than 120 points shows the mark alone')
  await act(async () => root.render(React.createElement(Artwork, { path: '/posters/2.jpg', title: 'Spring', shape: 'poster', width: 116 })))
  assert.equal(hosts(root, 'FadeImage').length, 1, 'a new picture gets its own try')
  await act(async () => root.unmount())
})

test('a cover that failed to load gets one more try after four seconds and another once the server is back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = createRoot()
  await act(async () => root.render(React.createElement(Artwork, { path: '/posters/3.jpg', title: 'Sintel', shape: 'poster', width: 140 })))
  await act(async () => hosts(root, 'FadeImage')[0].props.onError())
  assert.equal(hosts(root, 'FadeImage').length, 0)
  await act(async () => t.mock.timers.tick(3999))
  assert.equal(hosts(root, 'FadeImage').length, 0)
  await act(async () => t.mock.timers.tick(1))
  assert.equal(hosts(root, 'FadeImage').length, 1, 'the second try')
  await act(async () => hosts(root, 'FadeImage')[0].props.onError())
  await act(async () => t.mock.timers.tick(60000))
  assert.equal(hosts(root, 'FadeImage').length, 0, 'no third try while nothing changed')
  await act(async () => (globalThis as unknown as { serverRecovered: () => void }).serverRecovered())
  assert.equal(hosts(root, 'FadeImage').length, 1, 'a server that is back gets the picture asked again')
  await act(async () => root.unmount())
})

test('a small cover in a row shows the mark without the label', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Artwork, { path: '/covers/1.jpg', title: 'Track', shape: 'cover', width: 44 })))
  await act(async () => hosts(root, 'FadeImage')[0].props.onError())
  assert.equal(marks(root)[0].props.style.width, 18)
  assert.deepEqual(words(root), [])
  await act(async () => root.unmount())
})

test('a frame that its caller reshapes sizes the mark by the frame it really has', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Artwork, { title: 'Featured', shape: 'still', width: 358, style: { aspectRatio: 358 / 150 } })))
  assert.equal(marks(root)[0].props.style.width, 85, 'the expected 16:9 frame is used until the layout arrives')
  const frame = root.container.queryAll((node) => node.type === 'View' && typeof node.props.onLayout === 'function')[0]
  await act(async () => frame.props.onLayout({ nativeEvent: { layout: { width: 358, height: 150 } } }))
  assert.equal(marks(root)[0].props.style.width, 63)
  await act(async () => frame.props.onLayout({ nativeEvent: { layout: { width: 358, height: 120 } } }))
  assert.equal(marks(root)[0].props.style.width, 50)
  await act(async () => root.unmount())
})

test('a round picture keeps the letter of the title, also once its picture failed', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Artwork, { path: '/people/1.jpg', title: ' sintel', shape: 'round', width: 92 })))
  await act(async () => hosts(root, 'FadeImage')[0].props.onError())
  assert.deepEqual(words(root), ['S'])
  assert.equal(marks(root).length, 0)
  await act(async () => root.unmount())
  assert.equal(letterOf('  élan'), 'É')
})

test('a tile with its own symbol in the middle keeps an empty frame bare', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Artwork, { title: 'Trailer', shape: 'still', width: 220, placeholder: 'none' })))
  assert.equal(marks(root).length, 0)
  assert.deepEqual(words(root), [])
  await act(async () => root.unmount())
})

test('a wide card that writes its own title over the frame shows the mark without the label', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Artwork, { title: 'Featured', shape: 'still', width: 358, placeholder: 'mark' })))
  assert.equal(marks(root).length, 1)
  assert.deepEqual(words(root), [])
  await act(async () => root.unmount())
})

test('tints set the ink to a share as the web does, also for a palette colour that has its own alpha', () => {
  assert.equal(theme.withAlpha('#E7BE72', 0.15), 'rgba(231, 190, 114, 0.15)')
  assert.equal(theme.withAlpha('rgba(15, 13, 12, 0.7)', 0.4), 'rgba(15, 13, 12, 0.4)')
  assert.equal(theme.withAlpha('transparent', 0.5), 'transparent')
})

test('the large text roles stop growing at 1.3 times while body text follows the system', () => {
  assert.equal(theme.DISPLAY_SCALE_LIMIT, 1.3)
  for (const role of ['display', 'displayCompact', 'pageTitle', 'title'] as const) assert.ok(theme.capsFontScale(role), role)
  for (const role of ['body', 'secondary', 'caption', 'label'] as const) assert.equal(theme.capsFontScale(role), false, role)
  assert.deepEqual([theme.textStyles.display.fontSize, theme.textStyles.displayCompact.fontSize, theme.textStyles.pageTitle.fontSize], [31, 28, 25])
})

test('a link of one text line takes a finger over the full touch height', () => {
  for (const role of ['secondary', 'caption'] as const) {
    const slop = theme.lineSlop(role)
    assert.ok(theme.textStyles[role].lineHeight + slop.top + slop.bottom >= theme.touchTarget, role)
  }
})

test('Android haptics fall back to the click every version knows', () => {
  const cases: [string, Parameters<typeof androidHapticFor>, string][] = [
    ['a heart on Android 14', ['on', 34], 'toggle-on'],
    ['a heart on Android 10', ['on', 29], 'context-click'],
    ['a finished download on Android 11', ['success', 30], 'confirm'],
    ['a finished download on Android 7', ['success', 24], 'context-click'],
    ['a long press anywhere', ['long', 24], 'long-press'],
  ]
  for (const [name, args, expected] of cases) assert.equal(androidHapticFor(...args), expected, name)
})

test('only iOS sets the player orientation through the screen, Android leaves it to the landscape lock', () => {
  assert.equal(playerOrientation('android'), undefined)
  assert.equal(playerOrientation('ios'), 'all')
})

test('a card shows the played share inside its frame, and a badge instead once the title is watched', () => {
  const cases: [string, Parameters<typeof cardMarks>, ReturnType<typeof cardMarks>][] = [
    ['an untouched title', [undefined, undefined], { bar: null, badge: false }],
    ['a started title', [0.4, false], { bar: 0.4, badge: false }],
    ['a watched title with an old position', [0.9, true], { bar: null, badge: true }],
    ['a share beyond the end', [1.4, false], { bar: 1, badge: false }],
  ]
  for (const [name, args, expected] of cases) assert.deepEqual(cardMarks(...args), expected, name)
})

test('a state drawing stays a handful of strokes inside its grid', async () => {
  const { GRID, drawings } = await import('./components/illustrations.ts')
  for (const [name, shapes] of Object.entries<import('./components/illustrations.ts').Shape[]>(drawings)) {
    assert.ok(shapes.length <= 5, `${name} has ${shapes.length} shapes`)
    for (const shape of shapes) {
      const numbers = [...(shape.d?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number), ...(shape.rect ?? []), ...(shape.circle ?? [])]
      assert.ok(numbers.length > 0, `${name} has a shape without a form`)
      assert.ok(numbers.every((value) => value >= 0 && value <= GRID), `${name} leaves the grid`)
    }
  }
})
