// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the sign-in page the TV serves to a phone

import assert from 'node:assert/strict'
import test from 'node:test'
import type { Connection, DevicePairing, KidsModeUnlock } from './api'
import { createSetupSession, type SetupAnswer, type SetupHost } from './setupSession.ts'

const connection: Connection = { userId: 'viewer', baseUrl: 'http://192.168.1.20:8096', deviceToken: 'mtk_x', username: 'viewer' }
const flush = () => new Promise((resolve) => setImmediate(resolve))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

const pairingFor = (baseUrl: string, at: number, code = 'ABCD-EFGH'): DevicePairing => ({
  baseUrl, deviceCode: 'secret', userCode: code, expiresAt: at + 120000, intervalMs: 1000,
})

function fixture(overrides: Partial<SetupHost> = {}) {
  let clock = 0
  const timers: { at: number; resolve: () => void }[] = []
  const calls = { resolve: [] as string[], start: [] as string[], polls: [] as AbortSignal[], polled: [] as string[], signIn: [] as unknown[][], entered: [] as Connection[], pins: [] as KidsModeUnlock[], busy: [] as boolean[] }
  const hostErrors: string[] = []
  const host: SetupHost = {
    servers: () => [{ name: 'Living room', address: 'http://192.168.1.20:8096', label: '192.168.1.20:8096' }],
    resolve: async (address) => {
      calls.resolve.push(address)
      if (address.includes('offline')) throw new Error('connect.error')
      return address
    },
    signIn: async (...args) => {
      calls.signIn.push(args.slice(0, 4))
      return connection
    },
    askPin: (unlock) => { calls.pins.push(unlock) },
    pinPending: () => false,
    fail: (error) => { hostErrors.push(error) },
    startPairing: async (baseUrl) => {
      calls.start.push(baseUrl)
      if (baseUrl.includes('offline')) throw new Error('connect.error')
      return pairingFor(baseUrl, clock, `CODE-${calls.start.length}`)
    },
    pollPairing: async (pairing, signal) => {
      calls.polls.push(signal)
      calls.polled.push(pairing.baseUrl)
      return null
    },
    enter: (value) => { calls.entered.push(value) },
    busy: (on) => { calls.busy.push(on) },
    text: (key) => key,
    wait: (ms, signal) => new Promise((resolve) => {
      if (signal.aborted) return resolve()
      timers.push({ at: clock + ms, resolve })
      signal.addEventListener('abort', () => resolve(), { once: true })
    }),
    now: () => clock,
    ...overrides,
  }
  const session = createSetupSession(host)
  const ask = async (body: unknown): Promise<SetupAnswer> => session.handle(JSON.stringify(body))
  const advance = async (ms: number) => {
    clock += ms
    for (const timer of timers.splice(0)) {
      if (timer.at <= clock) timer.resolve()
      else timers.push(timer)
    }
    await flush()
  }
  return { session, calls, ask, advance, hostErrors }
}

test('every server gets the sign-in form on the page, with HTTPS or without, and the page starts no code', async () => {
  for (const address of ['https://media.example.com', 'http://192.168.1.20:8096']) {
    const f = fixture()
    const answer = await f.ask({ action: 'server', address: ` ${address} ` })
    assert.deepEqual([answer.status, answer.body.step, answer.body.server, answer.body.link], [200, 'credentials', address, undefined], address)
    assert.deepEqual([f.calls.resolve, f.calls.start], [[address], []], address)
    const done = await f.ask({ action: 'credentials', username: 'viewer', password: 'secret' })
    assert.deepEqual([done.status, done.body.step, f.calls.entered], [200, 'done', [connection]], address)
  }
})

test('a server the TV cannot reach answers with the text of the TV on the server step and starts nothing', async () => {
  const f = fixture()
  const answer = await f.ask({ action: 'server', address: 'http://offline.local' })
  assert.deepEqual([answer.status, answer.body.step, answer.body.error], [422, 'server', 'connect.error'])
  assert.deepEqual([f.calls.start, f.calls.signIn], [[], []])
  assert.equal((await f.ask({ action: 'server', address: '  ' })).status, 422)
  assert.equal((await f.ask({ action: 'credentials', username: 'viewer', password: 'secret' })).status, 409, 'no form without a checked server')
})

