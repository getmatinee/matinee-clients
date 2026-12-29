// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Last searches of a profile, kept on this device only

import { useCallback, useEffect, useState } from 'react'
import { connectionScope } from './api'
import durable from './durableStorage'

const KEY = 'matinee.recentSearches'
const KEPT = 8

// The newest search leads, and one that is typed again moves up instead of standing twice
export function withSearch(searches: string[], query: string): string[] {
  const wanted = query.trim()
  if (!wanted) return searches
  const same = wanted.toLocaleLowerCase()
  return [wanted, ...searches.filter((entry) => entry.toLocaleLowerCase() !== same)].slice(0, KEPT)
}

export function parseSearches(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, KEPT) : []
  } catch {
    return []
  }
}

// searches is null until the device has answered. forget without a query drops the whole list. Kids mode has a list of its own, because it runs on the account of an adult
export function useRecentSearches(kidsMode: boolean) {
  const key = `${KEY}:${connectionScope() ?? ''}${kidsMode ? ':kids' : ''}`
  const [searches, setSearches] = useState<string[] | null>(null)

  useEffect(() => {
    let live = true
    setSearches(null)
    durable.get(key)
      .then((raw) => {
        if (live) setSearches(parseSearches(raw))
      })
      .catch(() => {
        if (live) setSearches([])
      })
    return () => {
      live = false
    }
  }, [key])

  const store = useCallback((next: string[]) => {
    setSearches(next)
    void durable.set(key, next.length > 0 ? JSON.stringify(next) : null).catch(() => {})
  }, [key])

  const remember = (query: string) => store(withSearch(searches ?? [], query))
  const forget = (query?: string) => store(query === undefined ? [] : (searches ?? []).filter((entry) => entry !== query))
  return { searches, remember, forget }
}
