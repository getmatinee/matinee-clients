// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks the main activity entries of the phone app and that the TV app never gets them or the phone modules' manifests

import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { appConfig } from './app-config.mjs'

const require = createRequire(import.meta.url)
const { addPlayFromSearch, allowPictureInPicture, markPhoneBuild } = require('../plugins/withPhoneServices.js')

const PLAY_FROM_SEARCH = 'android.media.action.MEDIA_PLAY_FROM_SEARCH'

function template(attributes = {}) {
  return {
    manifest: {
      application: [{
        $: { 'android:name': '.MainApplication' },
        activity: [{
          $: { 'android:name': '.MainActivity', ...attributes },
          'intent-filter': [{
            action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
            category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
          }],
        }],
      }],
    },
  }
}

const activityOf = (manifest) => manifest.manifest.application[0].activity[0]
const searchFilters = (manifest) => activityOf(manifest)['intent-filter']
  .filter((filter) => (filter.action ?? []).some((action) => action.$['android:name'] === PLAY_FROM_SEARCH))

test('only the phone target applies the phone services', () => {
  assert.ok(appConfig('phone').expo.plugins.includes('./plugins/withPhoneServices'))
  assert.ok(!appConfig('tv').expo.plugins.some((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === './plugins/withPhoneServices'))
})

test('voice search reaches the main activity once, next to the launcher filter', () => {
  const manifest = addPlayFromSearch(addPlayFromSearch(template()))
  const filters = searchFilters(manifest)
  assert.equal(filters.length, 1)
  assert.deepEqual(filters[0].category, [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }])
  assert.equal(activityOf(manifest)['intent-filter'].length, 2)
})

test('picture in picture is allowed without overriding what react-native-video set', () => {
  assert.equal(activityOf(allowPictureInPicture(template()))['$']['android:supportsPictureInPicture'], 'true')
  const kept = allowPictureInPicture(template({ 'android:supportsPictureInPicture': 'false' }))
  assert.equal(activityOf(kept)['$']['android:supportsPictureInPicture'], 'false')
})

test('the phone flag is set once, and only it lets the phone modules bring their manifests', () => {
  const properties = markPhoneBuild(markPhoneBuild([{ type: 'property', key: 'RNVideo_useExoplayerHls', value: 'true' }]))
  assert.deepEqual(properties, [
    { type: 'property', key: 'RNVideo_useExoplayerHls', value: 'true' },
    { type: 'property', key: 'matineePhoneServices', value: 'true' },
  ])
  for (const module of ['downloads', 'media-player']) {
    const gradle = readFileSync(new URL(`../modules/${module}/android/build.gradle`, import.meta.url), 'utf8')
    assert.match(gradle, /if \(findProperty\('matineePhoneServices'\) != 'true'\) \{\n\s+sourceSets\.main\.manifest\.srcFile 'src\/tv\/AndroidManifest\.xml'/, module)
    const tvManifest = readFileSync(new URL(`../modules/${module}/android/src/tv/AndroidManifest.xml`, import.meta.url), 'utf8')
    assert.doesNotMatch(tvManifest, /<(uses-permission|service|receiver|provider|meta-data|queries)\b/, module)
  }
})
