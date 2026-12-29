// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks which key signs a release, since a phone build signed with any other key than the installed app's cannot update it

import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { appConfig } from './app-config.mjs'

const require = createRequire(import.meta.url)
const { signingSnippet } = require('../plugins/withReleaseSigning.js')

test('both targets sign their release through the plugin', () => {
  for (const target of ['tv', 'phone']) assert.ok(appConfig(target).expo.plugins.includes('./plugins/withReleaseSigning'), target)
})

test('the upload key wins on both targets', () => {
  for (const target of ['tv', 'phone']) {
    const snippet = signingSnippet(target)
    assert.match(snippet, /def matineeStoreFile = System\.getenv\("MATINEE_UPLOAD_KEYSTORE"\)/)
    assert.match(snippet, /signingConfig = android\.signingConfigs\.matineeRelease/)
  }
  assert.match(signingSnippet('phone'), /if \(!matineeStoreFile && matineeSideloadStore\.isFile\(\)/)
})

test('without the upload key only the phone falls back to the Capacitor sideload key', () => {
  const phone = signingSnippet('phone')
  assert.match(phone, /System\.getenv\("MATINEE_SIDELOAD_KEYSTORE"\) \?: "\.\.\/matinee-mobile\/android\/sideload\.keystore"/)
  assert.match(phone, /new File\(matineeSideloadStore\.parentFile, "sideload\.properties"\)/)
  assert.match(phone, /keyAlias = matineeSideloadProps\["keyAlias"\] \?: "matinee-sideload"/)
  assert.match(phone, /keyPassword = matineeSideloadProps\["keyPassword"\] \?: matineeSideloadProps\["storePassword"\]/)
  assert.match(phone, /signingConfig = android\.signingConfigs\.matineeSideload/)
  assert.doesNotMatch(signingSnippet('tv'), /sideload/i)
})

test('no password is written into the build file or its log', () => {
  for (const target of ['tv', 'phone']) {
    const snippet = signingSnippet(target)
    assert.doesNotMatch(snippet, /(storePassword|keyPassword)\s*=\s*["']/)
    for (const line of snippet.split('\n').filter((entry) => /logger|println/.test(entry))) {
      assert.doesNotMatch(line, /Password|Props\[/, line)
    }
  }
})
