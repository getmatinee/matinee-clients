// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps local queue failures separate from server reachability

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

let queueFails = true
Object.assign(globalThis, { connectivityTestFlush: async () => {
  if (queueFails) throw new Error('local storage unavailable')
  return true
} })
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/connectivity.ts')) {
      if (specifier === './api') return { url: 'data:text/javascript,export const currentConnection=()=>({baseUrl:"https://server.test"});export const loadConnection=async()=>null;export const setNoAnswerListener=(listener)=>{globalThis.connectivityNoAnswer=listener}', shortCircuit: true }
      if (specifier === './progressQueue') return { url: 'data:text/javascript,export const flushProgressQueue=globalThis.connectivityTestFlush', shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { onServerRecovered, onConnectivityChange, isServerOnline, markServerUnreachable, checkServer } = await import('./connectivity.ts')
hooks.deregister()

test('a healthy server recovers even when its local progress queue cannot flush', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => Response.json({ status: 'ok' })
  let recovered = 0
  const unsubscribe = onServerRecovered(() => { recovered++ })
  try {
    markServerUnreachable()
    await checkServer()
    assert.equal(recovered, 1)
  } finally {
    queueFails = false
    await checkServer()
    unsubscribe()
    globalThis.fetch = originalFetch
  }
})

test('offline mode hears both directions once each, while recovery listeners hear only the way back', async () => {
  const originalFetch = globalThis.fetch
  let healthy = false
  globalThis.fetch = async () => (healthy ? Response.json({ status: 'ok' }) : new Response('down', { status: 502 }))
  const changes: boolean[] = []
  let recovered = 0
  const unsubscribe = onConnectivityChange((online) => changes.push(online))
  const unsubscribeRecovered = onServerRecovered(() => { recovered++ })
  try {
    await checkServer()
    await checkServer()
    assert.equal(isServerOnline(), false)
    healthy = true
    await checkServer()
    await checkServer()
    assert.equal(isServerOnline(), true)
    assert.deepEqual(changes, [false, true])
    assert.equal(recovered, 1)
  } finally {
    unsubscribe()
    unsubscribeRecovered()
    globalThis.fetch = originalFetch
  }
})

test('the newest check decides when an older one answers after it', async () => {
  const originalFetch = globalThis.fetch
  let answerFirst!: (response: Response) => void
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    if (calls === 1) return new Promise<Response>((resolve) => { answerFirst = resolve })
    return Response.json({ status: 'ok' })
  }
  try {
    const beforeTheSwitch = checkServer()
    await checkServer()
    assert.equal(isServerOnline(), true)
    answerFirst(new Response('down', { status: 502 }))
    await beforeTheSwitch
    assert.equal(isServerOnline(), true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('requests the server did not answer switch to offline with one check for the whole burst', async () => {
  const originalFetch = globalThis.fetch
  let probes = 0
  globalThis.fetch = async () => { probes++; return new Response('down', { status: 502 }) }
  const noAnswer = (globalThis as unknown as { connectivityNoAnswer: () => void }).connectivityNoAnswer
  try {
    assert.equal(isServerOnline(), true)
    noAnswer()
    noAnswer()
    noAnswer()
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(isServerOnline(), false)
    assert.equal(probes, 1)
  } finally {
    globalThis.fetch = async () => Response.json({ status: 'ok' })
    await checkServer()
    globalThis.fetch = originalFetch
  }
})

test('only the server health answer counts as reachable, never a captive portal page that also says 200', async () => {
  const originalFetch = globalThis.fetch
  let answer = () => new Response('<html><body>Sign in to the hotel wifi</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } })
  globalThis.fetch = async () => answer()
  try {
    await checkServer()
    assert.equal(isServerOnline(), false, 'an HTML page is not the server')
    answer = () => Response.json({ status: 'degraded' })
    await checkServer()
    assert.equal(isServerOnline(), false, 'a JSON answer without status ok is not the server either')
    answer = () => Response.json({ status: 'ok' })
    await checkServer()
    assert.equal(isServerOnline(), true)
  } finally {
    globalThis.fetch = originalFetch
  }
})
