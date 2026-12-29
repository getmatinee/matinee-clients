// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tracks whether the paired server is reachable, probing /health while offline and flushing the queue on recovery

import { currentConnection, loadConnection, setNoAnswerListener } from './api'
import { readResponse } from './http'
import { flushProgressQueue } from './progressQueue'

const PROBE_INTERVAL = 20000
const PROBE_TIMEOUT = 4000

let online = true
let probing = false
let checks = 0
let probeTimer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()
const changeListeners = new Set<(online: boolean) => void>()

export function onServerRecovered(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Reports both directions, while onServerRecovered only reports the way back
export function onConnectivityChange(listener: (online: boolean) => void): () => void {
  changeListeners.add(listener)
  return () => {
    changeListeners.delete(listener)
  }
}

export function isServerOnline(): boolean {
  return online
}

function setOnline(value: boolean): void {
  if (online === value) return
  online = value
  for (const listener of changeListeners) listener(value)
}

// Captive portals answer plain http with a page of their own and status 200, so only a JSON body whose status reads ok counts
async function serverReachable(): Promise<boolean> {
  const conn = currentConnection()
  if (!conn) return false
  try {
    const response = await readResponse(`${conn.baseUrl}/api/health`, {}, PROBE_TIMEOUT)
    return response.ok && (JSON.parse(response.body) as { status?: unknown } | null)?.status === 'ok'
  } catch {
    return false
  }
}

async function handleReachable(): Promise<void> {
  await loadConnection()
  const wasOffline = !online
  setOnline(true)
  if (probeTimer) {
    clearInterval(probeTimer)
    probeTimer = null
  }
  await flushProgressQueue().catch(() => false)
  if (!wasOffline) return
  for (const listener of listeners) listener()
}

async function probe(): Promise<void> {
  if (probing) return
  probing = true
  try {
    if (await serverReachable()) await handleReachable()
  } finally {
    probing = false
  }
}

export function markServerUnreachable(): void {
  setOnline(false)
  if (!probeTimer) probeTimer = setInterval(() => void probe(), PROBE_INTERVAL)
}

// Only the newest check decides, because one that began before a network change can answer after the check that followed it
export async function checkServer(): Promise<void> {
  if (!currentConnection()) return
  const check = ++checks
  const reachable = await serverReachable()
  if (check !== checks) return
  if (reachable) await handleReachable()
  else markServerUnreachable()
}


let verifying = false

// Requests that got no answer are the moment to find out whether the server is gone, and one probe answers a burst of them
setNoAnswerListener(() => {
  if (verifying || !online) return
  verifying = true
  void checkServer().finally(() => { verifying = false })
})
