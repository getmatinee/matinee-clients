// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps downloaded playlists and favorites in step with the server while it answers, fetching the tracks added there and taking the removed ones off the device

import { connectionScope, FAVORITES_ID, getAccount, getFavoriteTracks } from '../api'
import { getPlaylistDetail, listPlaylists, type PlaylistEntry, type RawTrack } from '../phone/api/collections'
import { getItem, getOwnedSnapshot, updateItem } from './catalog'
import { enqueueDownload, playlistDownloadRequest, removeDownload, removeDownloadFiles } from './downloadManager'
import { getKidsPolicy, rememberAccountKids } from './kidsPolicy'
import {
  followRequest,
  kidsHoldsPlaylists,
  playlistAudioKbps,
  playlistChanged,
  playlistDiff,
  playlistGone,
  playlistMoved,
} from './playlistRules'
import type { DownloadedItem } from './types'

const MIN_INTERVAL_MS = 10 * 60 * 1000

let lastRun: { scope: string; at: number } | null = null
let waiting = false
let again = false
let turn: Promise<void> = Promise.resolve()

// Passes take turns, so a requested one never applies a diff beside a periodic one
function inTurn(work: () => Promise<void>): Promise<void> {
  const next = turn.then(work)
  turn = next.catch(() => {})
  return next
}

function playlistDownloads(): DownloadedItem[] {
  return getOwnedSnapshot().filter((item) => item.mediaType === 'playlist')
}

async function listedIds(items: DownloadedItem[]): Promise<Set<string>> {
  if (!items.some((item) => item.mediaId !== FAVORITES_ID)) return new Set()
  return new Set((await listPlaylists()).map((entry) => entry.id))
}

// Kids mode switched on from another device is known only once the account answers, and until then the server filters the lists
async function accountAllows(scope: string): Promise<boolean> {
  const account = await getAccount()
  if (connectionScope() !== scope) return false
  rememberAccountKids(scope, account)
  return !kidsHoldsPlaylists(getKidsPolicy(scope))
}

// Undefined once the download went, the account changed or kids mode came on while the server answered
async function heldNow(scope: string, item: DownloadedItem): Promise<DownloadedItem | undefined> {
  if (connectionScope() !== scope || kidsHoldsPlaylists(getKidsPolicy(scope))) return undefined
  const current = await getItem(item.mediaId, item.owner)
  return current?.storageId === item.storageId ? current : undefined
}

// Additions go first, so a playlist whose every track changed keeps its download while the new tracks come in
async function followServer(scope: string, item: DownloadedItem, listed: boolean): Promise<void> {
  let playlist: PlaylistEntry
  let tracks: RawTrack[]
  if (item.mediaId === FAVORITES_ID) {
    tracks = await getFavoriteTracks()
    playlist = { id: FAVORITES_ID, name: item.title, is_public: false, owner: false, track_count: tracks.length }
  } else {
    try {
      ({ playlist, tracks } = await getPlaylistDetail(item.mediaId))
    } catch (error) {
      if (!playlistGone(error, listed)) throw error
      const gone = await heldNow(scope, item)
      if (gone) await removeDownload(gone)
      return
    }
  }
  const current = await heldNow(scope, item)
  if (!current) return
  const { add, remove } = playlistDiff(current, tracks)
  const listedRequest = playlistDownloadRequest(playlist, tracks, { audioKbps: playlistAudioKbps(current) })
  const request = listedRequest && followRequest(current, listedRequest, add)
  const moved = request !== null && playlistMoved(current, request.files)
  let applied = true
  if (request && (add.length > 0 || moved)) applied = await enqueueDownload(request, { follow: true }).then(() => true, () => false)
  if (remove.length > 0) await removeDownloadFiles(current, remove)
  if (!applied) return
  if (add.length > 0 || remove.length > 0 || moved || playlistChanged(current, playlist.name, tracks)) {
    await updateItem(current, { title: playlist.name, detail: { playlist, tracks } })
  }
}

// False when the pass stopped early, so the next one may run at once
async function syncPass(scope: string): Promise<boolean> {
  if (playlistDownloads().length === 0 || kidsHoldsPlaylists(getKidsPolicy(scope))) return false
  if (!(await accountAllows(scope))) return connectionScope() === scope
  const items = playlistDownloads()
  const listed = await listedIds(items)
  // The server stamp misses the tracks a deleted library or a lost library permission takes away, so every download is asked for
  for (const item of items) {
    if (connectionScope() !== scope) return false
    await followServer(scope, item, listed.has(item.mediaId)).catch(() => {})
  }
  return connectionScope() === scope
}

// At most every ten minutes per account. A call that comes while a pass waits or runs follows it, since it may come from the account switched to meanwhile
export async function syncPlaylistDownloads(now = Date.now()): Promise<void> {
  const scope = connectionScope()
  if (!scope) return
  if (waiting) {
    again = true
    return
  }
  if (lastRun?.scope === scope && now - lastRun.at < MIN_INTERVAL_MS) return
  waiting = true
  try {
    await inTurn(async () => {
      if (connectionScope() === scope && (await syncPass(scope))) lastRun = { scope, at: now }
    })
  } catch {
    lastRun = null
  } finally {
    waiting = false
  }
  if (again) {
    again = false
    await syncPlaylistDownloads()
  }
}

// Skips the ten minutes, for the playlist page once this device changed a downloaded playlist or the favorites on the server
export function requestPlaylistSync(playlistId: string): Promise<void> {
  return inTurn(async () => {
    const scope = connectionScope()
    const item = playlistDownloads().find((entry) => entry.mediaId === playlistId)
    if (!scope || !item || kidsHoldsPlaylists(getKidsPolicy(scope)) || !(await accountAllows(scope))) return
    await followServer(scope, item, (await listedIds([item])).has(item.mediaId))
  }).catch(() => {})
}
