// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sort order of a collection overview, kept on the device per page like the web keeps it per browser

import { useCallback, useEffect, useState } from 'react'
import durable from '../../../durableStorage'
import { isCollectionSort, type CollectionSort } from '../../api/collections'

export function useCollectionSort(page: 'playlists' | 'watchlist'): [CollectionSort, (sort: CollectionSort) => void] {
  const key = `matinee.phone.sort.${page}`
  const [sort, setSort] = useState<CollectionSort>('title_asc')

  useEffect(() => {
    let cancelled = false
    void durable.get(key).then((stored) => {
      if (!cancelled && isCollectionSort(stored)) setSort(stored)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [key])

  const update = useCallback((next: CollectionSort) => {
    setSort(next)
    void durable.set(key, next).catch(() => {})
  }, [key])

  return [sort, update]
}
