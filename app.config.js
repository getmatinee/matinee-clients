// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo config for both apps. EXPO_TV=1 builds the TV app, anything else the phone and tablet app

// Read as text, because the test runner turns a required JSON file into an ES module
function readJson(file) {
  return JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, file), 'utf8'))
}

const { version } = readJson('package.json')
// System texts for iOS and tvOS in each language, written by scripts/sync-i18n.mjs
const { source: systemTexts, locales } = require('./plugins/stringsFolders').stringsFolders(readJson('src/i18n.system.json'))

const isTV = process.env.EXPO_TV === '1'
const phoneId = process.env.MATINEE_PHONE_ID || 'ch.matinee.mobile'

// Play wants a strictly increasing integer, so the code is MMmmppbb
function versionCode(build) {
  const [major, minor, patch] = version.split('.').map(Number)
  return major * 1000000 + minor * 10000 + patch * 100 + build
}

// Android version code and iOS build number. 1 is taken by the older apps
const build = Number(process.env.MATINEE_BUILD ?? 2)
if (!Number.isInteger(build) || build < 2 || build > 99) throw new Error(`MATINEE_BUILD must be a whole number from 2 to 99, got ${process.env.MATINEE_BUILD}`)

const shared = {
  name: 'Matinee',
  version,
  updates: { enabled: false },
}

const noPickerAccess = { photosPermission: false, cameraPermission: false, microphonePermission: false }

const sharedPlugins = [
  'expo-font',
  // Without this entry Expo adds camera and microphone permissions on Android. iOS needs both texts because the package links the picker
  ['expo-image-picker', isTV ? noPickerAccess : { ...noPickerAccess, photosPermission: systemTexts.NSPhotoLibraryUsageDescription, cameraPermission: systemTexts.NSCameraUsageDescription }],
  // Without this entry Expo adds the microphone permission. Only the iPhone uses the package, to scan the QR code of a TV
  ['expo-camera', { cameraPermission: isTV ? false : systemTexts.NSCameraUsageDescription, microphonePermission: false, recordAudioAndroid: false }],
  './plugins/withReleaseSigning',
  './plugins/withBuildTuning',
  './plugins/withNoBackup',
  ['./plugins/withMinimalPermissions', { camera: !isTV }],
]

const tv = {
  ...shared,
  slug: 'matinee-tv',
  orientation: 'landscape',
  icon: './assets/icon.png',
  android: {
    package: 'ch.matinee.tv',
    versionCode: versionCode(build),
    backgroundColor: '#131110',
    allowBackup: false,
  },
  ios: {
    bundleIdentifier: 'ch.matinee.tv',
    buildNumber: String(build),
    appleTeamId: 'PW4RTVV7F3',
    userInterfaceStyle: 'dark',
    config: { usesNonExemptEncryption: false },
    // tvOS asks for local network access the first time the connect page browses for servers
    infoPlist: {
      ...systemTexts,
      NSBonjourServices: ['_matinee._tcp'],
    },
  },
  locales,
  plugins: [
    [
      '@react-native-tvos/config-tv',
      {
        isTV: true,
        tvosDeploymentTarget: '16.4',
        showVerboseWarnings: false,
        androidTVBanner: './assets/tv-banner.png',
        appleTVImages: {
          icon: './assets/appletv/icon.png',
          iconSmall: './assets/appletv/icon-small.png',
          iconSmall2x: './assets/appletv/icon-small@2x.png',
          topShelf: './assets/appletv/top-shelf.png',
          topShelf2x: './assets/appletv/top-shelf@2x.png',
          topShelfWide: './assets/appletv/top-shelf-wide.png',
          topShelfWide2x: './assets/appletv/top-shelf-wide@2x.png',
        },
      },
    ],
    ['expo-build-properties', { android: { usesCleartextTraffic: true } }],
    ...sharedPlugins,
    './plugins/withTvAutolinking',
  ],
}

const phone = {
  ...shared,
  slug: 'matinee-mobile',
  scheme: 'matinee',
  orientation: 'default',
  icon: './assets/phone/icon.png',
  primaryColor: '#B5502E',
  android: {
    package: phoneId,
    versionCode: versionCode(build),
    backgroundColor: '#131110',
    allowBackup: false,
    predictiveBackGestureEnabled: true,
    adaptiveIcon: {
      foregroundImage: './assets/phone/adaptive-foreground.png',
      backgroundColor: '#2A1E16',
    },
  },
  ios: {
    bundleIdentifier: phoneId,
    buildNumber: String(build),
    appleTeamId: 'PW4RTVV7F3',
    supportsTablet: true,
    userInterfaceStyle: 'automatic',
    config: { usesNonExemptEncryption: false },
    privacyManifests: {
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1', '85F4.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
      ],
    },
    infoPlist: {
      UIBackgroundModes: ['audio'],
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
      ...systemTexts,
      NSBonjourServices: ['_matinee._tcp'],
    },
  },
  locales,
  plugins: [
    ['@react-native-tvos/config-tv', { isTV: false }],
    ['expo-build-properties', { android: { usesCleartextTraffic: true, minSdkVersion: 24 }, ios: { deploymentTarget: '16.4' } }],
    [
      'react-native-video',
      {
        enableAndroidPictureInPicture: true,
        enableBackgroundAudio: true,
        enableNotificationControls: true,
        androidExtensions: { useExoplayerHls: true, useExoplayerDash: false, useExoplayerSmoothStreaming: false, useExoplayerRtsp: false },
      },
    ],
    // The bucket on espresso in both system modes, since the app picks its palette only after the launch
    ['expo-splash-screen', { backgroundColor: '#131110', image: './assets/phone/adaptive-foreground.png', imageWidth: 200 }],
    ...sharedPlugins,
    './plugins/withPhoneServices',
    './plugins/withPhoneTheme',
    './plugins/withCarPlay',
  ],
}

module.exports = { expo: isTV ? tv : phone }