test('the password outcomes answer the page as the TV would show them', async () => {
  const outcomes: unknown[] = [{ twoFactorRequired: true }, new Error('errors.invalidAuthCode'), connection]
  const f = fixture({
    signIn: async (...args) => {
      f.calls.signIn.push(args.slice(0, 4))
      const next = outcomes.shift()
      if (next instanceof Error) throw next
      return next as Connection
    },
  })
  await f.ask({ action: 'server', address: 'http://192.168.1.20:8096' })
  const code = await f.ask({ action: 'credentials', username: ' viewer ', password: 'secret' })
  assert.deepEqual([code.status, code.body.step, code.body.code], [200, 'credentials', true])
  const wrong = await f.ask({ action: 'credentials', username: 'viewer', password: 'secret', code: '000000' })
  assert.deepEqual([wrong.status, wrong.body.step, wrong.body.code, wrong.body.error], [422, 'credentials', true, 'errors.invalidAuthCode'])
  const done = await f.ask({ action: 'credentials', username: 'viewer', password: 'secret', code: ' 123456 ' })
  assert.deepEqual([done.status, done.body.step], [200, 'done'])
  assert.deepEqual(f.calls.signIn, [
    ['http://192.168.1.20:8096', 'viewer', 'secret', undefined],
    ['http://192.168.1.20:8096', 'viewer', 'secret', '000000'],
    ['http://192.168.1.20:8096', 'viewer', 'secret', '123456'],
  ])
  assert.deepEqual(f.calls.entered, [connection])
  assert.equal((await f.ask({ action: 'credentials', username: 'viewer', password: 'secret' })).status, 409, 'a signed-in TV takes no second sign-in')
  assert.deepEqual(f.calls.busy, [true, false, true, false, true, false])
})

test('a TV in Kids mode hands the PIN to the TV and the page waits until the dialog closes', async () => {
  const unlock: KidsModeUnlock = { kidsPinRequired: true, unlock: async () => connection, cancel: () => {} }
  const f = fixture({ signIn: async () => unlock })
  await f.ask({ action: 'server', address: 'http://192.168.1.20:8096' })
  const answer = await f.ask({ action: 'credentials', username: 'viewer', password: 'secret' })
  assert.equal(answer.body.step, 'tv')
  assert.deepEqual(f.calls.pins, [unlock])
  assert.equal((await f.ask({ action: 'credentials', username: 'viewer', password: 'secret' })).status, 409)
  assert.equal((await f.ask({ action: 'back' })).status, 409)
  assert.equal((await f.ask({ action: 'app', server: 'https://media.example.com' })).status, 409)
  f.session.pinClosed()
  assert.equal((await f.ask({ action: 'state' })).body.step, 'credentials')
})

test('a second phone or a repeated submit cannot start a second sign-in, and neither can the remote or the app meanwhile', async () => {
  const running = deferred<Connection>()
  const f = fixture({
    signIn: async (...args) => {
      f.calls.signIn.push(args.slice(0, 4))
      return running.promise
    },
  })
  await f.ask({ action: 'server', address: 'http://192.168.1.20:8096' })
  const first = f.ask({ action: 'credentials', username: 'viewer', password: 'secret' })
  await flush()
  const again = await f.ask({ action: 'credentials', username: 'viewer', password: 'secret' })
  assert.deepEqual([again.status, again.body.error], [409, 'tv.setupBusy'])
  assert.equal((await f.ask({ action: 'server', address: 'http://other.local' })).status, 409)
  const app = await f.ask({ action: 'app', server: 'https://media.example.com' })
  assert.deepEqual([app.status, app.body.error, app.body.code], [409, 'tv.setupBusy', undefined])
  assert.equal(f.session.begin(), false, 'the remote waits as well')
  running.resolve(connection)
  assert.equal((await first).body.step, 'done')
  assert.equal(f.calls.signIn.length, 1)
  assert.deepEqual([f.calls.entered, f.calls.start], [[connection], []])
})

