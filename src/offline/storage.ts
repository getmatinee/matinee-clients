// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Accounts for actual download storage without exposing another account's catalog

import Downloads from '../../modules/downloads'
import { OFFLINE_ART_DIR, OFFLINE_MEDIA_DIR, deleteFile, listFiles } from './files'
import { discardUnassignedItems, getStoredItems, hasDownloadOwner, itemLocalPaths, loadCatalog } from './catalog'
import type { DownloadStorage } from './types'

export async function inspectDownloadStorage(): Promise<DownloadStorage> {
  await loadCatalog()
  const jobs = Downloads ? (await Downloads.getState()).jobs ?? [] : []
  const activeIds = jobs.filter((job) => !['completed', 'failed', 'cancelled'].includes(job.state)).map((job) => job.id)
  const files = [...await listFiles(OFFLINE_MEDIA_DIR), ...await listFiles(OFFLINE_ART_DIR)]
  const owned = getStoredItems().filter(hasDownloadOwner)
  const referenced = new Set(owned.flatMap(itemLocalPaths))
  const prefixes = [...owned.map((item) => item.storageId).filter(Boolean), ...activeIds]
  const unassigned = files.filter((file) => !referenced.has(file.path) && !prefixes.some((prefix) =>
    file.name.startsWith(prefix + '-') || file.name.startsWith(prefix + '.')))
  return {
    totalBytes: files.reduce((sum, file) => sum + file.size, 0),
    unassignedBytes: unassigned.reduce((sum, file) => sum + file.size, 0),
    unassignedPaths: unassigned.map((file) => file.path),
    paths: new Set(files.map((file) => file.path)),
  }
}

export async function removeUnassignedDownloads(): Promise<void> {
  const storage = await inspectDownloadStorage()
  for (const path of storage.unassignedPaths) {
    await deleteFile(path)
    storage.paths.delete(path)
  }
  await discardUnassignedItems(storage.paths)
}
