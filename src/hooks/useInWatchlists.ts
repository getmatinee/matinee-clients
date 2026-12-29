// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tells whether a title is in one of the viewer's own watchlists, asked again once the list sheet closes

import { useEffect, useState } from 'react'
import { getUserListsFor } from '../api'

export function useInWatchlists(mediaId: string, sheetOpen: boolean): boolean {
  const [known, setKnown] = useState({ mediaId, contained: false })
  useEffect(() => {
    if (sheetOpen) return
    let alive = true
    getUserListsFor(mediaId)
      .then((lists) => alive && setKnown({ mediaId, contained: lists.some((list) => list.contains) }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [mediaId, sheetOpen])
  return known.mediaId === mediaId && known.contained
}
