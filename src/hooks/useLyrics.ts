// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Lyrics of the playing track, fetched once per track so the player knows whether to offer them

import { useEffect, useState } from 'react'
import { getTrackLyrics } from '../api'

export function useLyrics(mediaFileId: string): { lyrics: string; loading: boolean } {
  const [state, setState] = useState({ lyrics: '', loading: true })

  useEffect(() => {
    let cancelled = false
    setState({ lyrics: '', loading: true })
    getTrackLyrics(mediaFileId)
      .then((lyrics) => {
        if (!cancelled) setState({ lyrics, loading: false })
      })
      .catch(() => {
        if (!cancelled) setState({ lyrics: '', loading: false })
      })
    return () => {
      cancelled = true
    }
  }, [mediaFileId])

  return state
}
