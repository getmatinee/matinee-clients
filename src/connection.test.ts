// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks persisted TV credentials, the server answers that reach a URL or the offline queue, and the request shapes

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { catalogs } from './i18n.catalogs'

let serial = 0
const STORED = {
  'matinee.connection': JSON.stringify({ baseUrl: 'https://server.test', username: 'viewer', deviceToken: 'old-device-token' }),
  'matinee.deviceId': 'existing-device',
}
// Passing user defaults loads the client as the tvOS build, and without them it is the Android TV build
async function fixture(fetcher: typeof fetch, defaults?: Record<string, unknown>, entries: Record<string, string> = STORED) {
  const stored = new Map<string, string>(Object.entries(entries))
  Object.assign(globalThis, {
    connectionTestStorage: {
      getItem: async (key: string) => stored.get(key) ?? null,
      setItem: async (key: string, value: string) => { stored.set(key, value) },
      removeItem: async (key: string) => { stored.delete(key) },
    },
    connectionTestDefaults: { get: (key: string) => defaults?.[key], set: (values: object) => { Object.assign(defaults ?? {}, values) } },
  })
  const originalFetch = globalThis.fetch
  globalThis.fetch = fetcher
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.includes('/api.ts') || context.parentURL?.includes('/durableStorage.ts')) {
        const modules: Record<string, string> = {
          '@react-native-async-storage/async-storage': 'export default globalThis.connectionTestStorage',
          'react-native': `export const Platform={OS:"${defaults ? 'ios' : 'android'}",isTV:globalThis.connectionTestPhone!==true},Settings=globalThis.connectionTestDefaults,PixelRatio={get:()=>globalThis.connectionTestPixelRatio??2}`,
          'expo-modules-core': 'export const uuid={v4:()=>"device"}',
          './lib/codecSupport': 'export const getClientCapabilities=()=>({})',
          './i18n': 'export const t=key=>key',
          '../package.json': 'export default {version:"0.0.0"}',
          './trackLanguage': 'export const languageName=()=>""',
        }
        if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}#${serial}`, shortCircuit: true }
      }
      const found = next(specifier, context)
      return found.url.endsWith('/durableStorage.ts') ? { ...found, url: `${found.url}?connection-test=${serial}` } : found
    },
  })
  try {
    const api = await import(`./api.ts?connection-test=${++serial}`)
    return { api, stored, restore: () => { globalThis.fetch = originalFetch } }
  } finally { hooks.deregister() }
}

test('a connection without a user id keeps its existing device token', async () => {
  let calls = 0
  const f = await fixture(async (url, options) => {
    calls++
    assert.equal(url, 'https://server.test/api/me/account')
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer old-device-token')
    return Response.json({ id: 'viewer-id' })
  })
  try {
    const connection = await f.api.loadConnection()
    assert.equal(connection.userId, 'viewer-id')
    assert.equal(connection.deviceToken, 'old-device-token')
    assert.equal(JSON.parse(f.stored.get('matinee.connection')!).userId, 'viewer-id')
    await f.api.loadConnection()
    assert.equal(calls, 1)
  } finally { f.restore() }
})

test('offline identity lookup preserves credentials and retries on recovery', async () => {
  let calls = 0
  const f = await fixture(async () => {
    if (++calls === 1) throw new Error('offline')
    return Response.json({ id: 'viewer-id' })
  })
  try {
    const original = f.stored.get('matinee.connection')
    assert.equal((await f.api.loadConnection()).deviceToken, 'old-device-token')
    assert.equal(f.stored.get('matinee.connection'), original)
    assert.equal((await f.api.loadConnection()).userId, 'viewer-id')
    assert.equal(calls, 2)
  } finally { f.restore() }
})

test('late identity lookup cannot restore a logged out connection', async () => {
  let entered!: () => void
  let release!: (response: Response) => void
  const started = new Promise<void>((resolve) => { entered = resolve })
  const response = new Promise<Response>((resolve) => { release = resolve })
  let lookupStarted = false
  const f = await fixture(async () => { lookupStarted = true; entered(); return response })
  try {
    const pending = f.api.loadConnection()
    await Promise.race([started, pending])
    assert.equal(lookupStarted, true)
    await f.api.clearConnection()
    release(Response.json({ id: 'viewer-id' }))
    assert.equal(await pending, null)
    assert.equal(f.stored.has('matinee.connection'), false)
  } finally { f.restore() }
})

