// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Copies playback positions from the server, so a position from another device is known offline

import { connectionScope, getMediaPlaybackState } from '../api'
import { apiErrorStatus } from '../apiError'
import { flushProgressQueue } from '../progressQueue'
import { getOwnedSnapshot } from './catalog'
import { rememberServerStates } from './downloadProgress'

const MIN_INTERVAL_MS = 10 * 60 * 1000

let lastRun: { scope: string; at: number } | null = null
let running = false
let again = false

// False when the account changed or the server gave no answer, so the next pass may run at once
async function syncPass(scope: string): Promise<boolean> {
  // The queue goes first, so the server's answer already holds what this device played offline
  await flushProgressQueue().catch(() => false)
  for (const item of getOwnedSnapshot()) {
    if (connectionScope() !== scope) return false
    if (item.mediaType === 'playlist' || !item.files.some((file) => file.localPath)) continue
    try {
      await rememberServerStates(scope, await getMediaPlaybackState(item.mediaId))
    } catch (error) {
      if (apiErrorStatus(error) === undefined) return false
    }
  }
  return true
}

// One request per title, at most every ten minutes per account
export async function syncDownloadPositions(now = Date.now()): Promise<void> {
  const scope = connectionScope()
  if (!scope) return
  if (running) {
    again = true
    return
  }
  if (lastRun?.scope === scope && now - lastRun.at < MIN_INTERVAL_MS) return
  running = true
  try {
    lastRun = (await syncPass(scope)) ? { scope, at: now } : null
  } finally {
    running = false
  }
  if (again) {
    again = false
    await syncDownloadPositions()
  }
}
