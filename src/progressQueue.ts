// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Progress storage and transport bound to the originating connection

import AsyncStorage from '@react-native-async-storage/async-storage'
import { currentConnection, request, type Connection } from './api'
import { createProgressQueue, permanentRejection, progressScope, pruneQueue, type ProgressDocument, type QueuedProgress } from './progressQueueCore'

const KEY = 'matinee.progressQueue'

async function readDocument(): Promise<unknown> {
  const raw = await AsyncStorage.getItem(KEY)
  if (!raw) return null
  try { return JSON.parse(raw) } catch {
    await AsyncStorage.setItem(`${KEY}.corrupt`, raw)
    await AsyncStorage.removeItem(KEY)
    return null
  }
}

function createQueue() {
  return createProgressQueue({
    read: readDocument,
    write: (document) => AsyncStorage.setItem(KEY, JSON.stringify(document)),
  })
}

let queue = createQueue()

export async function queueProgress(entry: Omit<QueuedProgress, 'client_timestamp'>, connection: Connection | null): Promise<void> {
  const scope = connection && progressScope(connection.baseUrl, connection.userId)
  if (scope) await queue.enqueue(scope, entry)
}

export async function getQueuedProgress(mediaFileId: string): Promise<QueuedProgress | undefined> {
  const connection = currentConnection()
  const scope = connection && progressScope(connection.baseUrl, connection.userId)
  return scope ? queue.get(scope, mediaFileId) : undefined
}

function entriesOf(value: unknown): Record<string, QueuedProgress> {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...value as Record<string, QueuedProgress> } : {}
}

// Each entry keeps its account and its time, so it never replaces newer progress
export async function importQueuedProgress(legacy: unknown): Promise<number> {
  const source = legacy as Partial<ProgressDocument> | null
  if (source?.version !== 1 || !source.scopes || typeof source.scopes !== 'object') return 0
  const stored = await readDocument() as Partial<ProgressDocument> | null
  const document: ProgressDocument = { version: 1, scopes: {} }
  if (stored?.version === 1 && stored.scopes && typeof stored.scopes === 'object') {
    for (const [scope, entries] of Object.entries(stored.scopes)) document.scopes[scope] = entriesOf(entries)
  }
  let imported = 0
  const now = Date.now()
  for (const [scope, value] of Object.entries(source.scopes)) {
    const incoming = entriesOf(value)
    pruneQueue(incoming, now)
    const rows = document.scopes[scope] ??= {}
    for (const [id, entry] of Object.entries(incoming)) {
      if (rows[id] && rows[id].client_timestamp >= entry.client_timestamp) continue
      rows[id] = entry
      imported++
    }
    if (Object.keys(rows).length === 0) delete document.scopes[scope]
  }
  await AsyncStorage.setItem(KEY, JSON.stringify(document))
  queue = createQueue()
  return imported
}

export async function flushProgressQueue(): Promise<boolean> {
  const connection = currentConnection()
  const scope = connection && progressScope(connection.baseUrl, connection.userId)
  if (!connection || !scope) return true
  const checkConnection = () => {
    if (currentConnection() !== connection) throw new Error('connection changed during progress sync')
  }
  return queue.flush(scope, {
    async batch(entries) {
      checkConnection()
      try {
        await request('/playback/state/batch', { method: 'POST', body: JSON.stringify({ entries }) }, connection)
        return true
      } catch (error) {
        if (permanentRejection(error)) return false
        throw error
      }
    },
    async one(entry) {
      checkConnection()
      await request('/playback/state', { method: 'PUT', body: JSON.stringify(entry) }, connection)
    },
  })
}
