// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks the phone's sign-in calls, the https before http server check, the version range, the device token after registration and the error wording

import assert from 'node:assert/strict'
import test from 'node:test'

const connectCalls: unknown[][] = []
let connectAnswer: unknown = { userId: 'u-1', baseUrl: 'https://server.test', deviceToken: 'mtk_new', username: 'anna' }
let requestAnswer: unknown = {}
const catalog: Record<string, string> = {
  'errors.invalidPin': 'Wrong verification code',
  'errors.invalidCredentials': 'Wrong username or password',
}

const here = (path: string) => new URL(path, import.meta.url).href
test.mock.module(here('../api.ts'), {
  exports: {
    connect: async (...args: unknown[]) => {
      connectCalls.push(args)
      return connectAnswer
    },
    request: async () => requestAnswer,
  },
})
test.mock.module('react-native', { exports: { Platform: { OS: 'android' } } })
test.mock.module(here('../i18n.ts'), { exports: { t: (key: string) => catalog[key] ?? key } })
test.mock.module(here('../durableStorage.ts'), { exports: { default: { get: async () => null, set: async () => {} } } })

const auth = await import('./api/auth.ts')
const realFetch = globalThis.fetch

type Answer = { status?: number; body: unknown } | 'offline'

function serve(t: { after: (fn: () => void) => void }, answers: Record<string, Answer>) {
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const answer = answers[url]
    if (!answer || answer === 'offline') throw new TypeError('Network request failed')
    const body = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)
    return new Response(body, { status: answer.status ?? 200 })
  }) as typeof fetch
  t.after(() => {
    globalThis.fetch = realFetch
  })
  return calls
}

test('a bare local host falls back to http only when https gives no answer at all', async (t) => {
  const calls = serve(t, {
    'https://nas.local:8080/api/version': 'offline',
    'http://nas.local:8080/api/version': { body: { api_version: 3 } },
  })
  assert.equal(await auth.resolveServerAddress('nas.local:8080'), 'http://nas.local:8080')
  assert.deepEqual(calls.map((call) => call.url), ['https://nas.local:8080/api/version', 'http://nas.local:8080/api/version'])
})

test('the page of a NAS on port 80 does not hide the server beside it on port 8080', async (t) => {
  serve(t, {
    'http://192.168.1.20/api/version': { status: 404, body: '<html>NAS</html>' },
    'http://192.168.1.20:8080/api/version': { body: { api_version: 3 } },
  })
  assert.equal(await auth.resolveServerAddress('192.168.1.20'), 'http://192.168.1.20:8080')
})

test('an https answer that is no Matinee server stops the check instead of trying http', async (t) => {
  const calls = serve(t, {
    'https://nas.local/api/version': { status: 404, body: '<html>Not found</html>' },
    'http://nas.local/api/version': { body: { api_version: 3 } },
  })
  await assert.rejects(auth.resolveServerAddress('nas.local'), { message: 'connect.error' })
  assert.equal(calls.length, 1)
})

test('the version range refuses older and newer servers with their own messages', async (t) => {
  serve(t, {
    'https://old.test/api/version': { body: { api_version: 2 } },
    'https://new.test/api/version': { body: { api_version: 4 } },
    'https://ok.test/api/version': { body: { api_version: 3 } },
    'https://later.test/api/version': { body: { api_version: 4, min_api_version: 3 } },
  })
  await assert.rejects(auth.resolveServerAddress('old.test'), { message: 'connect.incompatible' })
  await assert.rejects(auth.resolveServerAddress('new.test'), { message: 'connect.appOutdated' })
  assert.equal(await auth.resolveServerAddress('ok.test'), 'https://ok.test')
  assert.equal(await auth.resolveServerAddress('later.test'), 'https://later.test')
})

test('an address that gives no answer reads as unreachable, with a way out for a name plain http was never tried at', async (t) => {
  const calls = serve(t, {})
  await assert.rejects(auth.resolveServerAddress('   '), { message: 'connect.error' })
  assert.equal(calls.length, 0)
  await assert.rejects(auth.resolveServerAddress('192.168.1.20:8080'), { message: 'connect.error' })
  calls.length = 0
  await assert.rejects(auth.resolveServerAddress('gone.test'), { message: 'connect.useIpAddress' })
  assert.deepEqual(calls.map((call) => call.url), ['https://gone.test/api/version'], 'a public host is never tried over http')
})

