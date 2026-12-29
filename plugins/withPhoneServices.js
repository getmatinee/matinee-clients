// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Main activity entries of the phone app that no module manifest can add, and the Gradle flag that lets the phone modules contribute their own manifests

const { AndroidConfig, withAndroidManifest, withGradleProperties } = require('expo/config-plugins')

const PLAY_FROM_SEARCH = 'android.media.action.MEDIA_PLAY_FROM_SEARCH'
const PHONE_FLAG = 'matineePhoneServices'

function mainActivity(manifest) {
  const activity = AndroidConfig.Manifest.getMainActivity(manifest)
  if (!activity) throw new Error('The Android manifest has no MainActivity')
  return activity
}

// Assistant voice requests such as "play Abbey Road on Matinee" arrive as this intent
function addPlayFromSearch(manifest) {
  const activity = mainActivity(manifest)
  const filters = activity['intent-filter'] ?? []
  const present = filters.some((filter) => (filter.action ?? []).some((action) => action.$['android:name'] === PLAY_FROM_SEARCH))
  if (!present) {
    filters.push({
      action: [{ $: { 'android:name': PLAY_FROM_SEARCH } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
    })
  }
  activity['intent-filter'] = filters
  return manifest
}

// react-native-video sets the same attribute when its picture-in-picture option is on, so an existing value stays
function allowPictureInPicture(manifest) {
  const activity = mainActivity(manifest)
  activity.$['android:supportsPictureInPicture'] ??= 'true'
  return manifest
}

// The TV app links the same local modules, and their build.gradle drops the services, permissions and car entry without this flag
function markPhoneBuild(properties) {
  const kept = properties.filter((item) => !(item.type === 'property' && item.key === PHONE_FLAG))
  return [...kept, { type: 'property', key: PHONE_FLAG, value: 'true' }]
}

module.exports = function withPhoneServices(config) {
  const withActivity = withAndroidManifest(config, (c) => {
    allowPictureInPicture(addPlayFromSearch(c.modResults))
    return c
  })
  return withGradleProperties(withActivity, (c) => {
    c.modResults = markPhoneBuild(c.modResults)
    return c
  })
}
module.exports.addPlayFromSearch = addPlayFromSearch
module.exports.allowPictureInPicture = allowPictureInPicture
module.exports.markPhoneBuild = markPhoneBuild
