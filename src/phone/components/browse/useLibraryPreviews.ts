// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// How many titles each library holds and the pictures of its newest ones, kept while the app runs so the tab opens with them

import { useEffect, useState } from 'react'
import { connectionScope, getLibraryMedia, type Library, type MediaItem } from '../../../api'

export interface LibraryPreview {
  total: number
  recent: MediaItem[]
}

const known = new Map<string, LibraryPreview>()

const keyOf = (library: Library) => `${connectionScope() ?? ''}:${library.id}`

export function useLibraryPreviews(libraries: Library[] | null): (library: Library) => LibraryPreview | undefined {
  const [, setLoaded] = useState(0)

  useEffect(() => {
    let live = true
    for (const library of libraries ?? []) {
      const key = keyOf(library)
      getLibraryMedia(library.id, 1, 2, { sort: 'created_at', order: 'desc' })
        .then(({ media, total }) => {
          known.set(key, { total, recent: media })
          if (live) setLoaded((count) => count + 1)
        })
        .catch(() => {})
    }
    return () => {
      live = false
    }
  }, [libraries])

  return (library) => known.get(keyOf(library))
}
