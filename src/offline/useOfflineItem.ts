// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// React hooks over the offline catalog, the live download progress and the server reachability, and the file URIs of downloaded artwork

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { isServerOnline, onConnectivityChange } from '../connectivity'
import { getCatalogSnapshot, getItemSnapshot, loadCatalog, subscribeCatalog } from './catalog'
import { getFileProgress, subscribeFileProgress } from './fileProgress'
import { fileStateReader, transferReader, type FileDownloadState, type ItemTransfer } from './fileStates'
import { fileUri } from './files'
import type { DownloadedItem } from './types'

// The snapshot is a fresh array whenever the catalog, the account or kids mode changed, and the same one otherwise
export function useCatalogItems(): DownloadedItem[] {
  const items = useSyncExternalStore(subscribeCatalog, getCatalogSnapshot)
  useEffect(() => {
    void loadCatalog().catch(() => {})
  }, [])
  return items
}

// Optional selector narrows the subscription, so the component re-renders only when the selected value changes by Object.is
export function useOfflineItem(mediaId?: string): DownloadedItem | undefined
export function useOfflineItem<S>(mediaId: string | undefined, selector: (item: DownloadedItem | undefined) => S): S
export function useOfflineItem<S>(
  mediaId?: string,
  selector?: (item: DownloadedItem | undefined) => S,
): S | DownloadedItem | undefined {
  const select = selector ?? ((item: DownloadedItem | undefined) => item)
  const selectRef = useRef(select)
  selectRef.current = select

  const [selected, setSelected] = useState<S | DownloadedItem | undefined>(() =>
    select(mediaId ? getItemSnapshot(mediaId) : undefined),
  )
  const selectedRef = useRef(selected)
  selectedRef.current = selected

  useEffect(() => {
    const update = () => {
      const next = selectRef.current(mediaId ? getItemSnapshot(mediaId) : undefined)
      if (!Object.is(next, selectedRef.current)) {
        selectedRef.current = next
        setSelected(next)
      }
    }
    update()
    if (!mediaId) return
    const unsubscribe = subscribeCatalog(update)
    void loadCatalog().then(update).catch(() => {})
    return unsubscribe
  }, [mediaId])

  return selected
}

function subscribeDownloads(listener: () => void): () => void {
  const stopCatalog = subscribeCatalog(listener)
  const stopProgress = subscribeFileProgress(listener)
  return () => {
    stopCatalog()
    stopProgress()
  }
}

export function useFileDownloadState(mediaId: string | undefined, mediaFileId: string | undefined): FileDownloadState {
  const read = useMemo(() => fileStateReader(() => mediaId && mediaFileId ? getItemSnapshot(mediaId) : undefined, mediaFileId ?? '', getFileProgress),
    [mediaId, mediaFileId])
  const state = useSyncExternalStore(subscribeDownloads, read)
  useEffect(() => {
    void loadCatalog().catch(() => {})
  }, [])
  return state
}

export function useItemTransfer(mediaId: string | undefined): ItemTransfer {
  const read = useMemo(() => transferReader(() => mediaId ? getItemSnapshot(mediaId) : undefined, getFileProgress), [mediaId])
  const transfer = useSyncExternalStore(subscribeDownloads, read)
  useEffect(() => {
    void loadCatalog().catch(() => {})
  }, [])
  return transfer
}

// Null when the path is empty or the offline module is missing
export function useLocalArtwork(path?: string): string | null {
  return useMemo(() => (path ? fileUri(path) : null), [path])
}

// False while the paired server cannot be reached, which is what offline means to the phone app
export function useOnline(): boolean {
  return useSyncExternalStore(onConnectivityChange, isServerOnline)
}
