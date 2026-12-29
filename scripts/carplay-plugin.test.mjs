// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the CarPlay setup of the iOS project

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { appConfig } from './app-config.mjs'

const require = createRequire(import.meta.url)
const withCarPlay = require('../plugins/withCarPlay.js')
const { addCarPlayScene, CARPLAY_DELEGATE } = withCarPlay

const WINDOW_ROLE = 'UIWindowSceneSessionRoleApplication'
const CARPLAY_ROLE = 'CPTemplateApplicationSceneSessionRoleApplication'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

const templatePlist = () => ({
  CFBundleName: 'Matinee',
  UIApplicationSceneManifest: {
    UIApplicationSupportsMultipleScenes: false,
    UISceneConfigurations: {
      [WINDOW_ROLE]: [{ UISceneConfigurationName: 'Default Configuration', UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate' }],
    },
  },
})

test('the CarPlay scene joins the window scene that starts React Native', () => {
  const plist = addCarPlayScene(templatePlist())
  const scenes = plist.UIApplicationSceneManifest.UISceneConfigurations
  assert.deepEqual(scenes[WINDOW_ROLE], templatePlist().UIApplicationSceneManifest.UISceneConfigurations[WINDOW_ROLE])
  assert.equal(scenes[CARPLAY_ROLE].length, 1)
  assert.equal(scenes[CARPLAY_ROLE][0].UISceneDelegateClassName, CARPLAY_DELEGATE)
  assert.equal(plist.UIApplicationSceneManifest.UIApplicationSupportsMultipleScenes, false)
  assert.equal(plist.CFBundleName, 'Matinee')
  assert.deepEqual(addCarPlayScene(plist), plist)
})

test('a plist without scenes gets the phone window scene as well', () => {
  const scenes = addCarPlayScene({}).UIApplicationSceneManifest.UISceneConfigurations
  assert.equal(scenes[WINDOW_ROLE][0].UISceneDelegateClassName, '$(PRODUCT_MODULE_NAME).SceneDelegate')
  assert.equal(scenes[CARPLAY_ROLE][0].UISceneDelegateClassName, CARPLAY_DELEGATE)
})

test('the manifest names the Objective-C name the CarPlay delegate is compiled under', () => {
  const source = read('../modules/media-player/ios/CarPlay/CarPlaySceneDelegate.swift')
  assert.match(source, new RegExp(`@objc\\(${CARPLAY_DELEGATE}\\)\\s*\\n\\s*class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate`))
})

test('the plugin leaves the entitlements alone and stays out of the TV build', () => {
  const phone = appConfig('phone').expo
  const tv = appConfig('tv').expo
  assert.ok(phone.plugins.includes('./plugins/withCarPlay'))
  assert.ok(!tv.plugins.includes('./plugins/withCarPlay'))
  assert.equal(phone.ios.entitlements?.['com.apple.developer.carplay-audio'], undefined)

  const modded = withCarPlay({ name: 'Matinee', slug: 'matinee-mobile', ios: {} })
  assert.ok(modded.mods.ios.infoPlist)
  assert.equal(modded.mods.ios.entitlements, undefined)

  process.env.EXPO_TV = '1'
  try {
    const config = { name: 'Matinee', slug: 'matinee-tv', ios: {} }
    assert.equal(withCarPlay(config), config)
    assert.equal(config.mods, undefined)
  } finally {
    delete process.env.EXPO_TV
  }
})

test('every app delegate subscriber Expo is told about exists under that class name', () => {
  const subscribers = [
    ['downloads', 'DownloadsAppDelegate', 'DownloadsAppDelegate.swift'],
    ['phone-system', 'PhoneSystemAppDelegate', 'OrientationLock.swift'],
  ]
  for (const [module, name, file] of subscribers) {
    const config = JSON.parse(read(`../modules/${module}/expo-module.config.json`))
    assert.deepEqual(config.apple.appDelegateSubscribers, [name], module)
    assert.match(read(`../modules/${module}/ios/${file}`), new RegExp(`public class ${name}: ExpoAppDelegateSubscriber`), module)
  }
})

// expo-file-system would otherwise keep the completion handler of the download session
test('the Apple builds leave out expo-file-system', () => {
  const autolinking = JSON.parse(read('../package.json')).expo?.autolinking ?? {}
  const excluded = autolinking.apple?.exclude ?? autolinking.ios?.exclude ?? []
  assert.ok(excluded.includes('expo-file-system'), 'add "apple": { "exclude": ["expo-file-system"] } to expo.autolinking in package.json')
})
