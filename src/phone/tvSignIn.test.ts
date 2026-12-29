// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for signing in a TV by QR code

import assert from 'node:assert/strict'
import test from 'node:test'
import { approvalFailureKey, signInTv, tvSetupAddress } from './tvSignIn.ts'

const nonce = '0123456789abcdef0123456789abcdef'
const tv = `http://192.168.1.50:41234/s/${nonce}`

test('only the setup page of a device on a private network counts as a TV', () => {
  const accepted = [tv, ` ${tv}\n`, `http://10.0.0.7:8080/s/${nonce}`, `http://172.20.1.9:1/s/${nonce}`, `http://169.254.3.4:65535/s/${nonce}`]
  for (const code of accepted) assert.equal(tvSetupAddress(code), code.trim(), code)
  const refused = [
    '', 'ABCD-EFGH', 'https://matinee.example.com/pair?code=ABCD-EFGH',
    `https://192.168.1.50:41234/s/${nonce}`,
    `http://8.8.8.8:41234/s/${nonce}`,
    `http://172.32.0.1:41234/s/${nonce}`,
    `http://127.0.0.1:41234/s/${nonce}`,
    `http://tv.local:41234/s/${nonce}`,
    `http://192.168.1.50.evil.example:41234/s/${nonce}`,
    `http://user@192.168.1.50:41234/s/${nonce}`,
    `http://192.168.1.50/s/${nonce}`,
    `http://192.168.1.50:0/s/${nonce}`,
    `http://192.168.1.50:65536/s/${nonce}`,
    `http://192.168.1.50:41234/s/${nonce}/api`,
    `http://192.168.1.50:41234/s/${nonce}?next=https://evil.example`,
    `http://192.168.1.50:41234/s/${nonce.toUpperCase()}`,
    `http://192.168.1.50:41234/s/${nonce.slice(1)}`,
    `http://192.168.1.50:41234/x/${nonce}`,
  ]
  for (const code of refused) assert.equal(tvSetupAddress(code), null, code)
})

function fixture(answer: { status: number; body: unknown } | Error, approval?: unknown, device = 'Living room TV') {
  const posts: { url: string; body: unknown }[] = []
  const approved: string[] = []
  const run = (scanned: string) => signInTv(scanned, 'https://media.example.com', async (code) => {
    approved.push(code)
    if (approval !== undefined) throw approval
    return device
  }, async (url, body) => {
    posts.push({ url, body })
    if (answer instanceof Error) throw answer
    return answer
  })
  return { posts, approved, run }
}

test('the phone hands its server to the TV and approves the code the TV answers', async () => {
  const f = fixture({ status: 200, body: { code: 'ABCD-EFGH', step: 'server' } })
  assert.deepEqual(await f.run(tv), { failure: null, device: 'Living room TV' })
  assert.deepEqual(f.posts, [{ url: `${tv}/api`, body: { action: 'app', server: 'https://media.example.com' } }])
  assert.deepEqual(f.approved, ['ABCD-EFGH'])
})

test('a code that is no TV gets nothing from the phone', async () => {
  const f = fixture({ status: 200, body: { code: 'ABCD-EFGH' } })
  assert.deepEqual(await f.run(`http://203.0.113.9:41234/s/${nonce}`), { failure: 'pairing.notTv' })
  assert.deepEqual([f.posts, f.approved], [[], []])
})

test('each failure before the approval names its reason and approves nothing', async () => {
  const cases: [string, { status: number; body: unknown } | Error, string][] = [
    ['a TV that does not answer', new Error('TimeoutError'), 'pairing.unreachable'],
    ['a TV that is signing in already', { status: 409, body: { error: 'tv.setupBusy' } }, 'tv.setupBusy'],
    ['a TV that cannot reach the server', { status: 422, body: { error: 'connect.error' } }, 'pairing.failed'],
    ['a page that is gone', { status: 404, body: null }, 'pairing.failed'],
    ['an answer without a code', { status: 200, body: { step: 'server' } }, 'pairing.failed'],
    ['a code that is no text', { status: 200, body: { code: 7 } }, 'pairing.failed'],
  ]
  for (const [name, answer, key] of cases) {
    const f = fixture(answer)
    assert.deepEqual(await f.run(tv), { failure: key }, name)
    assert.deepEqual(f.approved, [], name)
  }
})

test('an approval the server refuses says why', async () => {
  const cases: [string, unknown, string][] = [
    ['the rate limit', { code: 'pairing.slowDown', status: 429 }, 'pairing.slowDown'],
    ['kids mode', { status: 403 }, 'pairing.forbidden'],
    ['a code that expired', { code: 'pairing.expired', status: 400 }, 'pairing.failed'],
    ['a server that is offline', new Error('offline'), 'pairing.failed'],
  ]
  for (const [name, error, key] of cases) {
    assert.equal(approvalFailureKey(error), key, name)
    assert.deepEqual(await fixture({ status: 200, body: { code: 'ABCD-EFGH' } }, error).run(tv), { failure: key }, name)
  }
})

test('a TV that sends the request elsewhere is refused before anything is approved', async (t) => {
  const real = globalThis.fetch
  t.after(() => { globalThis.fetch = real })
  const seen: RequestInit[] = []
  const answer = (url: string) => {
    globalThis.fetch = (async (_: string, init: RequestInit) => {
      seen.push(init)
      return { url, status: 200, text: async () => '{"code":"ABCD-EFGH"}' }
    }) as unknown as typeof fetch
  }
  const approved: string[] = []
  const run = (code: string) => signInTv(code, 'https://media.example.com', async (pairing) => { approved.push(pairing); return '' })
  for (const elsewhere of ['http://203.0.113.9/api', `http://192.168.1.51:41234/s/${nonce}/api`, 'https://192.168.1.50:41234/']) {
    answer(elsewhere)
    assert.deepEqual(await run(tv), { failure: 'pairing.unreachable' }, elsewhere)
  }
  assert.deepEqual(approved, [])
  assert.equal(seen[0].redirect, 'error')
  answer(`${tv}/api`)
  assert.deepEqual(await run(tv), { failure: null, device: '' })
  answer(`http://192.168.1.50/s/${nonce}/api`)
  assert.deepEqual(await run(`http://192.168.1.50:80/s/${nonce}`), { failure: null, device: '' }, 'the port http uses anyway may be missing')
  answer('')
  assert.deepEqual(await run(tv), { failure: null, device: '' }, 'an answer without an address says nothing about a redirect')
})
