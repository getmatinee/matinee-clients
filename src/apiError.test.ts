// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Coded playback failures use every shipped TV translation and retain their terminal classification

import assert from 'node:assert/strict'
import test from 'node:test'
import { apiResponseError } from './apiError.ts'
import { catalogs } from './i18n.catalogs.ts'
import { permanentRejection } from './progressQueueCore.ts'

for (const [locale, catalog] of Object.entries(catalogs)) {
  test(`admin stop has a translated message in ${locale}`, () => {
    const error = apiResponseError(403, { error: 'Playback was stopped by an administrator', code: 'player.stoppedByAdmin' }, (key) => catalog[key] ?? key)
    assert.equal(error.message, catalog['player.stoppedByAdmin'])
    assert.notEqual(error.message, 'player.stoppedByAdmin')
    assert.notEqual(error.message, 'playback_stopped')
    assert.equal(error.code, 'player.stoppedByAdmin')
    assert.equal(error.status, 403)
  })
}

// Fills placeholders the way i18n.t does
function interpolating(catalog: Record<string, string>) {
  return (key: string, vars?: Record<string, string | number>) => {
    let text = catalog[key] ?? key
    for (const [name, value] of Object.entries(vars ?? {})) text = text.replace(`{${name}}`, String(value))
    return text
  }
}

const streamLimitBody = { error: 'Maximum number of simultaneous streams reached', code: 'player.streamLimitReached', limit: 2 }

test('expired stream replacements retain their reason without inventing a timeout', () => {
  const error = apiResponseError(409, { status: 'expired', reason: 'ended', error: 'Playback session ended' }, (key) => key)
  assert.equal(error.expired, true)
  assert.equal(error.reason, 'ended')
  assert.equal(apiResponseError(409, { error: 'Other conflict' }, (key) => key).expired, undefined)
})

for (const [locale, catalog] of Object.entries(catalogs)) {
  test(`the stream limit 429 has a translated message with the limit in ${locale}`, () => {
    const error = apiResponseError(429, streamLimitBody, interpolating(catalog))
    assert.equal(error.code, 'player.streamLimitReached')
    assert.equal(error.status, 429)
    assert.ok(catalog['player.streamLimitReached'].includes('{limit}'))
    assert.equal(error.message, catalog['player.streamLimitReached'].replace('{limit}', '2'))
  })
}

test('a coded error fills its placeholders from the primitive fields of the body', () => {
  const translate = interpolating({ 'x.quota': '{used} of {limit} used, strict {strict}, {detail}' })
  const error = apiResponseError(409, { code: 'x.quota', used: 'three', limit: 5, strict: true, detail: { nested: 1 } }, translate)
  assert.equal(error.message, 'three of 5 used, strict true, {detail}')
})

test('only the code picks the key, not the English text of an uncoded refusal', () => {
  const translate = interpolating(catalogs.en_US)
  const uncoded = apiResponseError(429, { error: 'stream_limit_reached', limit: 2 }, translate)
  assert.equal(uncoded.code, undefined)
  assert.equal(uncoded.message, 'stream_limit_reached')
  assert.equal(apiResponseError(429, { error: 'Too many requests' }, translate).code, undefined)
})

test('queued progress is dropped for a Matinee refusal but kept for a proxy page answering in its place', () => {
  const translate = (key: string) => key
  assert.equal(permanentRejection(apiResponseError(404, { error: 'Media file not found' }, translate)), true)
  assert.equal(permanentRejection(apiResponseError(409, { error: 'Conflict', code: 'x.conflict' }, translate)), true)
  for (const body of [null, '<html>404 Not Found</html>', { message: 'not found' }]) {
    assert.equal(permanentRejection(apiResponseError(404, body, translate)), false)
  }
  assert.equal(permanentRejection(apiResponseError(429, { error: 'Too many requests' }, translate)), false)
})

test('unknown codes keep the server text and malformed bodies get an HTTP fallback', () => {
  const translate = (key: string) => key === 'tv.errHttp' ? 'HTTP error' : key
  assert.equal(apiResponseError(500, { code: 'unknown', error: 'Server message' }, translate).message, 'Server message')
  for (const body of [null, 'html error', { error: { invalid: true } }]) {
    assert.equal(apiResponseError(503, body, translate).message, 'HTTP error')
  }
})
