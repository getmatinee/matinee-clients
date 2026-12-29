// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for failed progress reports

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { apiResponseError } from './apiError.ts'

const calls: unknown[][] = []
let answer: () => unknown = () => ({})
const active = { baseUrl: 'https://server.test', userId: 'viewer-id', username: 'viewer', deviceToken: 'mtk_viewer' }
Object.assign(globalThis, { progressReportTest: { calls, active, answer: () => answer() } })

const stubs: Record<string, string> = {
  './api': 'const s=globalThis.progressReportTest;export const currentConnection=()=>s.active;export const request=async()=>s.answer()',
  './connectivity': 'export const markServerUnreachable=()=>{globalThis.progressReportTest.calls.push(["unreachable"])}',
  './progressQueue': 'export const queueProgress=async(entry)=>{globalThis.progressReportTest.calls.push(["queued",entry])}',
}

registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined && context.parentURL?.includes('/progressReport.ts')) {
      return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})

const { reportProgress } = await import('./progressReport.ts')

const refuse = (status: number, body: unknown) => () => { throw apiResponseError(status, body, (key) => key) }

test('only an unanswered progress report marks the server unreachable, and a refusal is not queued', async () => {
  answer = refuse(404, { error: 'Not found' })
  assert.equal(await reportProgress('file', 10, false, { stopped: true }), null)
  answer = refuse(403, { error: 'Forbidden' })
  await reportProgress('file', 10, false)
  assert.deepEqual(calls, [])
  answer = refuse(401, { error: 'Unauthorized', code: 'x' })
  await reportProgress('file', 20, false, { stopped: true })
  assert.deepEqual(calls.map((call) => call[0]), ['queued'])
  answer = () => { throw new TypeError('Network request failed') }
  await reportProgress('file', 30, false, { stopped: true, paused: true })
  assert.deepEqual(calls.map((call) => call[0]), ['queued', 'queued', 'unreachable'])
  assert.deepEqual(calls[1][1], { media_file_id: 'file', current_time_seconds: 30, watched: false, paused: true })
  answer = () => ({ status: 'ok' })
  assert.deepEqual(await reportProgress('file', 40, false), { status: 'ok' })
  assert.equal(calls.length, 3, 'an answered report leaves the queue alone')
})
