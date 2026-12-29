// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the permissions and libraries of the Android app

import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { appConfig } from './app-config.mjs'

const require = createRequire(import.meta.url)
const { dropTemplatePermissions } = require('../plugins/withMinimalPermissions.js')
const { excludePhoneModules } = require('../plugins/withTvAutolinking.js')
const root = new URL('../', import.meta.url)
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))

const permission = (name, extra = {}) => ({ $: { 'android:name': `android.permission.${name}`, ...extra } })
const storage = { 'android:maxSdkVersion': '32', 'tools:replace': 'android:maxSdkVersion' }

const plugin = (target, name) => appConfig(target).expo.plugins.find((entry) => [entry].flat()[0] === name)
const names = (manifest, removed) => manifest.manifest['uses-permission']
  .filter((entry) => (entry.$['tools:node'] === 'remove') === removed)
  .map((entry) => entry.$['android:name'].replace('android.permission.', ''))

test('the optional template permissions leave the manifest while network access stays', () => {
  assert.deepEqual(plugin('tv', './plugins/withMinimalPermissions'), ['./plugins/withMinimalPermissions', { camera: false }])
  assert.deepEqual(plugin('phone', './plugins/withMinimalPermissions'), ['./plugins/withMinimalPermissions', { camera: true }])
  const template = {
    manifest: {
      $: {},
      'uses-permission': [
        permission('INTERNET'),
        permission('SYSTEM_ALERT_WINDOW'),
        permission('VIBRATE'),
        permission('READ_EXTERNAL_STORAGE', storage),
        permission('WRITE_EXTERNAL_STORAGE', storage),
      ],
    },
  }
  assert.deepEqual(names(dropTemplatePermissions(template), false), ['INTERNET'])
})

test('the TV blocks every permission a library manifest adds, and the phone keeps the camera alone, whatever a config plugin or an earlier run wrote', () => {
  const written = () => ({ manifest: { $: {}, 'uses-permission': [permission('INTERNET'), permission('CAMERA'), permission('CAMERA', { 'tools:node': 'remove' })] } })
  const tv = dropTemplatePermissions(written())
  assert.deepEqual([names(tv, false), names(tv, true)], [['INTERNET'], ['VIBRATE', 'CAMERA', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']])
  const phone = dropTemplatePermissions(written(), true)
  assert.deepEqual([names(phone, false), names(phone, true)], [['INTERNET', 'CAMERA'], ['VIBRATE', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']])
  assert.deepEqual(names(dropTemplatePermissions(phone, true), false), ['INTERNET', 'CAMERA'], 'a second run changes nothing')
  assert.equal(tv.manifest.$['xmlns:tools'], 'http://schemas.android.com/tools')
  const haptics = readFileSync(new URL('node_modules/expo-haptics/android/src/main/AndroidManifest.xml', root), 'utf8')
  assert.match(haptics, /android\.permission\.VIBRATE/, 'the library still declares it, so the marker is still needed')
  const picker = readFileSync(new URL('node_modules/expo-image-picker/android/src/main/AndroidManifest.xml', root), 'utf8')
  for (const name of ['CAMERA', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']) assert.match(picker, new RegExp(`android\\.permission\\.${name}`), `the picker still declares ${name}`)
})

test('the photo picker and the camera package add no microphone, and only the phone carries the purpose texts the App Store asks for', () => {
  const picker = (target) => plugin(target, 'expo-image-picker')?.[1]
  assert.deepEqual(picker('tv'), { photosPermission: false, cameraPermission: false, microphonePermission: false })
  assert.equal(picker('phone').microphonePermission, false, 'Expo applies the plugin with its defaults when the config does not name it, and any other value adds RECORD_AUDIO')
  assert.match(picker('phone').photosPermission, /profile picture/)
  assert.deepEqual(plugin('tv', 'expo-camera')?.[1], { cameraPermission: false, microphonePermission: false, recordAudioAndroid: false })
  const camera = plugin('phone', 'expo-camera')?.[1]
  assert.deepEqual([camera.microphonePermission, camera.recordAudioAndroid], [false, false], 'Expo applies this plugin by itself as well, and its defaults add RECORD_AUDIO and a microphone text')
  assert.match(camera.cameraPermission, /scan the QR code on your TV/)
  assert.equal(picker('phone').cameraPermission, camera.cameraPermission, 'iOS shows one camera text, whichever plugin writes it')
})

test('the Android phone reads the QR code with its own module, since the camera package would bring Google ML Kit, and the TV build leaves that module out', () => {
  const packaged = readFileSync(new URL('node_modules/expo-camera/android/build.gradle', root), 'utf8')
  assert.match(packaged, /com\.google\.mlkit/, 'the package still reads codes with ML Kit on Android, so it stays out of the Android build')
  const gradle = readFileSync(new URL('modules/qr-scanner/android/build.gradle', root), 'utf8')
  assert.match(gradle, /com\.google\.zxing:core:/)
  assert.doesNotMatch(gradle, /mlkit|play-services|com\.google\.android\.gms|firebase|datatransport/)
  const manifest = readFileSync(new URL('modules/qr-scanner/android/src/main/AndroidManifest.xml', root), 'utf8')
  assert.match(manifest, /<uses-permission android:name="android\.permission\.CAMERA" \/>/)
  for (const feature of ['android.hardware.camera', 'android.hardware.camera.autofocus']) {
    assert.ok(manifest.includes(`<uses-feature android:name="${feature}" android:required="false" />`), `${feature} must not keep a tablet without it out of the store`)
  }
  assert.deepEqual(JSON.parse(readFileSync(new URL('modules/qr-scanner/expo-module.config.json', root), 'utf8')).platforms, ['android'])
  assert.ok(appConfig('tv').expo.plugins.includes('./plugins/withTvAutolinking'))
  assert.equal(appConfig('phone').expo.plugins.includes('./plugins/withTvAutolinking'), false)
  const settings = 'plugins {\n  id("expo-autolinking-settings")\n}\nexpoAutolinking.useExpoModules()\n\nrootProject.name = \'Matinee\'\n'
  const excluded = excludePhoneModules(settings)
  assert.ok(excluded.includes('expoAutolinking.exclude = ["qr-scanner"]\nexpoAutolinking.useExpoModules()'), 'the list is set before autolinking starts')
  assert.equal(excludePhoneModules(excluded), excluded, 'a second run changes nothing')
  assert.throws(() => excludePhoneModules('rootProject.name = \'Matinee\'\n'), /does not start Expo autolinking/)
})

test('the Android build links no file system, DOM web view or camera package, so no app code may load one at start', () => {
  assert.deepEqual(pkg.expo.autolinking.android.exclude, ['@expo/dom-webview', 'expo-camera', 'expo-file-system'])
  const sources = readdirSync(new URL('src/', root), { recursive: true })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => `src/${file}`)
  for (const file of [...sources, 'App.tsx', 'index.ts']) {
    const source = readFileSync(new URL(file, root), 'utf8')
    assert.doesNotMatch(source, /^import (?!type\b).*['"]expo-camera['"]/m, `${file} loads expo-camera at start, which only the iPhone links`)
    assert.doesNotMatch(source, /['"]expo-file-system['"]/, `${file} imports expo-file-system, which Android does not link`)
    assert.doesNotMatch(source, /['"](use dom|@expo\/dom-webview|expo\/dom)['"]/, `${file} uses a DOM component, whose web view Android does not link`)
  }
})