test('the first admin signs in with a device token and drops the browser session', async (t) => {
  connectCalls.length = 0
  const calls = serve(t, {
    'https://server.test/api/auth/register': { status: 201, body: { token: 'jwt', refresh_token: 'refresh', user: { id: 'u-1', username: 'anna' } } },
    'https://server.test/api/auth/logout': { body: {} },
  })
  const connection = await auth.createAdmin('https://server.test', { username: 'anna', email: 'anna@example.test', password: 'secret-pass' })
  assert.equal(connection.deviceToken, 'mtk_new')
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { username: 'anna', email: 'anna@example.test', password: 'secret-pass' })
  const logout = calls.find((call) => call.url.endsWith('/auth/logout'))
  assert.equal(new Headers(logout?.init?.headers).get('Authorization'), 'Bearer jwt')
  assert.deepEqual(JSON.parse(String(logout?.init?.body)), { refresh_token: 'refresh' })
  assert.deepEqual(connectCalls, [['https://server.test', 'anna', 'secret-pass']])
})

test('a finished registration signs in under the username the server derived, or the email without one', async (t) => {
  connectCalls.length = 0
  serve(t, {
    'https://server.test/api/auth/registration/complete': { status: 201, body: { token: 'jwt', user: { id: 'u-2', username: 'anna.meier' } } },
    'https://server.test/api/auth/logout': { body: {} },
  })
  const input = { sessionId: 's', firstName: 'Anna', lastName: 'Meier', password: 'secret-pass', email: 'anna@example.test' }
  await auth.completeRegistration('https://server.test', input)
  assert.deepEqual(connectCalls[0], ['https://server.test', 'anna.meier', 'secret-pass'])
  serve(t, { 'https://server.test/api/auth/registration/complete': { status: 201, body: {} } })
  await auth.completeRegistration('https://server.test', input)
  assert.deepEqual(connectCalls[1], ['https://server.test', 'anna@example.test', 'secret-pass'])
})

test('a registered account that asks for a second factor is not taken as signed in', async (t) => {
  connectAnswer = { twoFactorRequired: true }
  t.after(() => {
    connectAnswer = { userId: 'u-1', baseUrl: 'https://server.test', deviceToken: 'mtk_new', username: 'anna' }
  })
  serve(t, { 'https://server.test/api/auth/register': { status: 201, body: { token: 'jwt' } }, 'https://server.test/api/auth/logout': { body: {} } })
  await assert.rejects(auth.createAdmin('https://server.test', { username: 'anna', email: 'a@b.test', password: 'secret-pass' }), { message: 'tv.errLoginFailed' })
})

test('server codes read from the auth catalog first and the shared one after', async (t) => {
  serve(t, {
    'https://server.test/api/auth/registration/verify-pin': { status: 401, body: { code: 'errors.invalidPin', error: 'Invalid PIN' } },
    'https://server.test/api/auth/password-reset': { status: 401, body: { code: 'errors.invalidCredentials', error: 'Invalid credentials' } },
    'https://server.test/api/auth/password-reset/complete': { status: 400, body: { code: 'errors.unknownThing', error: 'Server says no' } },
  })
  await assert.rejects(auth.verifyRegistrationPin('https://server.test', 's', '123456'), { message: 'Wrong verification code', status: 401 })
  await assert.rejects(auth.requestPasswordReset('https://server.test', 'anna'), { message: 'Wrong username or password' })
  await assert.rejects(auth.completePasswordReset('https://server.test', 'token', 'secret-pass'), { message: 'Server says no' })
})

test('a registration step without a session id is refused', async (t) => {
  serve(t, { 'https://server.test/api/auth/registration/start': { body: {} } })
  await assert.rejects(auth.startRegistration('https://server.test', { email: 'a@b.test', language: 'de' }), { message: 'register.error' })
})

test('the sign-in status tolerates a missing or partial answer', () => {
  assert.deepEqual(auth.signInStatusOf(null), {
    needsSetup: false,
    allowSelfRegistration: false,
    requireRegistrationSecret: false,
    passwordResetAvailable: false,
    passwordProvider: null,
    redirectProviders: [],
  })
  assert.deepEqual(auth.signInStatusOf({
    needs_setup: true,
    allow_self_registration: true,
    password_reset_available: true,
    sso: { password: { name: 'LDAP' }, redirect: [{ name: 'Keycloak', start_url: 'https://x' }, {}, { name: 'Script', start_url: 'javascript:alert(1)' }] },
  }), {
    needsSetup: true,
    allowSelfRegistration: true,
    requireRegistrationSecret: false,
    passwordResetAvailable: true,
    passwordProvider: 'LDAP',
    redirectProviders: [{ name: 'Keycloak', startUrl: 'https://x' }],
  })
})

test('an approved TV answers with its name, and an older server with none', async () => {
  for (const [answer, name] of [[{ status: 'approved', device_name: ' Living room TV ' }, 'Living room TV'], [{ status: 'approved' }, ''], [{ device_name: 7 }, ''], [null, '']]) {
    requestAnswer = answer
    assert.equal(await auth.approvePairing('ABCD-EFGH'), name)
  }
})
