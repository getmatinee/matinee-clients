// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the TV and phone targets of app.config.js

import assert from 'node:assert/strict'
import test from 'node:test'
import { appConfig } from './app-config.mjs'

const LAST_LEGACY_VERSION_CODE = 2020101

test('the phone build replaces the Capacitor app in place', () => {
  const { expo } = appConfig('phone')
  assert.equal(expo.android.package, 'ch.matinee.mobile')
  assert.equal(expo.ios.bundleIdentifier, 'ch.matinee.mobile')
  assert.ok(expo.android.versionCode > LAST_LEGACY_VERSION_CODE, `versionCode ${expo.android.versionCode}`)
  assert.equal(expo.scheme, 'matinee')
})

test('MATINEE_PHONE_ID builds a copy that installs beside the current app', () => {
  process.env.MATINEE_PHONE_ID = 'ch.matinee.mobile.next'
  try {
    const { expo } = appConfig('phone')
    assert.equal(expo.android.package, 'ch.matinee.mobile.next')
    assert.equal(expo.ios.bundleIdentifier, 'ch.matinee.mobile.next')
  } finally {
    delete process.env.MATINEE_PHONE_ID
  }
})

test('the TV build keeps its own id and is the only landscape target', () => {
  const tv = appConfig('tv').expo
  const phone = appConfig('phone').expo
  assert.equal(tv.android.package, 'ch.matinee.tv')
  assert.equal(tv.orientation, 'landscape')
  assert.notEqual(phone.orientation, 'landscape')
  const tvPlugin = (config) => config.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === '@react-native-tvos/config-tv')[1]
  assert.equal(tvPlugin(tv).isTV, true)
  assert.equal(tvPlugin(phone).isTV, false)
})

test('both targets build above the code and build number their stores already hold', () => {
  for (const target of ['tv', 'phone']) {
    const { expo } = appConfig(target)
    assert.ok(expo.android.versionCode > LAST_LEGACY_VERSION_CODE, `${target} versionCode ${expo.android.versionCode}`)
    assert.equal(expo.ios.buildNumber, '2', target)
  }
})

test('MATINEE_BUILD sets the Android build part and the iOS build number of both targets alike', () => {
  process.env.MATINEE_BUILD = '57'
  try {
    for (const target of ['tv', 'phone']) {
      const { expo } = appConfig(target)
      assert.equal(expo.android.versionCode % 100, 57, target)
      assert.equal(expo.ios.buildNumber, '57', target)
    }
  } finally {
    delete process.env.MATINEE_BUILD
  }
})

test('the phone declares only the audio background mode, since downloads run in a background URLSession', () => {
  assert.deepEqual(appConfig('phone').expo.ios.infoPlist.UIBackgroundModes, ['audio'])
})

test('a second region of a language gets its own strings folder, and the first one answers the whole language', async () => {
  const { createRequire } = await import('node:module')
  const { stringsFolders } = createRequire(import.meta.url)('../plugins/stringsFolders.js')
  const text = (value) => ({ NSLocalNetworkUsageDescription: value })
  const { source, locales } = stringsFolders({ en_US: text('en'), de_DE: text('de'), de_CH: text('bern'), en_GB: text('gb'), fr_FR: text('fr') })
  assert.deepEqual(source, text('en'))
  assert.deepEqual(locales, { de: { ios: text('de') }, 'de-CH': { ios: text('bern') }, 'en-GB': { ios: text('gb') }, fr: { ios: text('fr') } })
})

test('both apps may browse for _matinee._tcp and give the reason for the local network question in every language, from the synced catalogs', async () => {
  const { readFileSync } = await import('node:fs')
  const synced = JSON.parse(readFileSync(new URL('../src/i18n.system.json', import.meta.url), 'utf8'))
  for (const target of ['tv', 'phone']) {
    const { ios, locales } = appConfig(target).expo
    assert.deepEqual(ios.infoPlist.NSBonjourServices, ['_matinee._tcp'], target)
    assert.equal(ios.infoPlist.NSLocalNetworkUsageDescription, synced.en_US.NSLocalNetworkUsageDescription, target)
    assert.deepEqual(Object.keys(locales).sort(), ['de', 'de-CH', 'es', 'fr', 'it'], target)
    for (const [folder, texts] of Object.entries(locales)) {
      const catalog = Object.keys(synced).find((id) => id === folder.replace('-', '_') || id.startsWith(`${folder}_`))
      const reason = texts.ios.NSLocalNetworkUsageDescription
      assert.equal(reason, synced[catalog].NSLocalNetworkUsageDescription, `${target} ${folder}`)
      assert.ok(reason && reason !== ios.infoPlist.NSLocalNetworkUsageDescription, `${target} ${folder}`)
    }
  }
})
