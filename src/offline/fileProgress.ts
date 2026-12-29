// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Live phase and percent of each file the native downloader works on, held in memory only since every progress event replaces it

export interface FileProgress {
  phase: 'preparing' | 'transferring'
  percent: number
}

const NOTIFY_THROTTLE_MS = 300
const entries = new Map<string, FileProgress>()
const listeners = new Set<() => void>()
let throttleTimer: ReturnType<typeof setTimeout> | null = null
let lastNotifyAt = -Infinity

function entryKey(storageId: string, mediaFileId: string): string {
  return storageId + ':' + mediaFileId
}

function notify() {
  listeners.forEach((fn) => {
    try {
      fn()
    } catch {}
  })
}

function scheduleNotify() {
  if (throttleTimer) return
  const wait = NOTIFY_THROTTLE_MS - (Date.now() - lastNotifyAt)
  if (wait <= 0) {
    lastNotifyAt = Date.now()
    notify()
    return
  }
  throttleTimer = setTimeout(() => {
    throttleTimer = null
    lastNotifyAt = Date.now()
    notify()
  }, wait)
}

export function subscribeFileProgress(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Percent runs from 0 to 100 and is kept as a whole number rounded down, so the entry changes only when the figure on screen would
export function setFileProgress(storageId: string, mediaFileId: string, progress: FileProgress): void {
  const percent = Number.isFinite(progress.percent) ? Math.floor(Math.max(0, Math.min(progress.percent, 100))) : 0
  const key = entryKey(storageId, mediaFileId)
  const current = entries.get(key)
  if (current?.phase === progress.phase && current.percent === percent) return
  entries.set(key, { phase: progress.phase, percent })
  scheduleNotify()
}

export function getFileProgress(storageId: string, mediaFileId: string): FileProgress | undefined {
  return entries.get(entryKey(storageId, mediaFileId))
}

export function clearFileProgress(storageId: string, mediaFileId: string): void {
  if (entries.delete(entryKey(storageId, mediaFileId))) scheduleNotify()
}

export function clearItemProgress(storageId: string): void {
  const prefix = storageId + ':'
  let cleared = false
  for (const key of entries.keys()) {
    if (!key.startsWith(prefix)) continue
    entries.delete(key)
    cleared = true
  }
  if (cleared) scheduleNotify()
}