test('a purge of the Caches directory keeps the Apple TV signed in under the same installation id', async () => {
  const sent: (string | null)[] = []
  const fetcher: typeof fetch = async (_url, options) => {
    const headers = new Headers(options?.headers)
    sent.push(headers.get('Authorization'), headers.get('X-Matinee-Device'))
    return Response.json({ id: 'viewer-id' })
  }
  const defaults: Record<string, unknown> = {}
  const first = await fixture(fetcher, defaults)
  try {
    assert.equal((await first.api.loadConnection()).deviceToken, 'old-device-token')
    assert.equal(first.stored.size, 0)
  } finally { first.restore() }
  const purged = await fixture(fetcher, defaults, {})
  try {
    assert.equal((await purged.api.loadConnection()).userId, 'viewer-id')
    await purged.api.getLibraries()
    assert.deepEqual(sent, ['Bearer old-device-token', 'existing-device', 'Bearer old-device-token', 'existing-device'])
    await purged.api.clearConnection()
  } finally { purged.restore() }
  const signedOut = await fixture(fetcher, defaults, {})
  try {
    assert.equal(await signedOut.api.loadConnection(), null)
  } finally { signedOut.restore() }
})

test('a form goes out with the content type of its parts, and everything else as JSON', async () => {
  const types: (string | null)[] = []
  const f = await fixture(async (_url, options) => {
    types.push(new Headers(options?.headers).get('Content-Type'))
    return Response.json({ id: 'viewer-id' })
  })
  try {
    await f.api.loadConnection()
    types.length = 0
    const form = new FormData()
    form.append('image', new Blob(['picture']), 'picture')
    await f.api.request('/me/avatar', { method: 'POST', body: form })
    await f.api.request('/me/account', { method: 'PUT', body: '{}' })
    assert.deepEqual(types, [null, 'application/json'], 'a JSON content type on a form would hide its boundary from the server')
  } finally { f.restore() }
})

test('playback sends the selected bitmap and retains forced rendition metadata', async () => {
  const requests: Record<string, unknown>[] = []
  const f = await fixture(async (url, options) => {
    if (String(url).endsWith('/me/account')) return Response.json({ id: 'viewer-id' })
    if (String(url).endsWith('/tracks')) return Response.json({
      audio_tracks: [{ track_index: 1, default_track: true }],
      subtitle_tracks: [{ track_index: 3, language: 'ger', burn_in: true, playable: true, forced_track: true }],
    })
    requests.push(JSON.parse(String(options?.body)))
    return Response.json({ session_id: 'session', format: 'hls', url: '/master.m3u8', damaged_at_seconds: requests.length === 1 ? 3120.5 : undefined,
      subtitles: [{ index: 2, language: 'eng', title: 'Signs', forced: true, url: '/s2.m3u8' }] })
  })
  try {
    await f.api.loadConnection()
    const tracks = await f.api.getMediaFileTracks('file')
    assert.equal(tracks.subtitleTracks[0].burn_in, true)
    const stream = await f.api.startStream('file', { quality: '720p', audioTrackIndex: 2, subtitleTrackIndex: 3 })
    assert.deepEqual(requests[0], { media_file_id: 'file', quality: '720p', audio_track_index: 2, switches_audio: true, subtitle_track_index: 3 })
    assert.equal(stream.subtitles[0].forced, true)
    assert.equal(stream.subtitles[0].index, 2)
    assert.equal(stream.damagedAtSeconds, 3120.5)
    assert.equal((await f.api.startStream('file', { quality: 'original' })).damagedAtSeconds, null)
    assert.equal('subtitle_track_index' in requests[1], false)
    assert.equal('audio_track_index' in requests[1], false)
    assert.equal('previous_attempt_id' in requests[1], false)
    await f.api.startStream('file', { quality: 'original', previousAttemptId: 'playing-attempt' })
    assert.equal(requests[2].previous_attempt_id, 'playing-attempt')
  } finally { f.restore() }
})

