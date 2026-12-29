// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps the license list in step with package.json, so a new dependency cannot ship unlisted

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { licenses } from './components/account/licenses.ts'

const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { dependencies: Record<string, string> }

test('every runtime dependency has a license entry', () => {
  const listed = new Set(licenses.flatMap((entry) => entry.packages))
  const missing = Object.keys(manifest.dependencies).filter((name) => !listed.has(name))
  assert.deepEqual(missing, [])
})

test('no entry names a package the app no longer depends on', () => {
  const stale = licenses.flatMap((entry) => entry.packages).filter((name) => !(name in manifest.dependencies))
  assert.deepEqual(stale, [])
})

test('the app itself comes first under its own license', () => {
  assert.deepEqual([licenses[0].name, licenses[0].license], ['Matinee', 'AGPL-3.0-or-later'])
})
