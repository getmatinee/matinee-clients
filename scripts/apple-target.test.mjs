// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks the Apple TV deployment target against its pinned native dependencies

import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { appConfig, linkingConfig } from './app-config.mjs'

const require = createRequire(import.meta.url)

test('the tvOS target meets the Expo native runtime minimum', () => {
  const config = appConfig('tv')
  const [, options] = config.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === '@react-native-tvos/config-tv')
  const core = path.dirname(require.resolve('expo-modules-core/package.json'))
  const spec = readFileSync(path.join(core, 'ExpoModulesCore.podspec'), 'utf8')
  const minimum = spec.match(/:tvos\s*=>\s*'([\d.]+)'/)?.[1]
  assert.ok(minimum, 'The Expo core podspec must declare its tvOS minimum')
  assert.equal(options.isTV, true)
  assert.ok(options.tvosDeploymentTarget, 'Declare the tvOS target instead of inheriting the plugin default')
  const numbers = (version) => version.split('.').map(Number)
  const wanted = numbers(minimum)
  const actual = numbers(options.tvosDeploymentTarget)
  const difference = [0, 1, 2].map((i) => (actual[i] ?? 0) - (wanted[i] ?? 0)).find((value) => value !== 0) ?? 0
  assert.ok(difference >= 0, `tvOS ${options.tvosDeploymentTarget} is below Expo core ${minimum}`)
})

test('the tvOS build links no component library that has no tvOS support', () => {
  const packageOf = (folder) => JSON.parse(readFileSync(new URL('package.json', folder), 'utf8'))
  const { dependencies } = packageOf(new URL('../', import.meta.url))
  const withoutTvos = Object.keys(dependencies).filter((name) => {
    if (name === 'react-native') return false
    const folder = new URL(`../node_modules/${name}/`, import.meta.url)
    if (!packageOf(folder).codegenConfig) return false
    const specs = readdirSync(folder).filter((file) => file.endsWith('.podspec'))
    return specs.length > 0 && specs.every((file) => !/tvos/i.test(readFileSync(new URL(file, folder), 'utf8')))
  })
  assert.ok(withoutTvos.includes('react-native-webview'), 'The trailer page of the phone app needs the web view')
  const linked = (target) => withoutTvos.filter((name) => linkingConfig(target).dependencies?.[name]?.platforms.ios !== null)
  assert.deepEqual(linked('tv'), [], 'Exclude these in react-native.config.js')
  assert.deepEqual(linked('phone'), withoutTvos)
})

test('React Native still asks a view class whether to reuse it, and the Apple TV app refuses for scroll views', () => {
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  assert.match(read('node_modules/react-native/React/Fabric/Mounting/RCTComponentViewFactory.mm'), /respondsToSelector:@selector\(shouldBeRecycled\)/)
  assert.match(read('modules/tv-scroll-view/ios/FreshScrollView.mm'), /@implementation RCTScrollViewComponentView \(\w+\)\s+\+ \(BOOL\)shouldBeRecycled\s+\{\s+return NO;/)
  assert.match(read('modules/tv-scroll-view/ios/MatineeTVScrollView.podspec'), /platforms\s+= \{ :tvos => '[\d.]+' \}/)
})

test('every Apple TV icon and top shelf image has the size its asset slot requires', () => {
  const config = appConfig('tv')
  const [, options] = config.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === '@react-native-tvos/config-tv')
  const sizes = {
    icon: [1280, 768], iconSmall: [400, 240], iconSmall2x: [800, 480],
    topShelf: [1920, 720], topShelf2x: [3840, 1440], topShelfWide: [2320, 720], topShelfWide2x: [4640, 1440],
  }
  assert.deepEqual(Object.keys(options.appleTVImages ?? {}).sort(), Object.keys(sizes).sort())
  for (const [slot, [width, height]] of Object.entries(sizes)) {
    const png = readFileSync(new URL(`../${options.appleTVImages[slot]}`, import.meta.url))
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], slot)
  }
})

test('the phone target meets the Expo native runtime minimum on iOS', () => {
  const config = appConfig('phone')
  const [, options] = config.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties')
  const core = path.dirname(require.resolve('expo-modules-core/package.json'))
  const spec = readFileSync(path.join(core, 'ExpoModulesCore.podspec'), 'utf8')
  const minimum = spec.match(/:ios\s*=>\s*'([\d.]+)'/)?.[1]
  assert.ok(minimum, 'The Expo core podspec must declare its iOS minimum')
  const numbers = (version) => version.split('.').map(Number)
  const [wanted, actual] = [numbers(minimum), numbers(options.ios.deploymentTarget)]
  const difference = [0, 1, 2].map((i) => (actual[i] ?? 0) - (wanted[i] ?? 0)).find((value) => value !== 0) ?? 0
  assert.ok(difference >= 0, `iOS ${options.ios.deploymentTarget} is below Expo core ${minimum}`)
  assert.equal(config.expo.ios.bundleIdentifier, 'ch.matinee.mobile')
})
