// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Public surface of the phone offline layer. Screens import from here only

import { useSyncExternalStore } from 'react'
import { connectionScope } from '../api'
import { getKidsPolicy, subscribeKidsPolicy } from './kidsPolicy'

export type { DownloadRequest, DownloadStorage, DownloadedFile, DownloadedItem } from './types'
export type { FileDownloadState, ItemTransfer } from './fileStates'
export { getCoverSnapshot, itemSizeBytes } from './catalog'
export {
  recallLibraries,
  recallWatchlists,
  rememberLibraries,
  rememberWatchlists,
  type LibrarySnapshot,
  type WatchlistItemSnapshot,
  type WatchlistSnapshot,
} from './collectionSnapshots'
export {
  canRetryDownload,
  cancelDownload,
  cancelDownloadFiles,
  enqueueDownload,
  followReplacedFiles,
  formatBytes,
  playlistDownloadRequest,
  removeDownload,
  removeDownloadFiles,
  retryDownload,
} from './downloadManager'
export { downloadProgress, rememberDownloadProgress, type KnownProgress } from './downloadProgress'
export { estimateDownloadBytes, totalBytes } from './downloadSpace'
export { filesToFetch } from './fetchedFiles'
export { inspectDownloadStorage, removeUnassignedDownloads } from './storage'
export { loadAccountKids } from './accountKids'
export { getLocalFile, startOfflineLayer } from './layer'
export { requestNotificationPermissionOnce } from './notifications'
export { requestPlaylistSync } from './playlistSync'
export { downloadFailureText, downloadProgressLabel } from './progressLabel'
export { useCatalogItems, useFileDownloadState, useItemTransfer, useLocalArtwork, useOfflineItem, useOnline } from './useOfflineItem'

// Kids mode of the signed-in account as this device last saw it, which still answers while the server cannot
export function useCachedKidsMode(): boolean {
  return useSyncExternalStore(subscribeKidsPolicy, () => getKidsPolicy(connectionScope())?.active === true)
}
