// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What a downloaded playlist has to change to match the server, kept free of requests so the sync's decisions can be tested

import { apiErrorStatus } from '../apiError'
import type { RawTrack } from '../phone/api/collections'
import { pendingFiles } from './fileStates'
import type { KidsPolicy } from './kidsPolicy'
import type { DownloadRequest, DownloadRequestFile, DownloadedItem } from './types'

function heldIds(item: DownloadedItem): string[] {
  return [...new Set([...item.files, ...pendingFiles(item)].map((file) => file.mediaFileId))]
}

// The track list the download or the last sync applied, which both store as the item's detail
function appliedTracks(item: DownloadedItem): Partial<RawTrack>[] | undefined {
  const tracks = (item.detail as { tracks?: unknown } | null | undefined)?.tracks
  return Array.isArray(tracks) ? (tracks as Partial<RawTrack>[]) : undefined
}

function knownIds(item: DownloadedItem): Set<string | undefined> {
  return new Set((appliedTracks(item) ?? []).filter((track) => !track?.unavailable).map((track) => track?.media_file_id))
}

// Only a track the applied list lacked or could not play is fetched, so a cancelled copy stays away. An unavailable track counts as listed and keeps its copy
export function playlistDiff(item: DownloadedItem, tracks: RawTrack[]): { add: RawTrack[]; remove: string[] } {
  const held = new Set(heldIds(item))
  const known = knownIds(item)
  const listed = new Set(tracks.map((track) => track.media_file_id))
  const add: RawTrack[] = []
  for (const track of tracks) {
    if (track.unavailable || held.has(track.media_file_id) || known.has(track.media_file_id)) continue
    held.add(track.media_file_id)
    add.push(track)
  }
  return { add, remove: heldIds(item).filter((id) => !listed.has(id)) }
}

// The track list a download stores as applied, which leaves out a track the server listed but the request never asked for, so the next sync still fetches it
export function coveredTracks<T extends Partial<RawTrack>>(item: DownloadedItem | undefined, requested: string[], tracks: T[]): T[] {
  const covered = new Set([...requested, ...(item ? [...heldIds(item), ...knownIds(item)] : [])])
  return tracks.filter((track) => track?.unavailable || covered.has(track?.media_file_id))
}

// Every listed track the request names is fetched, so it keeps only the held and the added ones in their server places
export function followRequest(item: DownloadedItem, request: DownloadRequest, add: RawTrack[]): DownloadRequest {
  const kept = new Set([...heldIds(item), ...add.map((track) => track.media_file_id)])
  return { ...request, files: request.files.filter((file) => kept.has(file.mediaFileId)) }
}

// Gaps a removal leaves are no move, only held tracks in another order or without a place are
export function playlistMoved(item: DownloadedItem, files: Pick<DownloadRequestFile, 'mediaFileId' | 'position'>[]): boolean {
  const order = new Map(files.map((file) => [file.mediaFileId, file.position ?? 0]))
  const stored = new Map([...item.files, ...pendingFiles(item)]
    .filter((file) => order.has(file.mediaFileId))
    .map((file) => [file.mediaFileId, file.position]))
  if ([...stored.values()].some((position) => position === undefined)) return true
  const sequence = [...stored.entries()]
    .sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0))
    .map(([id]) => order.get(id) ?? 0)
  return sequence.some((position, index) => index > 0 && position <= sequence[index - 1])
}

// Each pass asks for every download, so only a name or a track list other than the applied one is stored again
export function playlistChanged(item: DownloadedItem, name: string, tracks: RawTrack[]): boolean {
  const applied = appliedTracks(item)
  if (item.title !== name || !applied || applied.length !== tracks.length) return true
  return tracks.some((track, index) => applied[index]?.media_file_id !== track.media_file_id
    || Boolean(applied[index]?.unavailable) !== Boolean(track.unavailable))
}

// Added tracks come in the bitrate the playlist was downloaded in, which its running request or its first file still names
export function playlistAudioKbps(item: DownloadedItem): number {
  const request = item.pendingRequest as Partial<DownloadRequest> | undefined
  return request?.audioKbps ?? item.files.find((file) => file.audioKbps !== undefined)?.audioKbps ?? 0
}

// Deleted and unshared playlists leave the list and answer Matinee's own 404, while a proxy page or a database hiccup misses one of the two
export function playlistGone(error: unknown, listed: boolean): boolean {
  return !listed && apiErrorStatus(error) === 404 && (error as { refused?: boolean } | null)?.refused === true
}

// The server filters the track lists in kids mode, so a sync then would take tracks off the device
export function kidsHoldsPlaylists(policy: KidsPolicy | null): boolean {
  return policy?.active === true || policy?.pending === true
}
