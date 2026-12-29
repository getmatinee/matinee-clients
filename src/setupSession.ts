// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The steps of the phone setup page as one state on the TV that every open page mirrors, with one sign-in at a time across the phone and the remote

import type { Connection, DevicePairing, KidsModeUnlock } from './api'

interface SetupChoice {
  name: string
  address: string
  label: string
}

type SetupStep = 'server' | 'credentials' | 'tv' | 'done'

export interface SetupAnswer {
  status: number
  body: Record<string, unknown>
}

// fixedServer is the server of the active profile when one is added beside it. wait resolves after ms or as soon as signal aborts
export interface SetupHost {
  fixedServer?: string
  servers: () => SetupChoice[]
  resolve: (address: string, signal: AbortSignal) => Promise<string>
  startPairing: (baseUrl: string, signal: AbortSignal) => Promise<DevicePairing>
  pollPairing: (pairing: DevicePairing, signal: AbortSignal) => Promise<Connection | null>
  signIn: (
    baseUrl: string,
    username: string,
    password: string,
    code: string | undefined,
    signal: AbortSignal,
  ) => Promise<Connection | { twoFactorRequired: true } | KidsModeUnlock>
  pinPending: () => boolean
  fail: (error: string) => void
  enter: (connection: Connection) => void
  askPin: (unlock: KidsModeUnlock) => void
  busy: (on: boolean) => void
  text: (key: string) => string
  wait: (ms: number, signal: AbortSignal) => Promise<void>
  now: () => number
}

export interface SetupSession {
  handle: (body: string) => Promise<SetupAnswer>
  begin: () => boolean
  end: () => void
  finish: () => void
  reopen: (error: string) => void
  pinClosed: () => void
  serversChanged: () => void
  reset: () => void
  close: () => void
}

// Below the 30 seconds after which the TV answers a request itself with 504
const LONG_POLL_MS = 20000
// The app approves within seconds of its scan, so the TV stops asking long before the code itself expires
const HANDOVER_MS = 60000
const LIMITS = { address: 2048, username: 256, password: 1024, code: 16 }

interface State {
  step: SetupStep
  server: string
  code: boolean
  error: string
}

const FIRST: State = { step: 'server', server: '', code: false, error: '' }

function field(value: unknown, limit: number): string | null {
  return typeof value === 'string' && value.length <= limit ? value : null
}

