// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for colours around the hero picture

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

const calls: string[] = []
const stored = { resolve: null as ((value: string | null) => void) | null }
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, React, heroCalls: calls, heroStored: stored })

const themeContext = new URL('./ThemeContext.tsx', import.meta.url).href
const host = (type: string) => `export default (p)=>globalThis.React.createElement("${type}",p)`

const stubs: Record<string, string> = {
  'react-native': [
    'export const Platform={OS:"android"}',
    'export const Appearance={setColorScheme:(s)=>globalThis.heroCalls.push("scheme "+s)}',
    'export const StyleSheet={create:(s)=>s,absoluteFill:{}}',
    'export const useWindowDimensions=()=>({width:400,height:800})',
    'export const View=(p)=>globalThis.React.createElement("View",p)',
    'export const Pressable=(p)=>globalThis.React.createElement("Pressable",p)',
    'export const RefreshControl=(p)=>globalThis.React.createElement("RefreshControl",p)',
    'export const StatusBar=(p)=>globalThis.React.createElement("StatusBar",p)',
  ].join(';'),
  '../../modules/phone-system': 'export default {setNavigationBarStyle:(dark)=>{globalThis.heroCalls.push("bar "+(dark?"dark":"light"));return Promise.resolve()}}',
  '../durableStorage': 'export default {get:()=>new Promise((r)=>{globalThis.heroStored.resolve=r}),set:()=>Promise.resolve()}',
  'expo-linear-gradient': 'export const LinearGradient=(p)=>globalThis.React.createElement("LinearGradient",p)',
  'react-native-reanimated': 'export default {View:(p)=>globalThis.React.createElement("AnimatedView",p)};export const Extrapolation={};export const interpolate=()=>0;export const useSharedValue=(v)=>({value:v});export const useAnimatedStyle=(f)=>f();export const useAnimatedScrollHandler=()=>()=>{}',
  'react-native-worklets': 'export const scheduleOnRN=()=>{}',
  '@react-navigation/native': 'export const useIsFocused=()=>true;export const useNavigation=()=>({})',
  '../../i18n': 'export const t=(k)=>k',
  '../motion': 'export const useReducedMotion=()=>false;export const durations={ambiance:400}',
  './Icon': host('Icon'),
  './FadeImage': host('FadeImage'),
  './Screen': 'export const useRefreshColors=()=>({})',
  './Txt': host('Txt'),
  'react-native-safe-area-context': 'export const useSafeAreaInsets=()=>({top:24,bottom:0,left:0,right:0})',
  '../../../api': 'export const assetUrl=(p)=>p?"https://server.test"+p:undefined',
  '../../../hooks/useAssetTokenEpoch': 'export const useAssetTokenEpoch=()=>0',
  '../Artwork': host('Artwork'),
  '../FadeImage': host('FadeImage'),
  '../HeroScreen': 'export const useHeroBar=()=>76;export const useHeroParallax=()=>({})',
  '../Txt': `import { useColors } from ${JSON.stringify(themeContext)};export default (p)=>globalThis.React.createElement("Txt",{...p,ink:useColors().text})`,
}

registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(specifier, context)
  },
})

const { AccountPalette, DarkBand, ThemeProvider, useColors } = await import('./ThemeContext.tsx')
const { palettes, wordmarkVariant } = await import('./theme.ts')
const { default: DetailHero } = await import('./components/video/DetailHero.tsx')
const { barFade, heroShift } = await import('./components/HeroScreen.tsx')
const { sessionPick, showsAmbiance } = await import('./components/Ambiance.tsx')

test('a stored light theme draws nothing until it is read, so the first frame is already light', async () => {
  const seen: string[] = []
  function Probe() {
    seen.push(useColors().background)
    return null
  }
  const root = createRoot()
  await act(async () => root.render(React.createElement(ThemeProvider, null, React.createElement(Probe))))
  assert.deepEqual(seen, [])
  await act(async () => stored.resolve?.('light'))
  assert.deepEqual(seen, [palettes.light.background])
  assert.deepEqual(calls, ['scheme light', 'bar light'], 'native dialogs, keyboard and navigation bar follow the palette')
  await act(async () => root.unmount())
})

test('a dark band keeps the account theme, and a sheet opened from it draws in that theme again', async () => {
  const seen: Record<string, string> = {}
  const Probe = ({ at }: { at: string }) => {
    seen[at] = useColors().background
    return null
  }
  stored.resolve = null
  const root = createRoot()
  await act(async () => root.render(
    React.createElement(ThemeProvider, null,
      React.createElement(DarkBand, null,
        React.createElement(Probe, { at: 'band' }),
        React.createElement(AccountPalette, null, React.createElement(Probe, { at: 'sheet' })))),
  ))
  await act(async () => stored.resolve?.('light'))
  assert.equal(seen.band, palettes.dark.background)
  assert.equal(seen.sheet, palettes.light.background)
  assert.equal(wordmarkVariant('light', palettes.dark), 'dark', 'the logo on a dark band is the dark one')
  assert.equal(wordmarkVariant('classic', palettes.dark), 'classic')
  await act(async () => root.unmount())
})

test('the detail hero stays dark in the light palette and fades into the cream page below it', async () => {
  stored.resolve = null
  const root = createRoot()
  await act(async () => root.render(
    React.createElement(ThemeProvider, null, React.createElement(DetailHero, { title: 'Sintel', backdropPath: '/backdrops/sintel.jpg' })),
  ))
  await act(async () => stored.resolve?.('light'))
  const title = root.container.queryAll((node) => node.type === 'Txt' && node.props.children === 'Sintel')[0]
  assert.equal(title.props.ink, palettes.dark.text)
  assert.equal(title.props.variant, 'display')
  const fades = root.container.queryAll((node) => node.type === 'LinearGradient').map((node) => node.props.colors)
  assert.deepEqual(fades.at(-1), [palettes.dark.background, palettes.light.background])
  assert.equal(root.container.queryAll((node) => node.type === 'Artwork').length, 0, 'the poster shows only without a backdrop')
  await act(async () => root.unmount())
})

test('the bar turns solid as the picture passes under it, and at once on a page without one', () => {
  assert.deepEqual(barFade(225, 76), [85, 149])
  assert.deepEqual(barFade(0, 76), [-2, -1])
})

test('the picture drifts behind the page and stretches into an overscroll without leaving a gap', () => {
  assert.deepEqual(heroShift(100, 225, true), { translateY: 60, scale: 1 })
  assert.deepEqual(heroShift(100, 225, false), { translateY: 0, scale: 1 })
  const pulled = heroShift(-90, 225, false)
  assert.equal(pulled.translateY, -45)
  assert.equal(pulled.scale, 1.4)
  assert.equal(225 / 2 - (225 * pulled.scale) / 2 + pulled.translateY, -90, 'the top edge follows the finger')
})

test('the ambiance photo shows in the dark and classic palettes only and stays the same for the session', () => {
  assert.equal(showsAmbiance('light'), false)
  assert.equal(showsAmbiance('dark'), true)
  assert.equal(showsAmbiance('classic'), true)
  const first = sessionPick('test', ['a', 'b'], () => 0.9)
  assert.equal(first, 'b')
  assert.equal(sessionPick('test', ['a', 'b'], () => 0.1), 'b')
})