test('a sign-in that is cancelled when the TV leaves the screen never enters, and its PIN step is closed', async () => {
  const late = deferred<KidsModeUnlock>()
  let cancelled = 0
  let seen: AbortSignal | undefined
  const f = fixture({
    signIn: async (_url, _user, _pass, _code, signal) => {
      seen = signal
      return late.promise
    },
  })
  await f.ask({ action: 'server', address: 'http://192.168.1.20:8096' })
  const pending = f.ask({ action: 'credentials', username: 'viewer', password: 'secret' })
  await flush()
  f.session.reset()
  assert.equal(seen?.aborted, true)
  late.resolve({ kidsPinRequired: true, unlock: async () => connection, cancel: () => { cancelled++ } })
  const answer = await pending
  assert.deepEqual([answer.status, answer.body.step], [200, 'server'])
  assert.deepEqual([f.calls.pins, f.calls.entered, cancelled], [[], [], 1])
  assert.equal(f.session.begin(), true, 'the lock is free again')
})

test('adding a profile uses only the active server for the page, the app and the remote', async () => {
  const f = fixture({ fixedServer: 'https://media.example.com' })
  const first = await f.ask({ action: 'state' })
  assert.equal(first.body.servers, undefined)
  const chosen = await f.ask({ action: 'server', address: 'https://elsewhere.local' })
  assert.deepEqual([chosen.body.step, chosen.body.server], ['credentials', 'https://media.example.com'])
  await f.ask({ action: 'app', server: 'https://elsewhere.local' })
  assert.deepEqual([f.calls.resolve, f.calls.start], [['https://media.example.com'], ['https://media.example.com']])
  assert.equal((await f.ask({ action: 'back' })).status, 409)
})

test('the app that scanned the code gets the public code and never the secret, and its approval enters the TV', async () => {
  let approved = false
  const f = fixture({
    pollPairing: async (_pairing, signal) => {
      f.calls.polls.push(signal)
      return approved ? connection : null
    },
  })
  const before = await f.ask({ action: 'state' })
  const handed = await f.ask({ action: 'app', server: ' https://media.example.com ' })
  assert.deepEqual([handed.status, handed.body.code, handed.body.step], [200, 'CODE-1', 'server'])
  assert.doesNotMatch(JSON.stringify(handed), /secret/)
  assert.deepEqual(f.calls.start, ['https://media.example.com'])
  assert.equal((await f.ask({ action: 'state' })).body.code, undefined, 'a page never sees the code')
  const waiting = f.ask({ action: 'state', seen: before.body.version })
  await f.advance(1000)
  assert.deepEqual([f.calls.polls.length, f.calls.entered], [1, []])
  approved = true
  await f.advance(1000)
  assert.deepEqual(f.calls.entered, [connection])
  assert.equal((await waiting).body.step, 'done')
  assert.equal((await f.ask({ action: 'app', server: 'https://media.example.com' })).status, 409, 'a signed-in TV hands out no second code')
})

test('a hand-over needs a server and reports one the TV cannot reach to the app', async () => {
  const f = fixture()
  const empty = await f.ask({ action: 'app', server: '  ' })
  assert.deepEqual([empty.status, empty.body.code], [422, undefined])
  const offline = await f.ask({ action: 'app', server: 'https://offline.example.com' })
  assert.deepEqual([offline.status, offline.body.error, offline.body.code], [422, 'connect.error', undefined])
  await f.advance(5000)
  assert.deepEqual(f.calls.polls, [])
})

test('a late start cannot hand out a code once a newer scan has taken over', async () => {
  const slow = deferred<DevicePairing>()
  const f = fixture({ startPairing: async (address) => address.includes('first') ? slow.promise : pairingFor(address, 0, 'NEWER') })
  const first = f.ask({ action: 'app', server: 'https://first.local' })
  await flush()
  const second = await f.ask({ action: 'app', server: 'https://second.local' })
  slow.resolve(pairingFor('https://first.local', 0, 'STALE'))
  const stale = await first
  assert.deepEqual([stale.status, stale.body.code, second.body.code], [409, undefined, 'NEWER'])
  await f.advance(1000)
  assert.deepEqual(f.calls.polled, ['https://second.local'])
  f.session.reset()
  await f.advance(5000)
  assert.equal(f.calls.polls.length, 1)
})