test('stream preparation and track probing can outlast ordinary request deadlines', async (context) => {
  let release!: (response: Response) => void
  let entered!: () => void
  let signal: AbortSignal | null | undefined
  let called = new Promise<void>((resolve) => { entered = resolve })
  const f = await fixture(async (url, options) => {
    if (String(url).endsWith('/me/account')) return Response.json({ id: 'viewer-id' })
    signal = options?.signal
    assert.equal('timeoutMs' in (options ?? {}), false)
    entered()
    return new Promise<Response>((resolve) => { release = resolve })
  })
  try {
    await f.api.loadConnection()
    context.mock.timers.enable({ apis: ['setTimeout'] })
    const preparing = f.api.startStream('file')
    await called
    context.mock.timers.tick(50_000)
    assert.equal(signal?.aborted, false)
    release(Response.json({ url: '/audio.mp3', format: 'audio' }))
    assert.equal((await preparing).url, 'https://server.test/audio.mp3')
    called = new Promise<void>((resolve) => { entered = resolve })
    const probing = f.api.getMediaFileTracks('file')
    await called
    context.mock.timers.tick(20_000)
    assert.equal(signal?.aborted, false)
    release(Response.json({ audio_tracks: [], subtitle_tracks: [] }))
    assert.deepEqual((await probing).audioTracks, [])
  } finally {
    context.mock.timers.reset()
    f.restore()
  }
})

test('a token the server no longer accepts signs the TV out, a refused PIN or password does not', async () => {
  let answer: Response = Response.json({ id: 'viewer-id' })
  const f = await fixture(async () => answer)
  try {
    await f.api.loadConnection()
    let revoked = 0
    f.api.onConnectionRevoked(() => { revoked++ })
    answer = Response.json({ error: 'Wrong PIN', code: 'kids.wrongPin' }, { status: 401 })
    await assert.rejects(f.api.deactivateKidsMode('0000'))
    assert.equal(revoked, 0)
    assert.ok(f.api.currentConnection())
    answer = Response.json({ error: 'Current password is incorrect' }, { status: 401 })
    await assert.rejects(f.api.request('/me/password', { method: 'PUT', credentialCheck: true }))
    assert.equal(revoked, 0)
    assert.ok(f.api.currentConnection())
    answer = Response.json({ error: 'Invalid token' }, { status: 401 })
    await assert.rejects(f.api.getLibraries())
    assert.equal(revoked, 1)
    assert.equal(f.api.currentConnection(), null)
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(f.stored.has('matinee.connection'), false)
  } finally { f.restore() }
})

test('cover URLs wait for the asset token and never carry the device token', async () => {
  let issue!: () => void
  const issued = new Promise<void>((resolve) => { issue = resolve })
  const f = await fixture(async (url) => {
    if (String(url).endsWith('/me/asset-token')) {
      await issued
      return Response.json({ token: 'asset-token', expires_at: new Date(Date.now() + 10 * 3600_000).toISOString() })
    }
    return Response.json({ id: 'viewer-id' })
  })
  try {
    await f.api.loadConnection()
    assert.equal(f.api.assetUrl('/api/assets/poster.jpg', 480), undefined)
    const epoch = f.api.currentAssetTokenEpoch()
    issue()
    await f.api.ensureAssetToken()
    assert.ok(f.api.currentAssetTokenEpoch() > epoch)
    const url = f.api.assetUrl('/api/assets/poster.jpg', 480, '2026-01-01T00:00:00Z')
    assert.equal(url, `https://server.test/api/assets/poster.jpg?token=asset-token&w=480&v=${Date.parse('2026-01-01T00:00:00Z')}`)
    assert.equal(url.includes('old-device-token'), false)
    assert.equal(f.api.assetUrl('https://cdn.test/a.jpg?x=1', 480, 'abc'), 'https://cdn.test/a.jpg?x=1&v=abc')
  } finally { f.restore() }
})

test('a bare local host falls back to http when https reaches nothing, a public one never sends the password over http', async () => {
  const tried: string[] = []
  const f = await fixture(async (url) => {
    tried.push(String(url))
    if (String(url).startsWith('https://')) throw new TypeError('certificate verification failed')
    return new Response('<html>Bad Gateway</html>', { status: 502 })
  })
  try {
    await assert.rejects(f.api.connect('media.example', 'viewer', 'secret'), { message: 'connect.error' })
    assert.deepEqual(tried, ['https://media.example/api/version'])
    tried.length = 0
    await assert.rejects(f.api.connect('tv.local', 'viewer', 'secret'), { message: 'connect.error' })
    assert.deepEqual(tried, ['https://tv.local/api/version', 'http://tv.local/api/version', 'http://tv.local:8080/api/version'])
  } finally { f.restore() }
})

