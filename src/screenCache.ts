// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Module-level caches that outlive a screen's unmount, so a detour back restores the list and focus without refetching

const registry = new Set<{ clear: () => void }>()
let generation = 0

const REFETCH_AFTER_MS = 60000

// loadedAt is the Date.now of the last successful fetch
export function loadedRecently(loadedAt: number, now = Date.now()): boolean {
  return now - loadedAt < REFETCH_AFTER_MS
}

export interface ScreenCache<K, V> {
  read(key: K): V | null
  write(key: K, value: V): void
  clear(): void
}

export function makeScreenCache<K, V>(): { scope(): ScreenCache<K, V> } {
  let entry: { key: K; value: V } | null = null
  registry.add({ clear: () => { entry = null } })
  return {
    scope(): ScreenCache<K, V> {
      const owner = generation
      return {
        read(key: K): V | null {
          return owner === generation && entry && entry.key === key ? entry.value : null
        },
        write(key: K, value: V): void {
          if (owner === generation) entry = { key, value }
        },
        clear(): void {
          if (owner === generation) entry = null
        },
      }
    },
  }
}

export function clearScreenCaches(): void {
  generation++
  for (const cache of registry) cache.clear()
}
