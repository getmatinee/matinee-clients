// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the notification permission and finished downloads

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

const stubs: Record<string, string> = {
  'react-native': 'export const Alert={alert(){}};export const Platform={OS:"android",Version:36}',
  '../durableStorage': 'export default {get:()=>Promise.resolve(null),set:()=>Promise.resolve()}',
  '../i18n': 'export const t=(k)=>k',
  '../offline': 'export const requestNotificationPermissionOnce=()=>Promise.resolve();export const useCatalogItems=()=>[]',
  './haptics': 'export const successHaptic=()=>{}',
}

registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(specifier, context)
  },
})

const { downloadMoments, needsNotificationPrompt, promptOnce } = await import('./downloadMoments.ts')

type Status = 'queued' | 'downloading' | 'ready' | 'error'
const before = (entries: [string, Status][]) => new Map(entries)

test('the catalog as the app finds it at launch is no moment', () => {
  assert.deepEqual(downloadMoments(null, [{ mediaId: 'a', status: 'downloading' }, { mediaId: 'b', status: 'ready' }]), { started: false, finished: [] })
})

test('a download that starts and one that finishes are told apart', () => {
  const cases: [string, Map<string, Status>, { mediaId: string; status: Status }[], { started: boolean; finished: string[] }][] = [
    ['a new title queued', before([]), [{ mediaId: 'a', status: 'queued' }], { started: true, finished: [] }],
    ['a failed one retried', before([['a', 'error']]), [{ mediaId: 'a', status: 'queued' }], { started: true, finished: [] }],
    ['progress on a running one', before([['a', 'downloading']]), [{ mediaId: 'a', status: 'downloading' }], { started: false, finished: [] }],
    ['a running one that completes', before([['a', 'downloading']]), [{ mediaId: 'a', status: 'ready' }], { started: false, finished: ['a'] }],
    ['a stored one that stays stored', before([['a', 'ready']]), [{ mediaId: 'a', status: 'ready' }], { started: false, finished: [] }],
  ]
  for (const [name, previous, items, expected] of cases) assert.deepEqual(downloadMoments(previous, items), expected, name)
})

test('the reason comes before the system question, and both only once', async () => {
  const steps: string[] = []
  let seen = false
  const flow = {
    seen: async () => seen,
    markSeen: async () => {
      seen = true
      steps.push('mark')
    },
    explain: async () => {
      steps.push('explain')
    },
    request: async () => {
      steps.push('request')
    },
  }
  await promptOnce(flow)
  await promptOnce(flow)
  assert.deepEqual(steps, ['mark', 'explain', 'request'])
})

test('only iOS and Android 13 and newer ask for notifications', () => {
  assert.equal(needsNotificationPrompt('ios', '17.0'), true)
  assert.equal(needsNotificationPrompt('android', 33), true)
  assert.equal(needsNotificationPrompt('android', 32), false)
})

test('signing in asks for nothing, the first download does', () => {
  const app = readFileSync(new URL('./PhoneApp.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(app, /requestNotificationPermissionOnce/)
  assert.match(app, /useDownloadMoments\(\)/)
})
