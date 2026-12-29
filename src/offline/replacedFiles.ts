// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Finds the file that took the place of a downloaded one the server replaced meanwhile

import { pendingFiles } from './fileStates'
import { isAudioType, isSeriesType } from './kidsPolicy'
import type { DownloadRequestFile, DownloadedItem } from './types'

interface ListedFile {
  id: string
  track_number?: number | null
  disc_number?: number | null
  missing_since?: string | null
}

interface ListedDetail {
  files?: ListedFile[] | null
  seasons?: Array<{
    season_number: number
    episodes?: Array<{ media_file_id?: string | null; episode_number: number; missing_since?: string | null }> | null
  }> | null
}

// Group is the season or the disc and number the episode or the track. A slot without a group fits every group
interface Slot {
  id: string
  group?: number
  number?: number
  missing?: boolean
}

function trackSlot(file: ListedFile): Slot {
  return { id: file.id, group: file.disc_number ?? 1, number: file.track_number ?? undefined, missing: Boolean(file.missing_since) }
}

function listedSlots(item: DownloadedItem, detail: unknown): Slot[] {
  const { files, seasons } = (detail ?? {}) as ListedDetail
  if (!isSeriesType(item.mediaType)) return (files ?? []).map(trackSlot)
  return (seasons ?? []).flatMap((season) => (season.episodes ?? []).flatMap((episode) => episode.media_file_id
    ? [{ id: episode.media_file_id, group: season.season_number, number: episode.episode_number, missing: Boolean(episode.missing_since) }]
    : []))
}

// Downloads store the track without its disc, which the page kept with them still knows
function heldSlot(item: DownloadedItem, file: DownloadRequestFile): Slot {
  if (isSeriesType(item.mediaType)) return { id: file.mediaFileId, group: file.seasonNumber, number: file.episodeNumber }
  const listed = (item.detail as ListedDetail | undefined)?.files?.find((entry) => entry.id === file.mediaFileId)
  return listed ? trackSlot(listed) : { id: file.mediaFileId, group: file.discNumber, number: file.trackNumber }
}

function sameSlot(held: Slot, listed: Slot): boolean {
  return held.number !== undefined && held.number === listed.number && (held.group === undefined || held.group === listed.group)
}

// Film versions carry no number, so an id only maps when exactly one file went and one came
export function replacedFiles(item: DownloadedItem, detail: unknown): Record<string, string> {
  if (item.mediaType === 'playlist') return {}
  const listed = listedSlots(item, detail)
  const present = new Set(listed.map((slot) => slot.id))
  const held = new Map([...pendingFiles(item), ...item.files].map((file) => [file.mediaFileId, heldSlot(item, file)]))
  const lost = [...held.values()].filter((slot) => !present.has(slot.id))
  const open = listed.filter((slot) => !slot.missing && !held.has(slot.id))
  const numbered = isSeriesType(item.mediaType) || (isAudioType(item.mediaType) && (present.size > 1 || held.size > 1))
  const claims = new Map<string, string[]>()
  for (const slot of lost) {
    const fits = new Set(open.filter((entry) => !numbered || sameSlot(slot, entry)).map((entry) => entry.id))
    if (fits.size !== 1) continue
    const [target] = fits
    claims.set(target, [...(claims.get(target) ?? []), slot.id])
  }
  return Object.fromEntries([...claims].flatMap(([target, ids]) => (ids.length === 1 ? [[ids[0], target]] : [])))
}