test('a wrong or rate-limited second factor reads as an error, only the first prompt asks for the code', async () => {
  const answers: [number, unknown][] = [
    [200, { two_factor_required: true }],
    [401, { error: 'Invalid authentication code', code: 'errors.invalidAuthCode', two_factor_required: true }],
    [429, { error: 'Too many authentication attempts, try again later', code: 'errors.tooManyAttempts', two_factor_required: true }],
    [401, { error: 'Invalid credentials', code: 'errors.invalidCredentials' }],
  ]
  let answer = 0
  const f = await fixture(async (url) => {
    if (String(url).endsWith('/api/version')) return Response.json({ api_version: 3 })
    const [status, body] = answers[answer++]
    return Response.json(body, { status })
  })
  try {
    assert.deepEqual(await f.api.connect('https://tv.local', 'viewer', 'secret'), { twoFactorRequired: true })
    await assert.rejects(f.api.connect('https://tv.local', 'viewer', 'secret', { totpCode: '000000' }), { code: 'errors.invalidAuthCode', status: 401 })
    await assert.rejects(f.api.connect('https://tv.local', 'viewer', 'secret', { totpCode: '000000' }), { code: 'errors.tooManyAttempts', status: 429 })
    await assert.rejects(f.api.connect('https://tv.local', 'viewer', 'wrong'), { code: 'errors.invalidCredentials', status: 401 })
  } finally { f.restore() }
  const keys = catalogs.en_US
  for (const code of ['errors.invalidAuthCode', 'errors.tooManyAttempts', 'errors.invalidCredentials', 'errors.accountLocked', 'errors.directoryAccount', 'errors.directoryLocalAccount', 'errors.directoryUnavailable']) {
    assert.ok(keys[code], `${code} has no translation`)
  }
})

test('a code for the phone app starts on a home server without HTTPS as well as on one with it', async () => {
  for (const address of ['http://192.168.1.10:8080', 'https://media.example.com']) {
    const sent: string[] = []
    const f = await fixture(async (url) => {
      sent.push(String(url))
      return String(url).endsWith('/version')
        ? Response.json({ api_version: 3 })
        : Response.json({ device_code: 'secret', user_code: 'ABCD-EFGH', expires_in: 120, interval: 1 }, { status: 201 })
    })
    try {
      const pairing = await f.api.startDevicePairing(address)
      assert.deepEqual([pairing.baseUrl, pairing.userCode, pairing.intervalMs], [address, 'ABCD-EFGH', 1000], address)
      assert.deepEqual(sent, [`${address}/api/version`, `${address}/api/auth/device/start`])
    } finally { f.restore() }
  }
})

test('the TV asks for its token with the secret half of the code alone and persists the approved device token', async () => {
  const sent: { url: string; body: unknown; device: string | null }[] = []
  let approved = false
  const f = await fixture(async (url, options) => {
    if (String(url).endsWith('/version')) return Response.json({ api_version: 3 })
    sent.push({ url: String(url), body: JSON.parse(String(options?.body)), device: new Headers(options?.headers).get('X-Matinee-Device') })
    if (String(url).endsWith('/start')) return Response.json({
      device_code: 'private-poll-secret', user_code: 'ABCD-EFGH', expires_in: 120, interval: 1,
    }, { status: 201 })
    return approved
      ? Response.json({ token: 'mtk_approved', id: 'paired-device', user: { id: 'owner', username: 'viewer' } })
      : Response.json({ status: 'pending' }, { status: 202 })
  })
  try {
    const pairing = await f.api.startDevicePairing('https://tv.local')
    assert.notEqual(pairing.userCode, pairing.deviceCode)
    assert.equal(await f.api.pollDevicePairing(pairing), null)
    assert.equal(f.api.currentConnection(), null)
    approved = true
    const connected = await f.api.pollDevicePairing(pairing)
    assert.equal(connected?.deviceToken, 'mtk_approved')
    assert.equal(connected?.userId, 'owner')
    assert.equal(connected?.deviceRowId, 'paired-device')
    assert.deepEqual(sent.slice(1).map((request) => request.body), [
      { device_code: 'private-poll-secret' }, { device_code: 'private-poll-secret' },
    ])
    assert.ok(sent.every((request) => request.device === 'existing-device'))
    assert.equal(JSON.parse(f.stored.get('matinee.connection')!).deviceToken, 'mtk_approved')
  } finally { f.restore() }
})

