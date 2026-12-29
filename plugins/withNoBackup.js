// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps sign-in and downloads on this device. allowBackup does not stop device-to-device transfers on Android 12

const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins')
const fs = require('node:fs/promises')
const path = require('node:path')

const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external']

const section = (name) => [`    <${name}>`, ...DOMAINS.map((domain) => `        <exclude domain="${domain}" path="." />`), `    </${name}>`]

const RULES = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<data-extraction-rules>',
  ...section('cloud-backup'),
  ...section('device-transfer'),
  '</data-extraction-rules>',
  '',
].join('\n')

function excludeFromTransfer(manifest) {
  const application = manifest.manifest.application?.[0]
  if (!application) throw new Error('The Android manifest has no application element')
  application.$['android:dataExtractionRules'] = '@xml/data_extraction_rules'
  return manifest
}

module.exports = function withNoBackup(config) {
  const withRules = withAndroidManifest(config, (c) => {
    excludeFromTransfer(c.modResults)
    return c
  })
  return withDangerousMod(withRules, ['android', async (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml')
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, 'data_extraction_rules.xml'), RULES)
    return c
  }])
}
module.exports.excludeFromTransfer = excludeFromTransfer
module.exports.RULES = RULES
