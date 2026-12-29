// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the reduce motion setting

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const system = { reduced: false, listener: null as ((value: boolean) => void) | null }
Object.assign(globalThis, { motionSystem: system })

const stubs: Record<string, string> = {
  'react-native': [
    'export const AccessibilityInfo={isReduceMotionEnabled:()=>Promise.resolve(globalThis.motionSystem.reduced),addEventListener:(_e,l)=>{globalThis.motionSystem.listener=l;return{remove(){}}}}',
    'export const StyleSheet={create:(s)=>s,absoluteFill:{}}',
  ].join(';'),
  'react-native-reanimated': [
    'const anim=(kind)=>(...args)=>({kind,args})',
    'export const withTiming=anim("timing")',
    'export const withSpring=anim("spring")',
    'export const withSequence=anim("sequence")',
    'export const withRepeat=anim("repeat")',
    'export const Easing={out:(f)=>f,quad:(t)=>t,bezier:()=>(t)=>t}',
    'export const useSharedValue=(v)=>globalThis.React.useState(()=>({value:v}))[0]',
    'export const useAnimatedStyle=(f)=>f()',
    'const View=(p)=>globalThis.React.createElement("AnimatedView",p)',
    'const Image=(p)=>globalThis.React.createElement("AnimatedImage",p)',
    'export default {View,Image}',
  ].join(';'),
}
Object.assign(globalThis, { React })

registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(specifier, context)
  },
})

const motion = await import('./motion.ts')
const { default: Appear } = await import('./components/Appear.tsx')
const { default: FadeImage } = await import('./components/FadeImage.tsx')
const { usePressScale } = await import('./components/usePressScale.ts')

const animated = (value: unknown) => typeof value === 'object' && value !== null && 'kind' in value

test('under reduced motion every primitive lands on its value at once', () => {
  const cases: [string, unknown, unknown][] = [
    ['an eased value', motion.ease(1, true, 200), 1],
    ['a release spring', motion.release(1, true), 1],
    ['a pop returns to rest', motion.pop(1.15, true), 1],
    ['a pulse holds the middle', motion.pulse(0.5, true), 0.75],
  ]
  for (const [name, value, expected] of cases) assert.equal(value, expected, name)
})

test('with motion allowed the primitives animate', () => {
  assert.ok(animated(motion.ease(1, false, 200)))
  assert.ok(animated(motion.release(1, false)))
  assert.ok(animated(motion.pop(1.15, false)))
  assert.ok(animated(motion.pulse(0.5, false)))
})

function readStyles(node: { props: { style?: unknown } }): Record<string, unknown> {
  return Object.assign({}, ...[node.props.style].flat(3).filter(Boolean))
}

test('the app follows the reduce-motion setting while it runs', async () => {
  let seen: boolean | null = null
  function Probe() {
    seen = motion.useReducedMotion()
    return null
  }
  const root = createRoot()
  await act(async () => root.render(React.createElement(Probe)))
  assert.equal(seen, false)
  await act(async () => system.listener?.(true))
  assert.equal(seen, true)
  await act(async () => root.unmount())
})

test('an empty state appears in place and a picture shows at once under reduced motion', async () => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(Appear, { rise: true, children: 'Nothing here' })))
  const view = root.container.queryAll((node) => node.type === 'AnimatedView', { includeSelf: true })[0]
  assert.equal(readStyles(view).opacity, 1)
  assert.deepEqual(readStyles(view).transform, [{ translateY: 0 }])

  await act(async () => root.render(React.createElement(FadeImage, { source: { uri: 'https://server.test/poster.jpg' } })))
  const image = root.container.queryAll((node) => node.type === 'AnimatedImage', { includeSelf: true })[0]
  assert.equal(readStyles(image).opacity, 1)
  await act(async () => root.unmount())
})

test('a pressed card stays at full size under reduced motion', async () => {
  let press: ReturnType<typeof usePressScale> | null = null
  function Card() {
    press = usePressScale()
    return null
  }
  const root = createRoot()
  await act(async () => root.render(React.createElement(Card)))
  await act(async () => press!.onPressIn())
  await act(async () => root.render(React.createElement(Card)))
  assert.deepEqual(press!.style, { transform: [{ scale: 1 }] })
  await act(async () => root.unmount())
})
