// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Libraries and watchlists as the server last listed them for each account, kept on the device for the offline pages

import AsyncStorage from '@react-native-async-storage/async-storage'
import { connectionScope } from '../api'
import { createSerialWriter } from '../progressQueueCore'

export interface LibrarySnapshot {
  id: string
  name: string
  library_type: string
}

export interface WatchlistItemSnapshot {
  media_id: string
  title: string
  media_type: string
  poster_url?: string | null
}

export interface WatchlistSnapshot {
  id: string
  name: string
  items: WatchlistItemSnapshot[]
}

interface ScopeSnapshots {
  libraries?: LibrarySnapshot[]
  watchlists?: WatchlistSnapshot[]
}

export interface CollectionSnapshotsDocument {
  version: 1
  scopes: Record<string, ScopeSnapshots>
}

const KINDS = ['libraries', 'watchlists'] as const

// Lists keep the order they are given in, which is the order the account arranged them
export function createCollectionSnapshots(storage: {
  read: () => Promise<unknown>
  write: (document: CollectionSnapshotsDocument) => Promise<void>
}) {
  let document: CollectionSnapshotsDocument | null = null
  let loading: Promise<CollectionSnapshotsDocument> | null = null
  const write = createSerialWriter(storage.write)

  async function load(): Promise<CollectionSnapshotsDocument> {
    if (document) return document
    if (!loading) {
      loading = storage.read().then((value) => {
        const stored = value as Partial<CollectionSnapshotsDocument> | null
        const scopes = stored?.version === 1 && stored.scopes && typeof stored.scopes === 'object' ? stored.scopes : {}
        document = { version: 1, scopes: {} }
        for (const [scope, lists] of Object.entries(scopes)) {
          if (!lists || typeof lists !== 'object') continue
          document.scopes[scope] = Object.fromEntries(KINDS.filter((kind) => Array.isArray(lists[kind])).map((kind) => [kind, lists[kind]]))
        }
        return document
      }).catch((error) => { loading = null; throw error })
    }
    return loading
  }

  async function remember<K extends keyof ScopeSnapshots>(scope: string, kind: K, list: NonNullable<ScopeSnapshots[K]>): Promise<void> {
    const doc = await load()
    if (JSON.stringify(doc.scopes[scope]?.[kind]) === JSON.stringify(list)) return
    doc.scopes[scope] = { ...doc.scopes[scope], [kind]: list }
    await write(JSON.parse(JSON.stringify(doc)) as CollectionSnapshotsDocument)
  }

  async function recall<K extends keyof ScopeSnapshots>(scope: string, kind: K): Promise<ScopeSnapshots[K]> {
    return (await load()).scopes[scope]?.[kind]
  }

  return {
    rememberLibraries: (scope: string, libraries: LibrarySnapshot[]) =>
      remember(scope, 'libraries', libraries.map(({ id, name, library_type }) => ({ id, name, library_type }))),
    recallLibraries: (scope: string) => recall(scope, 'libraries'),
    rememberWatchlists: (scope: string, watchlists: WatchlistSnapshot[]) =>
      remember(scope, 'watchlists', watchlists.map(({ id, name, items }) => ({
        id,
        name,
        items: items.map(({ media_id, title, media_type, poster_url }) => ({ media_id, title, media_type, poster_url: poster_url ?? null })),
      }))),
    recallWatchlists: (scope: string) => recall(scope, 'watchlists'),
  }
}

const KEY = 'matinee.collectionSnapshots'

const snapshots = createCollectionSnapshots({
  read: async () => {
    const raw = await AsyncStorage.getItem(KEY)
    try { return raw ? JSON.parse(raw) : null } catch { return null }
  },
  write: (document) => AsyncStorage.setItem(KEY, JSON.stringify(document)),
})

// Signed out or unreadable storage answers with the fallback, since a missing snapshot only means the page has less to show
function inScope<T>(scope: string | null, run: (scope: string) => Promise<T>, fallback: T): Promise<T> {
  return scope ? run(scope).catch(() => fallback) : Promise.resolve(fallback)
}

// Scope is the account a load started under, so lists that arrive after a profile switch stay with the account that asked for them
export function rememberLibraries(scope: string | null, libraries: LibrarySnapshot[]): Promise<void> {
  return inScope(scope, (owner) => snapshots.rememberLibraries(owner, libraries), undefined)
}

export function recallLibraries(scope = connectionScope()): Promise<LibrarySnapshot[] | undefined> {
  return inScope(scope, (owner) => snapshots.recallLibraries(owner), undefined)
}

export function rememberWatchlists(scope: string | null, watchlists: WatchlistSnapshot[]): Promise<void> {
  return inScope(scope, (owner) => snapshots.rememberWatchlists(owner, watchlists), undefined)
}

export function recallWatchlists(scope = connectionScope()): Promise<WatchlistSnapshot[] | undefined> {
  return inScope(scope, (owner) => snapshots.recallWatchlists(owner), undefined)
}
