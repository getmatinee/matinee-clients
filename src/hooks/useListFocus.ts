// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Puts the focus back on an entry of a list, after a page opened from it and after the menu over it

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ScreenCache } from '../screenCache'

// The row a list was left from, handed out once so that a later visit starts at the top again
export function useOpenedRow<K>(store: { scope(): ScreenCache<K, string> }, key: K): [string | null, (id: string) => void] {
  const cache = useRef(store.scope()).current
  const opened = useRef(cache.read(key)).current
  useEffect(() => cache.clear(), [cache])
  return [opened, (id) => cache.write(key, id)]
}

const FOCUS_SETTLE_MS = 50

// Android ignores a focus request in the step that closes a menu, so it follows a moment later
export function useSettledFocus<T>(place: (target: T) => void): [boolean, (target: T) => void] {
  const [waiting, setWaiting] = useState<{ target: T } | null>(null)
  const placeRef = useRef(place)
  placeRef.current = place
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => {
      setWaiting(null)
      placeRef.current(waiting.target)
    }, FOCUS_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  const request = useCallback((target: T) => setWaiting({ target }), [])
  return [waiting !== null, request]
}
