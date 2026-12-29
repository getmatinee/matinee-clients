// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Runs the offline layer while an account is signed in, catching up with the native downloader and syncing queued progress

import { AppState } from 'react-native'
import { connectionScope, onKidsModeChange } from '../api'
import { isServerOnline, onConnectivityChange } from '../connectivity'
import { onLocaleChange } from '../i18n'
import { flushProgressQueue } from '../progressQueue'
import { getLocalFileSnapshot, loadCatalog } from './catalog'
import { attachNativeListeners, healOfflineItems, resumeIncompleteDownloads } from './downloadManager'
import { fileUri } from './files'
import { rememberKidsPolicy } from './kidsPolicy'
import { syncNativeStrings } from './notifications'
import { syncPlaylistDownloads } from './playlistSync'
import { syncDownloadPositions } from './positionSync'
import { startProgressSync } from './progressSync'
import type { DownloadedFile, DownloadedItem } from './types'

// Uri is the file:// address the video and audio players open, and undefined means stream instead
export function getLocalFile(mediaFileId: string): { item: DownloadedItem; file: DownloadedFile; uri: string } | undefined {
  const found = getLocalFileSnapshot(mediaFileId)
  const uri = found ? fileUri(found.file.localPath) : null
  return found && uri ? { ...found, uri } : undefined
}

export function startOfflineLayer(): () => void {
  let stopped = false
  let stopSync: (() => void) | null = null
  const removeNative = attachNativeListeners()

  // The playlist sync waits for the reconcile, so its diff reads the files the native side finished while the app was away
  const catchUp = () => {
    const resumed = resumeIncompleteDownloads().catch(() => {})
    if (!isServerOnline()) return
    void syncDownloadPositions()
    void resumed.then(() => syncPlaylistDownloads())
  }
  // Retries on a timer as well, since a flush can fail while the server still answers its health check
  const updateSync = () => {
    const wanted = !stopped && isServerOnline() && AppState.currentState === 'active' && connectionScope() != null
    if (wanted && !stopSync) stopSync = startProgressSync(flushProgressQueue, connectionScope)
    if (!wanted && stopSync) {
      stopSync()
      stopSync = null
    }
  }

  void syncNativeStrings()
  void loadCatalog()
    .then(() => resumeIncompleteDownloads())
    .then(() => healOfflineItems())
    .then(() => {
      if (!isServerOnline()) return
      void syncDownloadPositions()
      void syncPlaylistDownloads()
    })
    .catch(() => {})
  updateSync()

  const removeLocale = onLocaleChange(() => void syncNativeStrings())
  const removeConnectivity = onConnectivityChange((online) => {
    updateSync()
    if (online) catchUp()
  })
  const removeKids = onKidsModeChange((active) => {
    const scope = connectionScope()
    if (scope) rememberKidsPolicy(scope, { active })
  })
  // Catches up with everything the native downloader did while the app was in the background
  const appState = AppState.addEventListener('change', (state) => {
    updateSync()
    if (state === 'active') catchUp()
  })

  return () => {
    stopped = true
    removeNative()
    removeLocale()
    removeConnectivity()
    removeKids()
    appState.remove()
    stopSync?.()
    stopSync = null
  }
}
