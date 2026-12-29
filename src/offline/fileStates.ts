// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Download state of one file and the transfer of one item, worked out from the catalog and the live progress of the native jobs

import type { FileProgress } from './fileProgress'
import type { DownloadFailureReason, DownloadRequest, DownloadRequestFile, DownloadedItem } from './types'

type FileDownloadKind ='none' | 'waiting' | 'preparing' | 'downloading' | 'done' | 'failed'

export interface FileDownloadState {
  kind: FileDownloadKind
  percent?: number
  reason?: DownloadFailureReason
}

export interface ItemTransfer {
  done: number
  total: number
  percent: number
  phase: FileProgress['phase'] | null
}

export type LiveProgress = (storageId: string, mediaFileId: string) => FileProgress | undefined

const NONE: FileDownloadState = { kind: 'none' }
const DONE: FileDownloadState = { kind: 'done' }
const NO_TRANSFER: ItemTransfer = { done: 0, total: 0, percent: 0, phase: null }

export function pendingFiles(item: DownloadedItem): DownloadRequestFile[] {
  const files = (item.pendingRequest as Partial<DownloadRequest> | undefined)?.files
  return Array.isArray(files) ? files : []
}

function active(item: DownloadedItem): boolean {
  return item.status === 'queued' || item.status === 'downloading'
}

// Only the files of the pending request count as on their way, so the siblings of an episode in flight stay at none
export function fileDownloadState(item: DownloadedItem | undefined, mediaFileId: string, live: LiveProgress): FileDownloadState {
  if (!item) return NONE
  if (item.files.some((file) => file.mediaFileId === mediaFileId && file.localPath)) return DONE
  if (!pendingFiles(item).some((file) => file.mediaFileId === mediaFileId)) return NONE
  if (item.status === 'error') return item.reason ? { kind: 'failed', reason: item.reason } : { kind: 'failed' }
  if (!active(item)) return NONE
  const progress = live(item.storageId, mediaFileId)
  if (progress) return { kind: progress.phase === 'preparing' ? 'preparing' : 'downloading', percent: progress.percent }
  return item.reason ? { kind: 'waiting', reason: item.reason } : { kind: 'waiting' }
}

// Preparing files add nothing to the percent, or it would drop back once their transfer starts
export function itemTransfer(item: DownloadedItem | undefined, live: LiveProgress): ItemTransfer {
  const files = item ? pendingFiles(item) : []
  if (!item || files.length === 0) return NO_TRANSFER
  const landed = new Set(item.files.filter((file) => file.localPath).map((file) => file.mediaFileId))
  let done = 0
  let sum = 0
  let phase: ItemTransfer['phase'] = null
  for (const file of files) {
    if (landed.has(file.mediaFileId)) {
      done++
      sum += 100
      continue
    }
    const progress = active(item) ? live(item.storageId, file.mediaFileId) : undefined
    if (progress?.phase === 'transferring') {
      sum += progress.percent
      phase = 'transferring'
    } else if (progress) {
      phase ??= 'preparing'
    }
  }
  return { done, total: files.length, percent: Math.floor(sum / files.length), phase }
}

// Hands back the previous answer while every field reads the same, so useSyncExternalStore renders only the row whose own file moved
function steady<T extends object>(compute: () => T, same: (prev: T, next: T) => boolean): () => T {
  let last: T | null = null
  return () => {
    const next = compute()
    if (last && same(last, next)) return last
    last = next
    return next
  }
}

export function fileStateReader(item: () => DownloadedItem | undefined, mediaFileId: string, live: LiveProgress): () => FileDownloadState {
  return steady(() => fileDownloadState(item(), mediaFileId, live),
    (prev, next) => prev.kind === next.kind && prev.percent === next.percent && prev.reason === next.reason)
}

export function transferReader(item: () => DownloadedItem | undefined, live: LiveProgress): () => ItemTransfer {
  return steady(() => itemTransfer(item(), live),
    (prev, next) => prev.done === next.done && prev.total === next.total && prev.percent === next.percent && prev.phase === next.phase)
}
