// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Last known position of each downloaded file per account, where offline playback resumes

import { createSerialWriter } from '../progressQueueCore'

// at is epoch milliseconds of the playback the state describes
export interface RememberedState {
  current_time_seconds: number
  watched: boolean
  at: number
}

export interface ProgressMemoryDocument {
  version: 1
  scopes: Record<string, Record<string, RememberedState>>
}

export function createProgressMemory(storage: {
  read: () => Promise<unknown>
  write: (document: ProgressMemoryDocument) => Promise<void>
}) {
  let document: ProgressMemoryDocument | null = null
  let loading: Promise<ProgressMemoryDocument> | null = null
  const write = createSerialWriter(storage.write)

  async function load(): Promise<ProgressMemoryDocument> {
    if (document) return document
    if (!loading) {
      loading = storage.read().then((value) => {
        const stored = value as Partial<ProgressMemoryDocument> | null
        const scopes = stored?.version === 1 && stored.scopes && typeof stored.scopes === 'object' ? stored.scopes : {}
        document = { version: 1, scopes: {} }
        for (const [scope, states] of Object.entries(scopes)) {
          if (states && typeof states === 'object' && !Array.isArray(states)) document.scopes[scope] = { ...states }
        }
        return document
      }).catch((error) => { loading = null; throw error })
    }
    return loading
  }

  function persist(doc: ProgressMemoryDocument): Promise<void> {
    return write(JSON.parse(JSON.stringify(doc)) as ProgressMemoryDocument)
  }

  return {
    async remember(scope: string, incoming: Record<string, RememberedState>): Promise<void> {
      const doc = await load()
      const states = doc.scopes[scope] ??= {}
      let changed = false
      for (const [fileId, state] of Object.entries(incoming)) {
        if ((states[fileId]?.at ?? -1) > state.at) continue
        states[fileId] = { current_time_seconds: state.current_time_seconds, watched: state.watched, at: state.at }
        changed = true
      }
      if (changed) await persist(doc)
    },
    async recall(scope: string, fileId: string): Promise<RememberedState | undefined> {
      return (await load()).scopes[scope]?.[fileId]
    },
    // Ids maps old media file ids to new ones, and the newer state wins when both have one
    async rename(scope: string, ids: Record<string, string>): Promise<void> {
      const doc = await load()
      const states = doc.scopes[scope]
      const known = Object.entries(ids).filter(([from]) => states && from in states)
      if (!known.length) return
      for (const [from, to] of known) {
        if ((states[to]?.at ?? -1) <= states[from].at) states[to] = states[from]
        delete states[from]
      }
      await persist(doc)
    },
    async forget(scope: string, fileIds: string[]): Promise<void> {
      const doc = await load()
      const states = doc.scopes[scope]
      if (!states) return
      let changed = false
      for (const fileId of fileIds) {
        if (!(fileId in states)) continue
        delete states[fileId]
        changed = true
      }
      if (!changed) return
      if (!Object.keys(states).length) delete doc.scopes[scope]
      await persist(doc)
    },
  }
}
