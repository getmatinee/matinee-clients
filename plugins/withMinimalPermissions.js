// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Removes Android permissions the app does not use. Only the phone keeps the camera, to scan the QR code of a TV

const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins')

const CAMERA = 'android.permission.CAMERA'

const TEMPLATE_PERMISSIONS = [
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.VIBRATE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
]

// Library manifests merge after the app's, so only a remove marker keeps their permission out of the build
const LIBRARY_PERMISSIONS = [
  'android.permission.VIBRATE',
  CAMERA,
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
]

// camera keeps the one permission the phone asks for. Existing entries are replaced, whatever the plugin order
function dropTemplatePermissions(manifest, camera = false) {
  AndroidConfig.Permissions.removePermissions(manifest, [...TEMPLATE_PERMISSIONS, ...LIBRARY_PERMISSIONS])
  AndroidConfig.Manifest.ensureToolsAvailable(manifest)
  const entries = manifest.manifest['uses-permission'] ?? []
  for (const name of LIBRARY_PERMISSIONS) {
    entries.push({ $: camera && name === CAMERA ? { 'android:name': name } : { 'android:name': name, 'tools:node': 'remove' } })
  }
  manifest.manifest['uses-permission'] = entries
  return manifest
}

module.exports = function withMinimalPermissions(config, { camera = false } = {}) {
  return withAndroidManifest(config, (c) => {
    dropTemplatePermissions(c.modResults, camera)
    return c
  })
}
module.exports.dropTemplatePermissions = dropTemplatePermissions
