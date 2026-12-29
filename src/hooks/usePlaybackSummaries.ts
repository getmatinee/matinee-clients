// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Batched watched and progress lookups for grids and rails, whose summaries must reach the list's extraData or badges wait for a remount

import { useCallback, useEffect, useRef, useState } from 'react'
import { getPlaybackSummary, type MediaItem, type PlaybackSummary } from '../api'

// Music carries no watched or progress marks, so its ids are never asked for
export function summaryIdsToAsk(asked: ReadonlySet<string>, items: readonly Pick<MediaItem, 'id' | 'media_type'>[], renewed: boolean): string[] {
  const ids = items.filter((item) => item.media_type !== 'music').map((item) => item.id)
  return [...new Set(renewed ? ids : ids.filter((id) => !asked.has(id)))]
}

// Each new refreshKey asks for every item again, and the summaries already known stay shown until the new answer replaces them
export function usePlaybackSummaries(items: MediaItem[], refreshKey?: number) {
  const [summaries, setSummaries] = useState<Record<string, PlaybackSummary>>({})
  const requestedRef = useRef(new Set<string>())
  const keyRef = useRef(refreshKey)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // An answer still counts after the list grew past it, since the grown list only asks for the new ids
  useEffect(() => {
    const renewed = keyRef.current !== refreshKey
    keyRef.current = refreshKey
    const pending = summaryIdsToAsk(requestedRef.current, items, renewed)
    if (renewed) requestedRef.current = new Set()
    const asked = requestedRef.current
    if (pending.length === 0) return
    pending.forEach((id) => asked.add(id))
    getPlaybackSummary(pending)
      .then((list) => {
        if (!mountedRef.current || list.length === 0) return
        setSummaries((prev) => {
          const next = { ...prev }
          for (const summary of list) next[summary.media_id] = summary
          return next
        })
      })
      .catch(() => {
        pending.forEach((id) => asked.delete(id))
      })
  }, [items, refreshKey])

  const watchedFor = useCallback((item: MediaItem) => summaries[item.id]?.watched, [summaries])
  const progressFor = useCallback(
    (item: MediaItem) => {
      const summary = summaries[item.id]
      return summary && !summary.watched && summary.in_progress ? summary.progress_percent : undefined
    },
    [summaries],
  )
  return { watchedFor, progressFor, summaries }
}
