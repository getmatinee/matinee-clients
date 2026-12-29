// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the iOS privacy manifest

import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { appConfig } from './app-config.mjs'

const modulesDir = fileURLToPath(new URL('../modules', import.meta.url))

const requiredReasonApis = [
  { category: 'NSPrivacyAccessedAPICategoryDiskSpace', reasons: ['E174.1', '85F4.1'], pattern: /volume(Available|Total)Capacity|systemFreeSize|systemSize|\bstatv?fs\(/ },
  { category: 'NSPrivacyAccessedAPICategoryUserDefaults', reasons: ['CA92.1'], pattern: /\bUserDefaults\b/ },
  { category: 'NSPrivacyAccessedAPICategoryFileTimestamp', reasons: ['C617.1'], pattern: /creationDate|modificationDate|attributesOfItem|getattrlist|\b[fl]?stat\(/ },
  { category: 'NSPrivacyAccessedAPICategorySystemBootTime', reasons: ['35F9.1'], pattern: /systemUptime|mach_absolute_time/ },
]

function shippedSwift() {
  return readdirSync(modulesDir, { recursive: true })
    .filter((file) => file.endsWith('.swift') && file.split(path.sep).includes('ios') && !file.split(path.sep).includes('Tests'))
    .map((file) => ({ file, source: readFileSync(path.join(modulesDir, file), 'utf8') }))
}

test('every required-reason API the module Swift calls is declared with its reason on the phone target', () => {
  const sources = shippedSwift()
  assert.ok(sources.length > 0, 'no module Swift found')
  const declared = new Map((appConfig('phone').expo.ios.privacyManifests?.NSPrivacyAccessedAPITypes ?? [])
    .map((entry) => [entry.NSPrivacyAccessedAPIType, entry.NSPrivacyAccessedAPITypeReasons]))
  for (const api of requiredReasonApis) {
    const callers = sources.filter(({ source }) => api.pattern.test(source)).map(({ file }) => file)
    if (callers.length === 0) continue
    assert.deepEqual(declared.get(api.category), api.reasons, `${api.category} is used by ${callers.join(', ')}`)
  }
})

test('the free space check is one of the callers the scan finds', () => {
  const diskSpace = requiredReasonApis.find((api) => api.category === 'NSPrivacyAccessedAPICategoryDiskSpace')
  assert.ok(shippedSwift().some(({ file, source }) => file.endsWith('OfflineDocuments.swift') && diskSpace.pattern.test(source)))
})