test('a start answer that lacks either half of the code or its lifetime is refused', async () => {
  for (const answer of [{ user_code: 'ABCD-EFGH', expires_in: 120 }, { device_code: 'secret', expires_in: 120 }, { device_code: 'secret', user_code: 'ABCD-EFGH' }]) {
    const f = await fixture(async (url) => String(url).endsWith('/version') ? Response.json({ api_version: 3 }) : Response.json(answer, { status: 201 }))
    try {
      await assert.rejects(f.api.startDevicePairing('https://tv.local'), { message: 'tv.connectFailed' }, JSON.stringify(answer))
    } finally { f.restore() }
  }
})

test('a cancelled pairing response cannot sign the TV in later', async () => {
  let finish!: (response: Response) => void
  const f = await fixture(() => new Promise((resolve) => { finish = resolve }))
  try {
    const controller = new AbortController()
    const pending = f.api.pollDevicePairing({ baseUrl: 'https://server.test', deviceCode: 'secret', userCode: 'code', expiresAt: Date.now() + 60000, intervalMs: 3000 }, controller.signal)
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    await assert.rejects(pending, { name: 'AbortError' })
    finish(Response.json({ token: 'mtk_late', id: 'row', user: { id: 'owner', username: 'viewer' } }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(f.api.currentConnection(), null)
  } finally { f.restore() }
})

test('local sign-out finishes while device revocation has no server answer', async () => {
  let finish!: (response: Response) => void
  const f = await fixture(() => new Promise((resolve) => { finish = resolve }))
  try {
    f.stored.set('matinee.connection', JSON.stringify({ userId: 'owner', baseUrl: 'https://server.test', username: 'viewer', deviceToken: 'mtk_old', deviceRowId: 'row' }))
    await f.api.loadConnection()
    let finished = false
    const pending = f.api.clearConnection().then(() => { finished = true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(finished, true)
    assert.equal(f.api.currentConnection(), null)
    assert.equal(f.stored.has('matinee.connection'), false)
    finish(new Response(null, { status: 204 }))
    await pending
  } finally { f.restore() }
})

test('a sign-out the server never heard of is revoked on a later start, and an answered one is not sent again', async () => {
  const sent: string[] = []
  let online = false
  const f = await fixture(async (url, options) => {
    if (!String(url).endsWith('/auth/logout')) return Response.json({ id: 'owner' })
    if (!online) throw new TypeError('Network request failed')
    sent.push(JSON.parse(String(options?.body)).device_token)
    return new Response(null, { status: 204 })
  })
  try {
    f.stored.set('matinee.connection', JSON.stringify({ userId: 'owner', baseUrl: 'https://server.test', username: 'viewer', deviceToken: 'mtk_old' }))
    await f.api.loadConnection()
    await f.api.clearConnection()
    await f.api.revokeSignedOutTokens()
    assert.deepEqual(sent, [])
    assert.equal(f.stored.has('matinee.connection'), false)
    assert.match(f.stored.get('matinee.pendingRevocations') ?? '', /mtk_old/)
    online = true
    await f.api.revokeSignedOutTokens()
    assert.deepEqual(sent, ['mtk_old'])
    assert.equal(f.stored.has('matinee.pendingRevocations'), false)
    await f.api.revokeSignedOutTokens()
    assert.deepEqual(sent, ['mtk_old'])
  } finally { f.restore() }
})

test('sign-out revokes the device token itself, in kids mode and without a device row id', async () => {
  const sent: { url: string; method?: string; body: string }[] = []
  const f = await fixture(async (url, options) => {
    sent.push({ url: String(url), method: options?.method, body: String(options?.body ?? '') })
    return Response.json({ message: 'Logged out successfully' })
  })
  try {
    f.stored.set('matinee.connection', JSON.stringify({ userId: 'owner', baseUrl: 'https://server.test', username: 'viewer', deviceToken: 'mtk_adopted' }))
    await f.api.loadConnection()
    await f.api.clearConnection()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(sent, [{ url: 'https://server.test/api/auth/logout', method: 'POST', body: JSON.stringify({ device_token: 'mtk_adopted' }) }])
  } finally { f.restore() }
})

test('password sign-in ends the login session once the device token exists and never waits for that', async () => {
  const sent: [string, string | null][] = []
  let answerLogout!: (response: Response) => void
  const f = await fixture(async (url, options) => {
    const path = new URL(String(url)).pathname
    sent.push([path, new Headers(options?.headers).get('Authorization')])
    if (path === '/api/version') return Response.json({ api_version: 3 })
    if (path === '/api/auth/login') return Response.json({ token: 'login-jwt', user: { id: 'owner', username: 'viewer' } })
    if (path === '/api/me/devices') return Response.json({ token: 'mtk_device', id: 'row' }, { status: 201 })
    return new Promise((resolve) => { answerLogout = resolve })
  })
  try {
    const connected = await f.api.connect('https://tv.local', 'viewer', 'secret')
    assert.equal(connected.deviceToken, 'mtk_device')
    assert.deepEqual(sent.slice(1), [
      ['/api/auth/login', null], ['/api/me/devices', 'Bearer login-jwt'], ['/api/auth/logout', 'Bearer login-jwt'],
    ])
    answerLogout(new Response(null, { status: 503 }))
  } finally { f.restore() }
})

test('a device left in kids mode signs in only after the parent PIN ends kids mode, on the same login session', async () => {
  const sent: [string, string | null, string | null, string][] = []
  let kidsActive = true
  const f = await fixture(async (url, options) => {
    const path = new URL(String(url)).pathname
    const headers = new Headers(options?.headers)
    sent.push([path, headers.get('Authorization'), headers.get('X-Matinee-Device'), String(options?.body ?? '')])
    if (path === '/api/version') return Response.json({ api_version: 3 })
    if (path === '/api/auth/login') return Response.json({ token: 'login-jwt', user: { id: 'owner', username: 'viewer' } })
    if (path === '/api/me/devices') {
      return kidsActive ? Response.json({ error: 'kids_mode_active' }, { status: 403 }) : Response.json({ token: 'mtk_device', id: 'row' }, { status: 201 })
    }
    if (path === '/api/me/kids/deactivate') {
      if (JSON.parse(String(options?.body)).pin !== '2468') return Response.json({ error: 'Wrong PIN', code: 'kids.wrongPin' }, { status: 401 })
      kidsActive = false
      return Response.json({ kids_mode_active: false })
    }
    return new Response(null, { status: 204 })
  })
  try {
    const pending = await f.api.connect('https://tv.local', 'viewer', 'secret')
    assert.equal(pending.kidsPinRequired, true)
    assert.ok(!sent.some(([path]) => path === '/api/auth/logout'), 'the login session stays open for the PIN')
    await assert.rejects(pending.unlock('1111'), (error: { code?: string }) => error.code === 'kids.wrongPin')
    const connected = await pending.unlock('2468')
    assert.equal(connected.deviceToken, 'mtk_device')
    const kidsCalls = sent.filter(([path]) => path === '/api/me/kids/deactivate')
    assert.deepEqual(kidsCalls.map(([, auth, device]) => [auth, device]), [['Bearer login-jwt', 'existing-device'], ['Bearer login-jwt', 'existing-device']])
    assert.equal(sent.at(-1)?.[0], '/api/auth/logout')
  } finally { f.restore() }
})

test('only a local sign-in asks the server to skip the directory provider', async () => {
  const bodies: Record<string, unknown>[] = []
  const f = await fixture(async (url, options) => {
    const path = new URL(String(url)).pathname
    if (path === '/api/version') return Response.json({ api_version: 3 })
    if (path === '/api/auth/login') {
      bodies.push(JSON.parse(String(options?.body)))
      return Response.json({ two_factor_required: true })
    }
    return new Response(null, { status: 204 })
  })
  try {
    await f.api.connect('https://tv.local', 'viewer', 'secret')
    await f.api.connect('https://tv.local', 'viewer', 'secret', { local: true })
    assert.equal('local' in bodies[0], false)
    assert.equal(bodies[1].local, true)
  } finally { f.restore() }
})

test('a server that no longer serves the app level asks for an app update, one that still does signs in', async () => {
  const f = await fixture(async () => Response.json({ api_version: 4 }))
  try {
    await assert.rejects(f.api.connect('https://tv.local', 'viewer', 'secret'), { message: 'connect.appOutdated' })
  } finally { f.restore() }
  const g = await fixture(async (url) => String(url).endsWith('/api/version')
    ? Response.json({ api_version: 4, min_api_version: 3 })
    : Response.json({ two_factor_required: true }))
  try {
    assert.deepEqual(await g.api.connect('https://tv.local', 'viewer', 'secret'), { twoFactorRequired: true })
  } finally { g.restore() }
})

test('a proxy error page on sign-in reads as a connection error rather than a parse error', async () => {
  const f = await fixture(async (url) => String(url).endsWith('/api/version')
    ? Response.json({ api_version: 3 })
    : new Response('<html>Bad Gateway</html>', { status: 502 }))
  try {
    await assert.rejects(f.api.connect('https://tv.local', 'viewer', 'secret'), { message: 'connect.error' })
  } finally { f.restore() }
})

test('an answer without a body resolves, which is how the server acknowledges the device report', async () => {
  const f = await fixture(async (url) => String(url).endsWith('/me/account')
    ? Response.json({ id: 'viewer-id' })
    : new Response(null, { status: String(url).endsWith('/me/device') ? 204 : 200 }))
  try {
    await f.api.loadConnection()
    assert.equal(await f.api.request('/me/device', { method: 'PUT', body: '{}' }), undefined)
    assert.equal(await f.api.request('/me/empty'), undefined)
  } finally { f.restore() }
})

test('a preference write sends only the changed field and reads nothing first', async () => {
  const sent: { url: string; method?: string; body?: unknown }[] = []
  const f = await fixture(async (url, options) => {
    if (String(url).endsWith('/me/account')) return Response.json({ id: 'viewer-id' })
    sent.push({ url: String(url), method: options?.method, body: options?.body ? JSON.parse(String(options.body)) : undefined })
    return Response.json({ autoplay_next: false, autoplay_countdown_seconds: 10, auto_skip_intro: true })
  })
  try {
    await f.api.loadConnection()
    await f.api.setUserPreferences({ autoplay_next: false })
    assert.deepEqual(sent, [{ url: 'https://server.test/api/me/preferences', method: 'PUT', body: { autoplay_next: false } }])
  } finally { f.restore() }
})

test('search asks the one search endpoint and maps people to cast entries', async () => {
  const urls: string[] = []
  const f = await fixture(async (url) => {
    urls.push(String(url))
    return String(url).endsWith('/me/account')
      ? Response.json({ id: 'viewer-id' })
      : Response.json({ media: [{ id: 'film' }], artists: [], tracks: [], people: [{ id: 'p1', name: 'Bale' }] })
  })
  try {
    await f.api.loadConnection()
    const found = await f.api.searchLibrary('der & die')
    assert.deepEqual(found.media.map((item: { id: string }) => item.id), ['film'])
    assert.deepEqual(found.people, [{ person_id: 'p1', name: 'Bale', profile_url: undefined }])
    assert.equal(urls.at(-1), 'https://server.test/api/search?q=der%20%26%20die&limit=60')
  } finally { f.restore() }
})

test('a phone asks for artwork its pixel ratio covers, while the TV keeps its 1080p design widths', async (t) => {
  const tokenServer = async (url: string | URL | Request) => String(url).endsWith('/me/asset-token')
    ? Response.json({ token: 'asset-token', expires_at: new Date(Date.now() + 10 * 3600_000).toISOString() })
    : Response.json({ id: 'viewer-id' })
  const width = async (phone: boolean, pixelRatio: number, defaults?: Record<string, unknown>) => {
    Object.assign(globalThis, { connectionTestPhone: phone, connectionTestPixelRatio: pixelRatio })
    const f = await fixture(tokenServer as typeof fetch, defaults, defaults ? { 'matinee.deviceId': 'existing-device' } : STORED)
    try {
      if (defaults) defaults['matinee.connection'] = STORED['matinee.connection']
      await f.api.loadConnection()
      await f.api.ensureAssetToken()
      return new URL(f.api.assetUrl('/api/assets/poster.jpg', 160)).searchParams.get('w')
    } finally { f.restore() }
  }
  t.after(() => Object.assign(globalThis, { connectionTestPhone: undefined, connectionTestPixelRatio: undefined }))
  assert.equal(await width(false, 2), '160', 'Android TV draws two pixels per design dp at 1080p')
  assert.equal(await width(true, 2.625), '480', 'an Android phone needs 420 pixels for 160 points')
  assert.equal(await width(true, 3, {}), '480', 'an iPhone needs 480 pixels for 160 points, however the TV scale doubles on iOS')
  assert.equal(await width(true, 1.5), '240')
})

test('a phone or tablet build reports itself as one, while the TV build stays a TV', async (t) => {
  const sent: Record<string, unknown>[] = []
  const server = async (url: string | URL | Request, options?: RequestInit) => {
    if (String(url).endsWith('/me/device')) {
      sent.push(JSON.parse(String(options?.body)))
      return new Response(null, { status: 204 })
    }
    return Response.json({ id: 'viewer-id' })
  }
  const report = async (phone: boolean, form?: 'phone' | 'tablet', defaults?: Record<string, unknown>) => {
    Object.assign(globalThis, { connectionTestPhone: phone })
    const f = await fixture(server as typeof fetch, defaults, defaults ? { 'matinee.deviceId': 'existing-device' } : STORED)
    try {
      if (defaults) defaults['matinee.connection'] = STORED['matinee.connection']
      await f.api.loadConnection()
      if (form) f.api.setHandheldForm(form)
      await f.api.reportDeviceIdentity()
    } finally { f.restore() }
  }
  t.after(() => Object.assign(globalThis, { connectionTestPhone: undefined }))
  await report(false)
  await report(true)
  await report(true, 'tablet')
  await report(true, 'phone', {})
  await report(false, undefined, {})
  assert.deepEqual(sent.map((body) => [body.name, body.platform, body.form_factor]), [
    ['Android TV', 'Android TV', 'tv'],
    ['Android phone', 'Android', 'phone'],
    ['Android tablet', 'Android', 'tablet'],
    ['iPhone', 'iOS', 'phone'],
    ['Apple TV', 'tvOS', 'tv'],
  ])
})

test('on an iPhone the device token lives in the Keychain and the stored connection keeps none', async () => {
  const defaults: Record<string, unknown> = {}
  let keychain: string | null = null
  let failWrite = false
  const cleared: string[] = []
  const store = {
    write: async (connection: { deviceToken: string }) => {
      if (failWrite) throw new Error('keychain unavailable')
      keychain = connection.deviceToken
    },
    read: async () => keychain,
    clear: async () => { cleared.push('cleared'); keychain = null },
  }
  const device = { token: 'mtk_phone', id: 'row-1', user: { id: 'viewer-id', username: 'viewer' } }
  const first = await fixture((async () => Response.json({})) as typeof fetch, defaults, {})
  try {
    first.api.setSecureTokenStore(store)
    await first.api.saveDeviceConnection('https://server.test', device)
    assert.equal(keychain, 'mtk_phone')
    assert.equal(JSON.parse(defaults['matinee.connection'] as string).deviceToken, '', 'the user defaults never see the token')
  } finally { first.restore() }

  const restarted = await fixture((async () => Response.json({})) as typeof fetch, defaults, {})
  try {
    restarted.api.setSecureTokenStore(store)
    const connection = await restarted.api.loadConnection()
    assert.equal(connection?.deviceToken, 'mtk_phone', 'a restart reads the token back from the Keychain')
    await restarted.api.clearConnection()
    assert.deepEqual(cleared, ['cleared'])
    assert.equal(defaults['matinee.connection'], '')
  } finally { restarted.restore() }

  const lost = await fixture((async () => Response.json({})) as typeof fetch, defaults, {})
  try {
    lost.api.setSecureTokenStore(store)
    defaults['matinee.connection'] = JSON.stringify({ baseUrl: 'https://server.test', userId: 'viewer-id', username: 'viewer', deviceToken: '' })
    assert.equal(await lost.api.loadConnection(), null, 'a connection whose token is gone is no sign-in')
    failWrite = true
    await lost.api.saveDeviceConnection('https://server.test', device)
    assert.equal(JSON.parse(defaults['matinee.connection'] as string).deviceToken, 'mtk_phone', 'a Keychain that refuses the write keeps the sign-in the old way')
  } finally { lost.restore() }
})

test('an Android player takes the original file for another audio track, and an Apple player leaves that to the server', async () => {
  const bodies: Record<string, unknown>[] = []
  const fetcher = async (url: unknown, options?: RequestInit) => {
    if (String(url).endsWith('/me/account')) return Response.json({ id: 'viewer-id' })
    bodies.push(JSON.parse(String(options?.body)))
    return Response.json({ format: 'mp4', url: '/file' })
  }
  for (const defaults of [undefined, {}]) {
    const f = await fixture(fetcher as typeof fetch, defaults)
    try {
      await f.api.loadConnection()
      await f.api.startStream('file', { audioTrackIndex: 1 })
    } finally { f.restore() }
  }
  assert.deepEqual(bodies.map((body) => [body.audio_track_index, body.switches_audio]), [[1, true], [1, undefined]])
})