export function createSetupSession(host: SetupHost): SetupSession {
  const fixed = host.fixedServer || undefined
  let state: State = FIRST
  let version = 1
  let closed = false
  let signingIn = false
  let check: AbortController | null = null
  let handover: AbortController | null = null
  let signIn: AbortController | null = null
  const waiters = new Set<() => void>()

  const set = (next: Partial<State>) => {
    state = { ...state, error: '', ...next }
    version += 1
    for (const wake of [...waiters]) wake()
  }

  const view = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    version,
    step: state.step,
    fixed: fixed !== undefined,
    ...(state.step === 'server' && fixed === undefined ? { servers: host.servers() } : {}),
    ...(state.server || fixed ? { server: state.server || fixed } : {}),
    ...(state.step === 'credentials' && state.code ? { code: true } : {}),
    ...(state.error ? { error: state.error } : {}),
    ...extra,
  })
  const answer = (status = 200, error?: unknown): SetupAnswer => {
    if (error === undefined) return { status, body: view() }
    const message = error instanceof Error && error.message ? error.message : typeof error === 'string' && error ? error : host.text('tv.connectFailed')
    return { status, body: view({ error: message }) }
  }
  const busyAnswer = () => answer(409, host.text('tv.setupBusy'))

  const stopCheck = () => {
    check?.abort()
    check = null
  }
  const stopHandover = () => {
    handover?.abort()
    handover = null
  }

  const changed = () => new Promise<void>((resolve) => {
    const timer = new AbortController()
    const wake = () => {
      waiters.delete(wake)
      timer.abort()
      resolve()
    }
    waiters.add(wake)
    host.wait(LONG_POLL_MS, timer.signal).then(wake, wake)
  })

  const enterWith = (connection: Connection) => {
    finish()
    host.enter(connection)
  }

  // Codes nobody approves in time lapse without a word, while one the server refuses shows on the TV
  const runHandover = (current: DevicePairing) => {
    const controller = new AbortController()
    handover = controller
    const { signal } = controller
    const deadline = Math.min(current.expiresAt, host.now() + HANDOVER_MS)
    void (async () => {
      while (!signal.aborted && host.now() < deadline) {
        await host.wait(Math.min(current.intervalMs, Math.max(0, deadline - host.now())), signal)
        if (signal.aborted) return
        try {
          const connected = await host.pollPairing(current, signal)
          if (signal.aborted) return
          if (connected) {
            handover = null
            enterWith(connected)
            return
          }
        } catch (error) {
          if (signal.aborted) return
          const { status } = (error ?? {}) as { status?: unknown }
          if (typeof status !== 'number' || status < 400 || status >= 500 || status === 429) continue
          handover = null
          host.fail(host.text('tv.connectFailed'))
          return
        }
      }
      if (handover === controller) handover = null
    })()
  }

  const refused = (address: string): SetupAnswer | null => {
    if (closed || state.step === 'done' || state.step === 'tv') return answer(409)
    if (signingIn || host.pinPending()) return busyAnswer()
    if (fixed === undefined && !address.trim()) return answer(422, host.text('connect.error'))
    return null
  }

  // Choosing again aborts this check, which then answers with the state as it stands instead of its own outcome
  const chooseServer = async (address: string): Promise<SetupAnswer> => {
    const no = refused(address)
    if (no) return no
    stopCheck()
    stopHandover()
    const controller = new AbortController()
    check = controller
    const { signal } = controller
    try {
      const baseUrl = await host.resolve(fixed ?? address.trim(), signal)
      if (signal.aborted) return answer()
      check = null
      set({ step: 'credentials', server: baseUrl, code: false })
      return answer()
    } catch (error) {
      if (signal.aborted) return answer()
      check = null
      set({ ...FIRST })
      return answer(422, error)
    }
  }

  // The app that scanned the QR code approves the answered code with its own account, and the secret half of it never leaves the TV
  const handOver = async (address: string): Promise<SetupAnswer> => {
    const no = refused(address)
    if (no) return no
    stopCheck()
    stopHandover()
    const controller = new AbortController()
    check = controller
    const { signal } = controller
    try {
      const started = await host.startPairing(fixed ?? address.trim(), signal)
      if (signal.aborted) return busyAnswer()
      check = null
      runHandover(started)
      return { status: 200, body: view({ code: started.userCode }) }
    } catch (error) {
      if (signal.aborted) return busyAnswer()
      check = null
      return answer(422, error)
    }
  }

  const credentials = async (username: string, password: string, code: string | undefined): Promise<SetupAnswer> => {
    if (state.step !== 'credentials') return answer(409)
    if (!begin()) return busyAnswer()
    const controller = new AbortController()
    signIn = controller
    const { signal } = controller
    try {
      const result = await host.signIn(state.server, username, password, code, signal)
      if (signal.aborted) {
        if ('kidsPinRequired' in result) result.cancel()
        return answer()
      }
      if ('twoFactorRequired' in result) {
        set({ step: 'credentials', code: true })
        return answer()
      }
      if ('kidsPinRequired' in result) {
        set({ step: 'tv' })
        host.askPin(result)
        return answer()
      }
      enterWith(result)
      return answer()
    } catch (error) {
      if (signal.aborted) return answer()
      return answer(422, error)
    } finally {
      if (signIn === controller) signIn = null
      end()
    }
  }

  const back = (): SetupAnswer => {
    if (fixed !== undefined || state.step === 'done' || state.step === 'tv') return answer(409)
    if (signingIn || host.pinPending()) return busyAnswer()
    reset()
    return answer()
  }

  const current = async (seen: unknown): Promise<SetupAnswer> => {
    if (seen === version && !closed) await changed()
    return answer()
  }

  async function handle(raw: string): Promise<SetupAnswer> {
    let request: Record<string, unknown>
    try {
      request = JSON.parse(raw)
    } catch {
      return { status: 400, body: {} }
    }
    if (request === null || typeof request !== 'object') return { status: 400, body: {} }
    if (closed) return { status: 503, body: {} }
    if (request.action === 'state') return current(request.seen)
    if (request.action === 'back') return back()
    if (request.action === 'server') {
      const address = field(request.address, LIMITS.address)
      return address === null ? { status: 400, body: {} } : chooseServer(address)
    }
    if (request.action === 'app') {
      const address = field(request.server, LIMITS.address)
      return address === null ? { status: 400, body: {} } : handOver(address)
    }
    if (request.action === 'credentials') {
      const username = field(request.username, LIMITS.username)?.trim()
      const password = field(request.password, LIMITS.password)
      const code = request.code === undefined ? '' : field(request.code, LIMITS.code)?.trim()
      if (!username || !password || code === undefined) return { status: 400, body: {} }
      return credentials(username, password, code || undefined)
    }
    return { status: 400, body: {} }
  }

  // Any sign-in, from the page or with the remote, holds the TV until end, and a hand-over that is still waiting gives way to it
  function begin(): boolean {
    if (signingIn || closed || state.step === 'done') return false
    signingIn = true
    stopCheck()
    stopHandover()
    host.busy(true)
    return true
  }

  function end() {
    if (!signingIn) return
    signingIn = false
    host.busy(false)
  }

  function finish() {
    stopCheck()
    stopHandover()
    if (state.step !== 'done') set({ step: 'done', code: false })
  }

  function reopen(error: string) {
    if (state.step !== 'done') return
    set(state.server ? { step: 'credentials', error } : { ...FIRST, error })
  }

  function pinClosed() {
    if (state.step === 'tv') set({ step: 'credentials' })
  }

  function serversChanged() {
    if (state.step === 'server' && fixed === undefined) set({})
  }

  // Pages that wait for a change get the state at once, so their answer still goes out before the setup page stops
  function reset() {
    stopCheck()
    stopHandover()
    signIn?.abort()
    if (state.step !== 'done') set({ ...FIRST })
    for (const wake of [...waiters]) wake()
  }

  function close() {
    closed = true
    reset()
  }

  return { handle, begin, end, finish, reopen, pinClosed, serversChanged, reset, close }
}
