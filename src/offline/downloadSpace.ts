// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The free-space rule a phone applies before it queues a download, and the server's size estimate it checks against

import { request, type Connection } from '../api'

// Left free after the download lands so the phone keeps room for its own caches
export const FREE_SPACE_MARGIN_BYTES = 500 * 1024 * 1024

// The server refuses a longer list with 400
const ESTIMATE_BATCH = 500

const ESTIMATE_TIMEOUT_MS = 30_000

// Null when any size is missing, since a partial sum could pass a download that does not fit
export async function estimateDownloadBytes(fileIds: string[], connection?: Connection): Promise<Record<string, number> | null> {
  if (fileIds.length === 0) return {}
  const batches: string[][] = []
  for (let start = 0; start < fileIds.length; start += ESTIMATE_BATCH) batches.push(fileIds.slice(start, start + ESTIMATE_BATCH))
  try {
    const answers = await Promise.all(batches.map((batch) => request<{ files?: Record<string, unknown> }>('/downloads/estimate', {
      method: 'POST',
      body: JSON.stringify({ media_file_ids: batch }),
      timeoutMs: ESTIMATE_TIMEOUT_MS,
    }, connection)))
    const sizes: Record<string, number> = {}
    for (const [index, batch] of batches.entries()) {
      for (const fileId of batch) {
        const bytes = Number(answers[index]?.files?.[fileId])
        if (!Number.isFinite(bytes) || bytes < 0) return null
        sizes[fileId] = bytes
      }
    }
    return totalBytes(sizes) > 0 ? sizes : null
  } catch {
    return null
  }
}

export function totalBytes(sizes: Record<string, number>): number {
  return Object.values(sizes).reduce((sum, bytes) => sum + bytes, 0)
}

// Unknown free space or size passes, since refusing on a guess would block every download
export function downloadFits(freeBytes: number | null, neededBytes: number | null): boolean {
  if (freeBytes == null || neededBytes == null) return true
  return freeBytes - neededBytes >= FREE_SPACE_MARGIN_BYTES
}

interface ReservingItem {
  storageId: string
  status: string
  files: { mediaFileId: string }[]
  estimate?: Record<string, number>
}

interface ReservingJob {
  id: string
  state: string
  bytesDownloaded?: number
}

// Bytes that queued and running downloads still have to write. Finished files already count against the free space
export function reservedDownloadBytes(items: ReservingItem[], jobs: ReservingJob[]): number {
  let reserved = 0
  for (const item of items) {
    if ((item.status !== 'queued' && item.status !== 'downloading') || !item.estimate) continue
    const landed = new Set(item.files.map((file) => file.mediaFileId))
    for (const [fileId, bytes] of Object.entries(item.estimate)) {
      if (landed.has(fileId)) continue
      const job = jobs.find((entry) => entry.id === `${item.storageId}-${fileId}` && entry.state !== 'failed' && entry.state !== 'cancelled')
      reserved += Math.max(0, bytes - (Number(job?.bytesDownloaded) || 0))
    }
  }
  return reserved
}
