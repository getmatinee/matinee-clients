// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks that no Android backup or device transfer carries the TV's device token to another device

import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { appConfig } from './app-config.mjs'

const require = createRequire(import.meta.url)
const { excludeFromTransfer, RULES } = require('../plugins/withNoBackup.js')

test('the app opts out of backup and registers the transfer rules', () => {
  for (const target of ['tv', 'phone']) {
    const { expo } = appConfig(target)
    assert.equal(expo.android.allowBackup, false, target)
    assert.ok(expo.plugins.includes('./plugins/withNoBackup'), target)
  }
  const manifest = { manifest: { application: [{ $: { 'android:allowBackup': 'false' } }] } }
  assert.equal(excludeFromTransfer(manifest).manifest.application[0].$['android:dataExtractionRules'], '@xml/data_extraction_rules')
})

test('cloud backup and device transfer both exclude every app data domain', () => {
  for (const name of ['cloud-backup', 'device-transfer']) {
    const body = RULES.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? ''
    for (const domain of ['root', 'file', 'database', 'sharedpref', 'external']) {
      assert.match(body, new RegExp(`<exclude domain="${domain}" path="\\." />`), `${name} keeps ${domain}`)
    }
  }
})