test('a sign-in with the remote holds the page and the app off until it ends, and ends a hand-over that still waits', async () => {
  const f = fixture()
  assert.equal(f.session.begin(), true)
  assert.equal(f.session.begin(), false)
  assert.equal((await f.ask({ action: 'server', address: 'https://media.example.com' })).status, 409)
  assert.equal((await f.ask({ action: 'app', server: 'https://media.example.com' })).status, 409)
  f.session.end()
  assert.equal((await f.ask({ action: 'app', server: 'https://media.example.com' })).body.code, 'CODE-1')
  await f.advance(1000)
  const signal = f.calls.polls[0]
  assert.equal(f.session.begin(), true)
  assert.equal(signal.aborted, true)
  f.session.end()
  await f.advance(30000)
  assert.equal(f.calls.polls.length, 1)
})

test('a hand-over nobody approves stops asking the server after a minute and shows nothing on the TV', async () => {
  const f = fixture()
  await f.ask({ action: 'app', server: 'https://media.example.com' })
  for (let second = 0; second < 60; second++) await f.advance(1000)
  const asked = f.calls.polls.length
  assert.ok(asked > 50 && asked <= 60, `${asked} polls in the first minute`)
  for (let second = 0; second < 30; second++) await f.advance(1000)
  assert.equal(f.calls.polls.length, asked)
  assert.deepEqual([f.hostErrors, (await f.ask({ action: 'state' })).body.error], [[], undefined])
})

for (const [refusal, polls, shown] of [[429, 2, []], [403, 1, ['tv.connectFailed']]] as const) {
  test(`a hand-over poll refused with ${refusal} ${refusal === 429 ? 'is tried again' : 'ends and shows on the TV'}`, async () => {
    const f = fixture({
      pollPairing: async (_pairing, signal) => {
        f.calls.polls.push(signal)
        throw Object.assign(new Error('refused'), { status: refusal })
      },
    })
    await f.ask({ action: 'app', server: 'https://media.example.com' })
    await f.advance(1000)
    await f.advance(1000)
    assert.deepEqual([f.calls.polls.length, f.hostErrors], [polls, [...shown]])
  })
}

test('a page that already has the newest state waits for the next change and no longer than 20 seconds', async () => {
  const f = fixture()
  const first = await f.ask({ action: 'state' })
  let settled = false
  const waiting = f.ask({ action: 'state', seen: first.body.version }).then((answer) => { settled = true; return answer })
  await flush()
  assert.equal(settled, false)
  f.session.serversChanged()
  assert.ok(((await waiting).body.version as number) > (first.body.version as number))
  const stale = f.ask({ action: 'state', seen: (await f.ask({ action: 'state' })).body.version })
  await f.advance(20000)
  assert.equal((await stale).status, 200)
})

test('malformed requests are refused before anything runs, and no answer ever carries the password', async () => {
  const f = fixture()
  const answers: SetupAnswer[] = []
  for (const body of ['not json', 'null', '"text"', JSON.stringify({ action: 'nope' }), JSON.stringify({ action: 'server', address: 7 }),
    JSON.stringify({ action: 'server', address: 'x'.repeat(2049) }), JSON.stringify({ action: 'app' }), JSON.stringify({ action: 'app', server: 'x'.repeat(2049) }),
    JSON.stringify({ action: 'credentials', username: 'viewer', password: 'p'.repeat(1025) })]) {
    answers.push(await f.session.handle(body))
  }
  assert.deepEqual(answers.map((answer) => answer.status), [400, 400, 400, 400, 400, 400, 400, 400, 400])
  assert.deepEqual([f.calls.resolve, f.calls.start], [[], []])
  await f.ask({ action: 'server', address: 'http://192.168.1.20:8096' })
  answers.push(await f.ask({ action: 'credentials', username: 'viewer', password: 'hunter2-secret' }))
  answers.push(await f.ask({ action: 'state' }))
  assert.ok(answers.every((answer) => !JSON.stringify(answer).includes('hunter2-secret')))
})

test('a closed session answers nothing but 503 and lets no sign-in begin', async () => {
  const f = fixture()
  f.session.close()
  assert.equal((await f.ask({ action: 'state' })).status, 503)
  assert.equal((await f.ask({ action: 'app', server: 'https://media.example.com' })).status, 503)
  assert.equal(f.session.begin(), false)
})
