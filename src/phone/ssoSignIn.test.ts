// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Covers which links count as the return of a provider sign-in and how the challenge joins the start address

import assert from 'node:assert/strict'
import test from 'node:test'

const here = (path: string) => new URL(path, import.meta.url).href
let listener: ((event: { url: string }) => void) | null = null
let opened: string[] = []
let openFails = false

test.mock.module('react-native', {
  exports: {
    Linking: {
      addEventListener: (_: string, fn: (event: { url: string }) => void) => {
        listener = fn
        return { remove: () => { listener = null } }
      },
      openURL: async (url: string) => {
        if (openFails) throw new Error('no browser')
        opened.push(url)
      },
    },
  },
})
const stored = new Map<string, string>()
test.mock.module('@react-native-async-storage/async-storage', {
  exports: {
    default: {
      getItem: async (key: string) => stored.get(key) ?? null,
      setItem: async (key: string, value: string) => { stored.set(key, value) },
      removeItem: async (key: string) => { stored.delete(key) },
    },
  },
})
test.mock.module(here('../../modules/phone-system/index.ts'), {
  exports: { default: { signInSecret: async () => ({ verifier: 'secret-1', challenge: 'challenge-1' }) } },
})

const { ticketFromLink, providerSignInLost, providerStartUrl, startProviderSignIn } = await import('./ssoSignIn.ts')

test('only the matinee sso link with a ticket counts as a provider return', () => {
  const cases: [string, string | null][] = [
    ['matinee://sso?ticket=abc', 'abc'],
    ['matinee://sso/?ticket=a%2Bb', 'a+b'],
    ['matinee://sso?ticket=', null],
    ['matinee://sso', null],
    ['matinee://pair?code=ABCD&ticket=abc', null],
    ['https://server.test/login?sso_ticket=abc', null],
  ]
  for (const [url, want] of cases) assert.equal(ticketFromLink(url), want, url)
})

test('the challenge joins a start address with or without a query', () => {
  assert.equal(providerStartUrl('https://s.test/callback?start=1', 'c-1'), 'https://s.test/callback?start=1&app_challenge=c-1')
  assert.equal(providerStartUrl('https://s.test/callback', 'c-1'), 'https://s.test/callback?app_challenge=c-1')
})

test('the return carries the verifier of the secret that started the sign-in and is reported once', async () => {
  opened = []
  const returns: unknown[] = []
  await startProviderSignIn('https://s.test/callback?start=1', (result) => returns.push(result))
  assert.deepEqual(opened, ['https://s.test/callback?start=1&app_challenge=challenge-1'])
  listener?.({ url: 'matinee://pair?code=ABCD' })
  assert.deepEqual(returns, [])
  listener?.({ url: 'matinee://sso?ticket=ticket-1' })
  assert.deepEqual(returns, [{ ticket: 'ticket-1', verifier: 'secret-1' }])
  assert.equal(listener, null)
})

test('a browser that does not open leaves no listener behind', async () => {
  openFails = true
  await assert.rejects(startProviderSignIn('https://s.test/callback', () => {}))
  assert.equal(listener, null)
  openFails = false
})

test('a return that finds the app started anew is reported once, and any other start is not', async () => {
  const back = 'matinee://sso?ticket=ticket-1'
  assert.equal(await providerSignInLost(back), false, 'no sign-in was under way')
  const stop = await startProviderSignIn('https://s.test/callback', () => {})
  assert.equal(await providerSignInLost(null), false)
  assert.equal(await providerSignInLost('matinee://downloads'), false)
  assert.equal(await providerSignInLost(back), true)
  assert.equal(await providerSignInLost(back), false, 'Android repeats the link when the app reopens from its recent apps')
  stop()
  await startProviderSignIn('https://s.test/callback', () => {})
  listener?.({ url: back })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(await providerSignInLost(back), false, 'a sign-in that came back to the running app is over')
})
