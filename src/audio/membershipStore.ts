// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Set of track ids shared by every heart on screen, loaded on first use and changed optimistically

export interface MembershipStore {
  has: (id: string) => boolean
  snapshot: () => Set<string> | null
  subscribe: (listener: () => void) => () => void
  ensure: () => void
  refresh: () => Promise<void>
  reset: () => void
  toggle: (id: string, write: (member: boolean) => Promise<unknown>) => Promise<boolean>
}

export function createMembershipStore(fetchIds: () => Promise<string[]>): MembershipStore {
  let ids: Set<string> | null = null
  let loading: Promise<void> | null = null
  let generation = 0
  const listeners = new Set<() => void>()

  const notify = () => listeners.forEach((listener) => listener())

  // Loads that started before a reset belong to the previous account and are dropped
  const load = () => {
    const started = generation
    return fetchIds().then((fetched) => {
      if (started !== generation) return
      ids = new Set(fetched)
      notify()
    })
  }

  const ensureLoaded = () => {
    if (ids !== null || loading) return
    const pending = load().catch(() => {}).finally(() => {
      if (loading === pending) loading = null
    })
    loading = pending
  }

  // Replaced rather than mutated, so a snapshot comparison sees every change
  const set = (id: string, member: boolean) => {
    if (member === (ids?.has(id) ?? false)) return
    const next = new Set(ids ?? [])
    if (member) next.add(id)
    else next.delete(id)
    ids = next
    notify()
  }

  return {
    has: (id) => ids?.has(id) ?? false,
    snapshot: () => ids,
    subscribe: (listener) => {
      listeners.add(listener)
      ensureLoaded()
      return () => {
        listeners.delete(listener)
      }
    },
    ensure: ensureLoaded,
    refresh: () => load().catch(() => {}),
    reset: () => {
      generation++
      ids = null
      loading = null
      notify()
      if (listeners.size > 0) ensureLoaded()
    },
    toggle: async (id, write) => {
      const before = ids
      const was = ids?.has(id) ?? false
      set(id, !was)
      const optimistic = ids
      try {
        await write(!was)
        return !was
      } catch (error) {
        // An unloaded store goes back to unloaded, or it would pass for an empty list and never ask the server
        if (before === null && ids === optimistic) {
          ids = null
          notify()
        } else {
          set(id, was)
        }
        throw error
      }
    },
  }
}
