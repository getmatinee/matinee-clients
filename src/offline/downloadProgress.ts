// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps the progress memory of each account on the device, fed by the player's reports and the server's states of files that have a local copy

import AsyncStorage from '@react-native-async-storage/async-storage'
import { connectionScope } from '../api'
import type { PlaybackState } from '../playbackProgress'
import { heldFileIds } from './catalog'
import { createProgressMemory, type RememberedState } from './progressMemory'

const KEY = 'matinee.downloadProgress'

const memory = createProgressMemory({
  read: async () => {
    const raw = await AsyncStorage.getItem(KEY)
    try { return raw ? JSON.parse(raw) : null } catch { return null }
  },
  write: (document) => AsyncStorage.setItem(KEY, JSON.stringify(document)),
})

export type KnownProgress = PlaybackState & { at: number }

function rememberLocal(scope: string | null, states: Record<string, RememberedState>): Promise<void> {
  if (!scope) return Promise.resolve()
  const held = heldFileIds(scope)
  const local = Object.fromEntries(Object.entries(states).filter(([fileId]) => held.has(fileId)))
  if (!Object.keys(local).length) return Promise.resolve()
  return memory.remember(scope, local).catch(() => {})
}

export function rememberDownloadProgress(mediaFileId: string, seconds: number, watched: boolean): void {
  void rememberLocal(connectionScope(), { [mediaFileId]: { current_time_seconds: seconds, watched, at: Date.now() } })
}

// scope is the account that asked, even after a profile switch. Rows without last_played_at only fill gaps
export function rememberServerStates(scope: string, rows: Array<PlaybackState & { last_played_at?: string }>): Promise<void> {
  const states: Record<string, RememberedState> = {}
  for (const row of rows) {
    const at = Date.parse(row.last_played_at ?? '')
    states[row.media_file_id] = { current_time_seconds: row.current_time_seconds ?? 0, watched: row.watched, at: Number.isFinite(at) ? at : 0 }
  }
  return rememberLocal(scope, states)
}

export async function downloadProgress(mediaFileId: string): Promise<KnownProgress | undefined> {
  const scope = connectionScope()
  const state = scope ? await memory.recall(scope, mediaFileId) : undefined
  return state && { media_file_id: mediaFileId, ...state }
}

export function renameDownloadProgress(scope: string, ids: Record<string, string>): Promise<void> {
  return memory.rename(scope, ids).catch(() => {})
}

export function forgetDownloadProgress(scope: string, mediaFileIds: string[]): void {
  if (mediaFileIds.length) void memory.forget(scope, mediaFileIds).catch(() => {})
}
