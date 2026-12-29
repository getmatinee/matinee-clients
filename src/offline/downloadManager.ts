// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Download engine for offline media on top of the native downloader, which prepares, transfers and resumes every file on its own

import Downloads, {
  type DownloadCompletedEvent,
  type DownloadFailedEvent,
  type DownloadProgressEvent,
  type NativeDownloadJob,
  type NativeJobState,
} from '../../modules/downloads'
import { connectionScope, currentConnection, ensureDeviceId, FAVORITES_ID, generateUUID, request, type Connection } from '../api'
import { apiErrorStatus } from '../apiError'
import { readResponse } from '../http'
import { t } from '../i18n'
import { getClientCapabilities } from '../lib/codecSupport'
import { syncSessionContext } from '../audio/sessionContext'
import type { PlaylistEntry, RawTrack } from '../phone/api/collections'
import { forgetDownloadProgress, renameDownloadProgress } from './downloadProgress'
import { FREE_SPACE_MARGIN_BYTES, downloadFits, estimateDownloadBytes, reservedDownloadBytes, totalBytes } from './downloadSpace'
import { fileVariant, filesToFetch, linkedCopies, type Variant } from './fetchedFiles'
import { clearFileProgress, clearItemProgress, setFileProgress } from './fileProgress'
import { pendingFiles } from './fileStates'
import { coveredTracks } from './playlistRules'
import { OFFLINE_ART_DIR, OFFLINE_MEDIA_DIR, absolutePath, deleteFileQuiet, listFiles, writeTextFile } from './files'
import { isAudioType, isSeriesType } from './kidsPolicy'
import {
  SubtitlePreparing,
  parseServerSubtitles,
  storeSubtitles,
  subtitleRequestUrl,
  subtitleRetryDelayMs,
  subtitlesWanted,
  type StoredSubtitles,
} from './offlineSubtitles'
import { replacedFiles } from './replacedFiles'
import { serialCheck } from './serialCheck'
import {
  deleteItem,
  getCatalogSnapshot,
  getItem,
  getOwnedSnapshot,
  getStoredItems,
  heldFileIds,
  loadCatalog,
  mergePendingFiles,
  patchPendingFiles,
  removeItemFiles,
  renameItemFiles,
  updateItem,
  updateItemArtwork,
  updateItemFile,
  upsertItem,
} from './catalog'
import type {
  DownloadFailureReason,
  DownloadRequest,
  DownloadRequestFile,
  DownloadedFile,
  DownloadedItem,
  DownloadedSubtitle,
  ItemKey,
} from './types'

type OwnedDownloadRequest = DownloadRequest & { owner: string; storageId: string }

const cancelled = new Set<string>()
const enqueues = new Map<string, Promise<void>>()

class DownloadCancelledError extends Error {}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

const TERMINAL = ['completed', 'failed', 'cancelled']

// Width in pixels of the episode stills and album covers, which only ever fill a row or a car screen
const ART_PIXELS = 480

const FAVORITES_PAGE = 500

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  let size = bytes
  let unit = 0
  while (size >= 1024 && unit < BYTE_UNITS.length - 1) {
    size /= 1024
    unit++
  }
  return `${size.toFixed(unit <= 1 ? 0 : unit === 2 ? 1 : 2)} ${BYTE_UNITS[unit]}`
}

// Every request of a download goes out under the account that queued it, and a switch in between cancels it
function downloadSession(owner: string): Connection {
  const connection = currentConnection()
  if (!connection?.deviceToken || connectionScope(connection) !== owner) throw new DownloadCancelledError()
  return connection
}

function apiBase(connection: Connection): string {
  return `${connection.baseUrl}/api`
}

function nativeJobId(item: Pick<DownloadedItem, 'storageId'>, fileId: string): string {
  return item.storageId + '-' + fileId
}

function nativeItem(jobId: string): DownloadedItem | undefined {
  return getStoredItems().find((item) => item.owner && item.storageId && jobId.startsWith(item.storageId + '-'))
}

const transferring = (item: DownloadedItem) => item.status === 'downloading' || item.status === 'queued'

function landedIds(item: Pick<DownloadedItem, 'files'>): Set<string> {
  return new Set(item.files.map((file) => file.mediaFileId))
}

function nothingPending(item: DownloadedItem): boolean {
  const landed = landedIds(item)
  return pendingFiles(item).every((file) => landed.has(file.mediaFileId))
}

type ArtworkSlot = { kind: 'poster' | 'backdrop' } | { kind: 'still'; mediaFileId: string } | { kind: 'cover'; albumId: string }

// Artwork jobs share the item's storage prefix and end in the slot they fill, which no media file id does
function artworkSlot(item: Pick<DownloadedItem, 'storageId' | 'mediaId'>, jobId: string): ArtworkSlot | null {
  const prefix = item.storageId + '-'
  if (!jobId.startsWith(prefix)) return null
  const rest = jobId.slice(prefix.length)
  if (rest === `${item.mediaId}-poster`) return { kind: 'poster' }
  if (rest === `${item.mediaId}-backdrop`) return { kind: 'backdrop' }
  if (rest.endsWith('-still') && rest.length > 6) return { kind: 'still', mediaFileId: rest.slice(0, -6) }
  if (rest.endsWith('-cover') && rest.length > 6) return { kind: 'cover', albumId: rest.slice(0, -6) }
  return null
}

// Spelled out on the file, since the request it joins may carry other defaults
function withVariant(request: Variant, file: DownloadRequestFile): DownloadRequestFile {
  const variant = fileVariant(request, file)
  return { ...file, maxHeight: variant.maxHeight ?? 0, audioLang: variant.audioLang ?? '', audioKbps: variant.audioKbps ?? 0 }
}

// Must be byte-identical across prepare, status polling, cancel and the final download, or the client targets a cache key the server never renders
function variantQuery(variant: Variant): string {
  const params: string[] = []
  const add = (key: string, value: string) => params.push(`${key}=${encodeURIComponent(value)}`)
  if (variant.maxHeight) add('max_height', String(variant.maxHeight))
  if (variant.audioLang) add('audio_lang', variant.audioLang)
  if (variant.audioKbps) add('audio_kbps', String(variant.audioKbps))
  const audioOnly = Boolean(variant.audioKbps) && !variant.maxHeight
  if (!audioOnly) {
    const caps = getClientCapabilities()
    add('codecs', caps.video_codecs.join(','))
    add('audio_codecs', caps.audio_codecs.join(','))
    add('containers', caps.containers.join(','))
    add('video_limits', caps.video_limits.join(','))
  }
  return params.length ? `?${params.join('&')}` : ''
}

function variantBody(mediaFileId: string, variant: Variant) {
  return {
    media_file_id: mediaFileId,
    max_height: variant.maxHeight ?? 0,
    audio_lang: variant.audioLang ?? '',
    audio_kbps: variant.audioKbps ?? 0,
    ...getClientCapabilities(),
  }
}

// The per-file shape every completion writes into catalog.json, the same the Capacitor app wrote
function buildDownloadedFile(
  file: DownloadRequestFile,
  variant: Variant,
  result: Pick<DownloadedFile, 'localPath' | 'sizeBytes' | 'container' | 'tracks'>,
): DownloadedFile {
  return {
    mediaFileId: file.mediaFileId,
    localPath: result.localPath,
    sizeBytes: result.sizeBytes,
    container: result.container,
    durationSeconds: file.durationSeconds,
    title: file.title,
    artist: file.artist,
    episodeId: file.episodeId,
    seasonNumber: file.seasonNumber,
    episodeNumber: file.episodeNumber,
    trackNumber: file.trackNumber,
    discNumber: file.discNumber,
    albumId: file.albumId,
    albumTitle: file.albumTitle,
    albumArtist: file.albumArtist,
    libraryId: file.libraryId,
    position: file.position,
    maxHeight: variant.maxHeight,
    audioLang: variant.audioLang || undefined,
    audioKbps: variant.audioKbps,
    tracks: result.tracks,
  }
}

// Unavailable tracks and repeats of one track are left out, and position counts the playlist order from 0. A track's still is the cover of its album
export function playlistDownloadRequest(
  playlist: Pick<PlaylistEntry, 'id' | 'name' | 'cover_url'>,
  tracks: RawTrack[],
  options: { audioKbps?: number } = {},
): DownloadRequest | null {
  const seen = new Set<string>()
  const playable: RawTrack[] = []
  for (const track of tracks) {
    if (track.unavailable || seen.has(track.media_file_id)) continue
    seen.add(track.media_file_id)
    playable.push(track)
  }
  if (playable.length === 0) return null
  return {
    mediaId: playlist.id,
    mediaType: 'playlist',
    title: playlist.name,
    posterUrl: playlist.cover_url || playable.find((track) => track.poster_url)?.poster_url || null,
    files: playable.map((track, position) => ({
      mediaFileId: track.media_file_id,
      title: track.track_title,
      artist: track.artist ?? undefined,
      durationSeconds: track.duration_seconds ?? undefined,
      trackNumber: track.track_number ?? undefined,
      discNumber: track.disc_number ?? undefined,
      albumId: track.album_id || undefined,
      albumTitle: track.album_title || undefined,
      albumArtist: track.album_artist ?? undefined,
      libraryId: track.library_id ?? undefined,
      position,
      stillUrl: track.poster_url ?? undefined,
    })),
    audioKbps: options.audioKbps ?? 0,
  }
}

// Bounds every HTTP call here so a hung request fails the item into a retryable error instead of freezing the queue
const HTTP_TIMEOUT_MS = 30_000

async function fetchQuiet<T>(path: string, owner: string): Promise<T | undefined> {
  try {
    return await request<T>(path, { timeoutMs: HTTP_TIMEOUT_MS }, downloadSession(owner))
  } catch {
    return undefined
  }
}

function detailPath(item: Pick<DownloadedItem, 'mediaId' | 'mediaType'>): string {
  return `/${isSeriesType(item.mediaType) ? 'tv' : 'media'}/${item.mediaId}`
}

// Another account signed in meanwhile leaves the size unknown, as a failed request does
async function ownerEstimate(owner: string, fileIds: string[]): Promise<Record<string, number> | null> {
  try {
    return await estimateDownloadBytes(fileIds, downloadSession(owner))
  } catch {
    return null
  }
}

async function nativeJobsQuiet(): Promise<NativeJobState[]> {
  try {
    return (await Downloads!.getState()).jobs ?? []
  } catch {
    return []
  }
}

// Null when the native side cannot tell, which counts as no limit rather than a full disk
async function freeSpace(path: string): Promise<number | null> {
  try {
    const bytes = await Downloads!.getFreeSpace(path)
    return Number.isFinite(bytes) && bytes >= 0 ? bytes : null
  } catch {
    return null
  }
}

// Resolves to the size of each missing file, and the refusal carries its own translated text since it reads as the download error the buttons already show
async function assertFreeSpace(owner: string, fileIds: string[]): Promise<Record<string, number> | null> {
  const destDir = absolutePath(OFFLINE_MEDIA_DIR)
  if (!destDir) return null
  const [free, estimate, jobs] = await Promise.all([freeSpace(destDir), ownerEstimate(owner, fileIds), nativeJobsQuiet()])
  const needed = estimate == null ? null : totalBytes(estimate) + reservedDownloadBytes(getStoredItems(), jobs)
  if (downloadFits(free, needed)) return estimate
  throw new Error(t('offline.notEnoughSpace', {
    needed: formatBytes((needed ?? 0) + FREE_SPACE_MARGIN_BYTES),
    free: formatBytes(free ?? 0),
  }))
}

// Writers of an item's file list take turns, since each one computes the list from the catalog it read and live events race the reconcile
let fileChain: Promise<void> = Promise.resolve()

function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = fileChain.catch(() => {}).then(work)
  fileChain = next.then(() => {}, () => {})
  return next
}

function accountItems(owner: string): DownloadedItem[] {
  return getStoredItems().filter((item) => item.owner === owner)
}

// Tracks of a playlist that the account already holds in the same variant point at that copy and are not fetched again
function linkedFiles(target: Variant & Pick<DownloadedItem, 'owner' | 'mediaId' | 'mediaType'>, files: DownloadRequestFile[]): DownloadedFile[] {
  return linkedCopies(target, files, accountItems(target.owner)).map(({ file, copy }) => buildDownloadedFile(file, fileVariant(target, file), copy))
}

// Playlist order and album fields follow the latest request, and a track it leaves out keeps no position
function inPlaylistOrder<T extends DownloadRequestFile>(files: T[], request: DownloadRequest): T[] {
  if (request.mediaType !== 'playlist') return files
  const listed = new Map(request.files.map((file) => [file.mediaFileId, file]))
  return files.map((file) => {
    const entry = listed.get(file.mediaFileId)
    if (!entry) return { ...file, position: undefined }
    const { position, albumId, albumTitle, albumArtist, libraryId, discNumber, trackNumber } = entry
    return { ...file, position, albumId, albumTitle, albumArtist, libraryId, discNumber, trackNumber }
  })
}

// Runs on the file chain, since the linked copies must still be listed by their own download when the playlist takes them
async function followPlaylist(key: ItemKey, input: DownloadRequest, linked: DownloadedFile[]): Promise<void> {
  const item = await getItem(key.mediaId, key.owner)
  if (!item || item.storageId !== key.storageId) return
  const landed = landedIds(item)
  await updateItem(item, { files: inPlaylistOrder([...item.files, ...linked.filter((file) => !landed.has(file.mediaFileId))], input) })
  await patchPendingFiles(item, Object.fromEntries(inPlaylistOrder(pendingFiles(item), input).map((file) => [file.mediaFileId, file])))
}

// Failed items keep the files they still miss, each in the variant it was asked in, and the request adds its own
function requestedFiles(item: DownloadedItem | undefined, input: DownloadRequest): DownloadRequestFile[] {
  const pending = item?.status === 'error' ? (item.pendingRequest as DownloadRequest | undefined) : undefined
  if (!item || !pending || !Array.isArray(pending.files)) return input.files
  const asked = new Map(input.files.map((file) => [file.mediaFileId, file]))
  const landed = landedIds(item)
  const missing = pending.files.filter((file) => !landed.has(file.mediaFileId))
    .map((file) => asked.get(file.mediaFileId) ?? withVariant(pending, file))
  const kept = new Set(missing.map((file) => file.mediaFileId))
  return [...missing, ...input.files.filter((file) => !kept.has(file.mediaFileId))]
}

// Following only keeps a download in step with the server and never brings back one that went while it waited
export async function enqueueDownload(input: DownloadRequest, { follow = false } = {}): Promise<void> {
  const owner = connectionScope()
  if (!Downloads || !owner || input.files.length === 0) return
  const key = JSON.stringify([owner, input.mediaId])
  const next = (enqueues.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const existing = await getItem(input.mediaId, owner)
    if (follow && !existing) return
    const fresh = existing && transferring(existing) ? await joinDownload(existing, input, follow) : input
    if (fresh && fresh.files.length > 0) await startDownload(owner, fresh)
  })
  enqueues.set(key, next)
  try { await next } finally { if (enqueues.get(key) === next) enqueues.delete(key) }
}

// Files that a stopped download hands to its replacement. One cancelled meanwhile stays out
function leftToStart(item: DownloadedItem | undefined, input: DownloadRequest, added: DownloadRequestFile[]): DownloadRequest {
  const kept = new Set([...(item ? landedIds(item) : []), ...added.map((file) => file.mediaFileId)])
  return { ...input, files: input.files.filter((file) => kept.has(file.mediaFileId)) }
}

// Null when the files joined the running download
async function joinDownload(item: DownloadedItem, input: DownloadRequest, follow: boolean): Promise<DownloadRequest | null> {
  const pending = item.pendingRequest as DownloadRequest | undefined
  if (!pending || !Array.isArray(pending.files)) return input
  const known = new Set([...pending.files, ...item.files].map((file) => file.mediaFileId))
  const added = input.files.filter((file) => !known.has(file.mediaFileId)).map((file) => withVariant(input, file))
  if (added.length === 0 && input.mediaType !== 'playlist') return null
  const target = { ...input, owner: item.owner }
  const missingIds = filesToFetch({ ...input, files: added }, accountItems(item.owner))
  const estimate = missingIds.length > 0 ? await assertFreeSpace(item.owner, missingIds) : {}
  // Decided on the file chain, so a cancel or removal of the item and its linked copies lands wholly before the merge or after it
  const decided = await serialized(async (): Promise<{ fresh: DownloadRequest | null } | { merged?: OwnedDownloadRequest }> => {
    const current = await getItem(item.mediaId, item.owner)
    if (!current || current.storageId !== item.storageId) return { fresh: follow ? null : leftToStart(undefined, input, added) }
    if (!transferring(current)) return { fresh: leftToStart(current, input, added) }
    const linked = linkedFiles(target, added)
    const fetched = added.filter((file) => !linked.some((link) => link.mediaFileId === file.mediaFileId))
    if (fetched.length > 0 && !(await mergePendingFiles(item, fetched, estimate))) return { fresh: leftToStart(current, input, added) }
    if (input.mediaType === 'playlist') await followPlaylist(item, input, linked)
    return { merged: (await getItem(item.mediaId, item.owner))?.pendingRequest as OwnedDownloadRequest | undefined }
  })
  if ('fresh' in decided) return decided.fresh
  const { merged } = decided
  if (added.length > 0 && merged && Array.isArray(merged.files)) {
    void startNativeItemDownload(merged, added).catch((err) => handleNativeStartFailure(merged, err))
  }
  return null
}

async function startDownload(owner: string, input: DownloadRequest): Promise<void> {
  const existing = await getItem(input.mediaId, owner)
  const request: OwnedDownloadRequest = {
    ...input, files: inPlaylistOrder(requestedFiles(existing, input), input), owner, storageId: existing?.storageId ?? generateUUID(),
  }
  const connection = downloadSession(owner)
  const missingIds = filesToFetch(request, accountItems(owner))
  const estimate = await assertFreeSpace(owner, missingIds)

  downloadSession(owner)
  await serialized(async () => {
    const stored = await getItem(request.mediaId, owner)
    // Gone or replaced while the estimate ran, and this request must not bring it back under its old storage
    if (existing && stored?.storageId !== existing.storageId) throw new DownloadCancelledError()
    const kept = inPlaylistOrder(stored?.files ?? [], request)
    const landed = landedIds({ files: kept })
    // Linked only now, since a copy removed while the estimate ran stays in the request and is fetched
    const linked = linkedFiles(request, request.files.filter((file) => !landed.has(file.mediaFileId)))
    await upsertItem({
      owner, storageId: request.storageId,
      mediaId: request.mediaId,
      mediaType: request.mediaType,
      title: request.title,
      libraryId: request.libraryId ?? stored?.libraryId,
      libraryName: request.libraryName,
      certificationAge: request.certificationAge !== undefined ? request.certificationAge : stored?.certificationAge,
      posterUrl: request.posterUrl ?? stored?.posterUrl,
      backdropUrl: request.backdropUrl ?? stored?.backdropUrl,
      detail: stored?.detail,
      seasons: stored?.seasons,
      episodesBySeason: stored?.episodesBySeason,
      cast: stored?.cast,
      // Keeps already-downloaded files, as when adding a season to a series
      files: [...kept, ...linked],
      artwork: stored?.artwork ?? {},
      stills: stored?.stills,
      covers: stored?.covers,
      status: 'queued',
      progress: 0,
      lastError: undefined,
      estimate: estimate ?? undefined,
      downloadedAt: new Date().toISOString(),
      serverUrl: apiBase(connection),
      pendingRequest: request,
    })
  })

  cancelled.delete(request.storageId)
  void startNativeItemDownload(request).catch((err) => handleNativeStartFailure(request, err))
}

async function cancelArtworkJobs(item: Pick<DownloadedItem, 'storageId' | 'mediaId'>): Promise<void> {
  for (const job of await nativeJobsQuiet()) {
    if (artworkSlot(item, job.id) && !TERMINAL.includes(job.state)) {
      await Downloads!.cancel(job.id, false).catch(() => {})
    }
  }
}

// Files that never arrive cancel their still picture too, or the queue would wait for it
async function stopItem({ mediaId, owner, storageId }: ItemKey): Promise<DownloadedItem | undefined> {
  const item = await getItem(mediaId, owner)
  if (!item || item.storageId !== storageId) return undefined
  cancelled.add(item.storageId)
  clearItemProgress(item.storageId)
  const landed = landedIds(item)
  for (const file of pendingFiles(item)) {
    if (landed.has(file.mediaFileId)) continue
    for (const id of [file.mediaFileId, `${file.mediaFileId}-still`]) void Downloads?.cancel(nativeJobId(item, id), false).catch(() => {})
  }
  return item
}

// Catalog flips right away, keeping completed files as a ready item or removing it
export async function cancelDownload(key: ItemKey): Promise<void> {
  await serialized(async () => {
    const item = await stopItem(key)
    if (!item) return
    if (item.files.length > 0) {
      await updateItem(item, finishedPatch())
    } else {
      await cancelArtworkJobs(item)
      await deleteItem(item)
    }
  })
}

// Removed paths leave the disk, a download left with nothing pending is finished, and one left without any file goes
async function takeOutFiles(key: ItemKey, mediaFileIds: string[]): Promise<void> {
  await serialized(async () => {
    for (const path of await removeItemFiles(key, mediaFileIds)) await deleteFileQuiet(path)
    const item = await getItem(key.mediaId, key.owner)
    if (!item || item.storageId !== key.storageId || !nothingPending(item)) return
    if (item.files.length === 0) {
      cancelled.add(item.storageId)
      await cancelArtworkJobs(item)
      await deleteItem(item)
      clearItemProgress(item.storageId)
    } else if (item.status !== 'ready') {
      cancelled.add(item.storageId)
      await updateItem(item, finishedPatch(), (current) => current.status !== 'ready' && nothingPending(current))
    }
  })
  for (const id of mediaFileIds) clearFileProgress(key.storageId, id)
}

// Files leave the pending list before their native jobs stop, so the cancel events that follow find nothing left to do
export async function cancelDownloadFiles(key: ItemKey, mediaFileIds: string[]): Promise<void> {
  const item = await getItem(key.mediaId, key.owner)
  if (!item || item.storageId !== key.storageId) return
  const landed = landedIds(item)
  const ids = pendingFiles(item).map((file) => file.mediaFileId).filter((id) => mediaFileIds.includes(id) && !landed.has(id))
  if (ids.length === 0) return
  await takeOutFiles(item, ids)
  await Promise.all(ids.flatMap((id) => [id, `${id}-still`]).map((id) => Downloads?.cancel(nativeJobId(item, id), false).catch(() => {})))
}

// Paths another download still lists stay on disk, and so does the playback memory of a file that is local there
export async function removeDownloadFiles(key: ItemKey, mediaFileIds: string[]): Promise<void> {
  const item = await getItem(key.mediaId, key.owner)
  if (!item || item.storageId !== key.storageId) return
  const jobIds = new Set(mediaFileIds.flatMap((id) => [nativeJobId(item, id), nativeJobId(item, `${id}-still`)]))
  for (const job of await nativeJobsQuiet()) {
    if (!jobIds.has(job.id)) continue
    if (TERMINAL.includes(job.state)) await acknowledgeNativeJob(job.id)
    else await Downloads!.cancel(job.id, false).catch(() => {})
  }
  await takeOutFiles(item, mediaFileIds)
  forgetUnlisted(item.owner, mediaFileIds)
}

function forgetUnlisted(owner: string, mediaFileIds: string[]): void {
  const held = heldFileIds(owner)
  forgetDownloadProgress(owner, mediaFileIds.filter((id) => !held.has(id)))
}

function finishedPatch(): Partial<DownloadedItem> {
  return {
    status: 'ready',
    progress: 100,
    reason: undefined,
    estimate: undefined,
    downloadedAt: new Date().toISOString(),
    pendingRequest: undefined,
  }
}

const SELF_RESUMING: ReadonlySet<DownloadFailureReason> = new Set(['network', 'interrupted', 'metered'])

// Only an item that still holds its request can be retried. A parked item waiting on something that clears by itself needs no button
export function canRetryDownload(item: DownloadedItem): boolean {
  const request = item.pendingRequest as DownloadRequest | undefined
  if (!request?.mediaId || !Array.isArray(request.files)) return false
  return item.status === 'error' || (item.status === 'queued' && item.reason != null && !SELF_RESUMING.has(item.reason))
}

// Failed items enqueue again with the files still missing, and parked ones get the reconcile the next foreground would run
export async function retryDownload(item: DownloadedItem): Promise<void> {
  if (!canRetryDownload(item)) throw new Error(t('downloads.retryUnavailable'))
  if (item.status !== 'error') {
    await resumeIncompleteDownloads()
    return
  }
  if (item.mediaType === 'playlist') {
    await enqueueDownload(item.pendingRequest as DownloadRequest)
    return
  }
  await followReplacedFiles(item.mediaId, await fetchQuiet(detailPath(item), item.owner))
  // Gone, finished or already retried while the server was asked
  const current = await getItem(item.mediaId, item.owner)
  if (current?.storageId !== item.storageId || current.status !== 'error') return
  await enqueueDownload(current.pendingRequest as DownloadRequest)
}

// Hands the copies and positions of files the server replaced to the ids it lists now. A file still being fetched keeps its id, since its native job goes by it
export async function followReplacedFiles(mediaId: string, detail: unknown): Promise<void> {
  const owner = connectionScope()
  if (!Downloads || !owner || !detail) return
  await serialized(async () => {
    const item = await getItem(mediaId, owner)
    if (!item) return
    const found = Object.entries(replacedFiles(item, detail))
    if (found.length === 0) return
    const landed = landedIds(item)
    const running = new Set((await nativeJobsQuiet()).filter((job) => !TERMINAL.includes(job.state)).map((job) => job.id))
    const ids = Object.fromEntries(found.filter(([id]) => landed.has(id) || !(transferring(item) || running.has(nativeJobId(item, id)))))
    if (Object.keys(ids).length === 0) return
    await renameItemFiles(item, ids, detail)
    await renameDownloadProgress(owner, ids)
    // Half a transfer cannot resume once its file is gone from the server
    const partial = Object.keys(ids).filter((id) => !landed.has(id)).map((id) => nativeJobId(item, id))
    if (partial.length === 0) return
    for (const file of await listFiles(OFFLINE_MEDIA_DIR)) {
      if (file.name.endsWith('.part') && partial.some((id) => file.name.startsWith(id))) await deleteFileQuiet(file.path)
    }
  }).catch(() => {})
}

// Reconciles against the native downloader, then fetches subtitle files still missing. Server requests here are idempotent, so running it again is safe
export async function resumeIncompleteDownloads(): Promise<void> {
  if (!Downloads) return
  await reconcileNativeDownloads()
  void healSubtitlesInBackground().catch(() => {})
}

// Short, since a pass that cannot reach the server ends at its first request
const SUBTITLE_STATUS_TIMEOUT_MS = 10_000
// Matches the server's own limit for extracting one track
const SUBTITLE_PREPARING_BUDGET_MS = 30 * 60_000

type SubtitleOutcome = 'unreachable' | 'failed' | StoredSubtitles

function serverUnreachable(err: unknown): boolean {
  return apiErrorStatus(err) === undefined || (err as { refused?: boolean }).refused !== true
}

async function authorizedHeaders(connection: Connection): Promise<Record<string, string>> {
  return { Authorization: `Bearer ${connection.deviceToken}`, 'X-Matinee-Device': await ensureDeviceId() }
}

// The status answer lists the text subtitles on the timeline of the delivered variant
async function fetchOfflineSubtitles(item: Pick<DownloadedItem, 'owner'>, file: DownloadedFile, stored: DownloadedSubtitle[]): Promise<SubtitleOutcome> {
  let connection: Connection
  let data: { subtitles?: unknown } | undefined
  try {
    connection = downloadSession(item.owner)
    data = await request<{ subtitles?: unknown }>(`/downloads/status/${file.mediaFileId}${variantQuery(file)}`, {
      timeoutMs: SUBTITLE_STATUS_TIMEOUT_MS,
    }, connection)
  } catch (err) {
    if (err instanceof DownloadCancelledError) return 'unreachable'
    return serverUnreachable(err) ? 'unreachable' : 'failed'
  }
  const sources = parseServerSubtitles(data?.subtitles)
  if (!sources) return 'failed'
  const headers = await authorizedHeaders(connection)
  return storeSubtitles(file.localPath, sources, {
    fetchText: async (url) => {
      const target = subtitleRequestUrl(apiBase(connection), url)
      if (!target) throw new Error(`subtitle url outside the server: ${url}`)
      downloadSession(item.owner)
      const response = await readResponse(target, { headers }, HTTP_TIMEOUT_MS)
      if (response.status === 202) throw new SubtitlePreparing(15)
      if (!response.ok) throw new Error(`subtitle answered HTTP ${response.status}`)
      return response.body
    },
    write: writeTextFile,
    remove: deleteFileQuiet,
  }, stored)
}

// False when the server could not be reached, which ends the pass without charging the file an attempt
async function healFileSubtitles(item: DownloadedItem, file: DownloadedFile): Promise<boolean> {
  const deadline = Date.now() + SUBTITLE_PREPARING_BUDGET_MS
  let stored = file.subtitles ?? []
  for (;;) {
    const outcome = await fetchOfflineSubtitles(item, file, stored)
    if (outcome === 'unreachable') return false
    const attempts = (file.subtitleAttempts ?? 0) + 1
    if (outcome === 'failed') {
      await updateItemFile(item, file.localPath, { subtitlesRetryAt: Date.now() + subtitleRetryDelayMs(attempts), subtitleAttempts: attempts })
      return true
    }
    stored = outcome.subtitles
    const current = await getItem(item.mediaId, item.owner)
    if (current?.storageId !== item.storageId || !current.files.some((f) => f.localPath === file.localPath)) {
      for (const subtitle of stored) await deleteFileQuiet(subtitle.localPath)
      return true
    }
    if (outcome.missing === 0) {
      await updateItemFile(item, file.localPath, { subtitles: stored, subtitlesRetryAt: undefined, subtitleAttempts: undefined })
      return true
    }
    const preparing = outcome.preparingSeconds !== undefined
    if (preparing && Date.now() < deadline) {
      const waitMs = Math.min(Math.max(outcome.preparingSeconds!, 5), 60) * 1000
      await updateItemFile(item, file.localPath, { subtitles: stored, subtitlesRetryAt: Date.now() + waitMs })
      await new Promise((resolve) => setTimeout(resolve, waitMs))
      continue
    }
    // Time the server spends extracting says nothing against the track, so it costs no attempt
    await updateItemFile(item, file.localPath, preparing
      ? { subtitles: stored, subtitlesRetryAt: Date.now() + subtitleRetryDelayMs(1) }
      : { subtitles: stored, subtitlesRetryAt: Date.now() + subtitleRetryDelayMs(attempts), subtitleAttempts: attempts })
    return true
  }
}

// Kids mode hides items the server would answer 404 for, so they wait until it ends. Playlists hold music only
async function healSubtitles(): Promise<void> {
  for (const item of getCatalogSnapshot()) {
    if (isAudioType(item.mediaType) || item.mediaType === 'playlist') continue
    for (const file of item.files) {
      if (!file.localPath || !subtitlesWanted(file, Date.now())) continue
      if (!(await healFileSubtitles(item, file))) return
    }
  }
}

// Detached from the reconcile and the completion that ask for it, one pass at a time
const healSubtitlesInBackground = serialCheck(healSubtitles)

async function ensureActive(request: OwnedDownloadRequest): Promise<DownloadedItem> {
  downloadSession(request.owner)
  if (cancelled.has(request.storageId)) throw new DownloadCancelledError()
  const item = await getItem(request.mediaId, request.owner)
  if (!item || item.storageId !== request.storageId) throw new DownloadCancelledError()
  return item
}

// Runs once every file landed, and the ensureActive guard keeps a racing cancel from resurrecting a removed item
async function finishItem(request: OwnedDownloadRequest): Promise<void> {
  await cacheMetadata(request)
  await ensureActive(request)
  await updateItem(request, finishedPatch(), nothingPending)
}

// Favorites have no playlist row, so their tracks come in pages and the entry is made up the way the playlists page shows it
async function fetchPlaylistDetail(request: OwnedDownloadRequest): Promise<{ playlist: unknown; tracks: unknown[] } | undefined> {
  if (request.mediaId !== FAVORITES_ID) {
    const data = await fetchQuiet<{ playlist?: unknown; tracks?: unknown[] }>(`/playlists/${request.mediaId}`, request.owner)
    return data?.playlist ? { playlist: data.playlist, tracks: Array.isArray(data.tracks) ? data.tracks : [] } : undefined
  }
  const tracks: unknown[] = []
  for (let page = 1; ; page++) {
    const rows = await fetchQuiet<unknown[] | null>(`/music/favorites?page=${page}&limit=${FAVORITES_PAGE}`, request.owner)
    if (rows === undefined) return undefined
    const list = Array.isArray(rows) ? rows : []
    tracks.push(...list)
    if (list.length < FAVORITES_PAGE) break
  }
  return { playlist: { id: FAVORITES_ID, name: request.title, is_public: false, owner: false, track_count: tracks.length }, tracks }
}

async function cacheMetadata(request: OwnedDownloadRequest): Promise<void> {
  try {
    if (request.mediaType === 'playlist') {
      const detail = await fetchPlaylistDetail(request)
      if (!detail) return
      const requested = request.files.map((file) => file.mediaFileId)
      const tracks = coveredTracks(await getItem(request.mediaId, request.owner), requested, detail.tracks as Partial<RawTrack>[])
      await updateItem(request, { detail: { ...detail, tracks } })
      return
    }
    const detail = await fetchQuiet<unknown>(detailPath(request), request.owner)
    const cast = await fetchQuiet<{ cast?: unknown[] }>(`/media/${request.mediaId}/cast`, request.owner)
    let seasons: unknown[] | undefined
    const episodesBySeason: Record<string, unknown[]> = {}
    if (isSeriesType(request.mediaType)) {
      const seasonsData = await fetchQuiet<Array<{ season_number: number }> | { seasons?: Array<{ season_number: number }> }>(
        `/tv/${request.mediaId}/seasons`, request.owner)
      const seasonList = Array.isArray(seasonsData) ? seasonsData : seasonsData?.seasons
      seasons = seasonList
      for (const season of seasonList ?? []) {
        const eps = await fetchQuiet<unknown[] | { episodes?: unknown[] }>(
          `/tv/${request.mediaId}/seasons/${season.season_number}/episodes`, request.owner)
        const episodeList = Array.isArray(eps) ? eps : eps?.episodes
        if (episodeList) episodesBySeason[String(season.season_number)] = episodeList
      }
    }
    // Only what the server answered is written, so a failed request never empties what an earlier download stored
    const stored = await getItem(request.mediaId, request.owner)
    const patch: Partial<DownloadedItem> = {}
    if (detail !== undefined) patch.detail = detail
    if (cast?.cast) patch.cast = cast.cast
    if (seasons) patch.seasons = seasons
    if (Object.keys(episodesBySeason).length > 0) patch.episodesBySeason = { ...stored?.episodesBySeason, ...episodesBySeason }
    const media = detail as { certification_age?: unknown; library_id?: unknown } | undefined
    if (media) {
      patch.certificationAge = typeof media.certification_age === 'number' ? media.certification_age : null
      if (!request.libraryId && typeof media.library_id === 'string') patch.libraryId = media.library_id
    }
    await updateItem(request, patch)
  } catch {}
}

// Backfills the detail and the remote art addresses a cut-short tail left out, taking the cached detail payload when the request had none
export async function healOfflineItems(): Promise<void> {
  if (!Downloads) return
  await loadCatalog()
  for (const item of getOwnedSnapshot()) {
    if (item.status !== 'ready') continue
    try {
      await healItem(item)
    } catch {
      continue
    }
  }
}

async function healItem(item: DownloadedItem): Promise<void> {
  if (!item.detail) {
    await cacheMetadata({
      owner: item.owner, storageId: item.storageId, mediaId: item.mediaId, mediaType: item.mediaType,
      title: item.title, libraryId: item.libraryId, libraryName: item.libraryName, files: [],
    })
  }
  const current = (await getItem(item.mediaId, item.owner)) ?? item
  const detail = current.detail as { poster_url?: string | null; backdrop_url?: string | null } | undefined
  const posterUrl = current.posterUrl ?? detail?.poster_url ?? undefined
  const backdropUrl = current.backdropUrl ?? detail?.backdrop_url ?? undefined
  if (posterUrl !== current.posterUrl || backdropUrl !== current.backdropUrl) {
    await updateItem(current, { posterUrl, backdropUrl })
  }
}

export async function removeDownload(key: ItemKey): Promise<void> {
  const item = await serialized(async () => {
    const stopped = await stopItem(key)
    if (!stopped) return undefined
    await cancelArtworkJobs(stopped)
    await deleteItem(stopped)
    return stopped
  })
  if (item) forgetUnlisted(item.owner, item.files.map((file) => file.mediaFileId))
}

let nativeSubscriptions: { remove: () => void }[] = []

// Contexts come from the catalog's pendingRequest rather than module state, so events after an app restart still resolve
export function attachNativeListeners(): () => void {
  if (!Downloads || nativeSubscriptions.length > 0) return () => {}
  nativeSubscriptions = [
    Downloads.addListener('downloadProgress', (event) => {
      void handleNativeProgress(event).catch(() => {})
    }),
    Downloads.addListener('downloadCompleted', (event) => {
      void handleNativeCompleted(event).catch(() => {})
    }),
    Downloads.addListener('downloadFailed', (event) => {
      void handleNativeFailed(event).catch(() => {})
    }),
    Downloads.addListener('downloadCancelled', (event) => {
      void handleNativeCancelled(event.id, event.retryable).catch(() => {})
    }),
    Downloads.addListener('downloadResumed', (event) => {
      void handleNativeResumed(event.id).catch(() => {})
    }),
  ]
  return () => {
    for (const subscription of nativeSubscriptions) subscription.remove()
    nativeSubscriptions = []
  }
}

function requestContext(item: DownloadedItem | undefined, fileId: string): { request: OwnedDownloadRequest; file: DownloadRequestFile } | null {
  const request = item?.pendingRequest as OwnedDownloadRequest | undefined
  if (!request?.files) return null
  const file = request.files.find((f) => nativeJobId(request, f.mediaFileId) === fileId)
  if (!file) return null
  return { request, file }
}

// User cancel mid-start is not a failure
async function handleNativeStartFailure(request: OwnedDownloadRequest, err: unknown): Promise<void> {
  if (err instanceof DownloadCancelledError) {
    cancelled.delete(request.storageId)
    return
  }
  await updateItem(request, {
    status: 'error',
    reason: undefined,
    lastError: err instanceof Error ? err.message : String(err),
  }).catch(() => {})
}

// Headers only live in native memory, so a job restored after process death gets them from here
async function nativeHeaders(owner: string): Promise<Record<string, string>> {
  return authorizedHeaders(downloadSession(owner))
}

// Server art only, since the device token must never reach another host
function artworkJob(
  request: OwnedDownloadRequest,
  connection: Connection,
  headers: Record<string, string>,
  key: string,
  path: string | null | undefined,
  width?: number,
): NativeDownloadJob | null {
  const artDir = absolutePath(OFFLINE_ART_DIR)
  if (!path || !path.startsWith('/') || !artDir) return null
  const url = `${connection.baseUrl}${path}${width ? `${path.includes('?') ? '&' : '?'}w=${width}` : ''}`
  return {
    id: nativeJobId(request, key),
    owner: request.owner,
    mediaId: request.mediaId,
    itemTitle: request.title,
    fileIndex: 1,
    totalFiles: 1,
    statusUrl: '',
    downloadUrl: url,
    cancelUrl: '',
    cancelBody: '',
    prepareUrl: '',
    prepareBody: '',
    headers,
    destDir: artDir,
    container: 'jpg',
    needsPolling: false,
    artwork: true,
  }
}

// Each episode has a still of its own, while the tracks of a playlist share one cover per album
function frameArt(request: OwnedDownloadRequest, files: DownloadRequestFile[], stored: DownloadedItem | undefined): Array<[string, string | undefined]> {
  if (request.mediaType !== 'playlist') {
    return files.filter((file) => !stored?.stills?.[file.mediaFileId]).map((file) => [`${file.mediaFileId}-still`, file.stillUrl])
  }
  const covers = new Map<string, string>()
  for (const file of files) {
    if (file.albumId && file.stillUrl && !stored?.covers?.[file.albumId] && !covers.has(file.albumId)) covers.set(file.albumId, file.stillUrl)
  }
  return [...covers].map(([albumId, url]) => [`${albumId}-cover`, url])
}

// Each file is prepared when its turn comes, so an album does not fill the render queue of the server
async function startNativeItemDownload(request: OwnedDownloadRequest, joined?: DownloadRequestFile[]): Promise<void> {
  await ensureActive(request)
  await syncSessionContext()
  await ensureActive(request)
  // Stays 'queued' until the native worker reaches this item, or every enqueued item reads "downloading 0%"
  if (!joined) await updateItem(request, { status: 'queued', progress: 0, lastError: undefined, reason: undefined })

  const destDir = absolutePath(OFFLINE_MEDIA_DIR)
  if (!destDir) throw new Error('offline storage unavailable')
  const connection = downloadSession(request.owner)
  const headers = await nativeHeaders(request.owner)

  const stored = await getItem(request.mediaId, request.owner)
  const landed = landedIds(stored ?? { files: [] })
  const wanted = joined ?? request.files
  const pending = wanted.filter((file) => !landed.has(file.mediaFileId))

  // Playlists hold plain audio, which has no track list worth a request per file
  if (pending.length > 0 && request.mediaType !== 'playlist') {
    const lists: Record<string, Partial<DownloadRequestFile>> = {}
    for (const file of pending) {
      await ensureActive(request)
      if (file.tracks !== undefined) continue
      const tracks = await fetchQuiet(`/media-files/${file.mediaFileId}/tracks`, request.owner)
      if (tracks !== undefined) lists[file.mediaFileId] = { tracks }
    }
    await ensureActive(request)
    // The track lists have to survive an app restart for completion and reconcile to read
    await patchPendingFiles(request, lists)
  }

  const active = new Set((await nativeJobsQuiet()).filter((job) => !TERMINAL.includes(job.state)).map((job) => job.id))
  const art = [
    stored?.artwork.poster ? null : artworkJob(request, connection, headers, `${request.mediaId}-poster`, request.posterUrl ?? stored?.posterUrl),
    stored?.artwork.backdrop ? null : artworkJob(request, connection, headers, `${request.mediaId}-backdrop`, request.backdropUrl ?? stored?.backdropUrl),
    ...frameArt(request, wanted, stored).map(([key, url]) => artworkJob(request, connection, headers, key, url, ART_PIXELS)),
  ].filter((job): job is NativeDownloadJob => job != null && !active.has(job.id))

  const api = apiBase(connection)
  const queue = request.files.filter((file) => !landed.has(file.mediaFileId))
  const jobs: NativeDownloadJob[] = pending.map((file) => {
    const variant = fileVariant(request, file)
    const query = variantQuery(variant)
    const body = JSON.stringify(variantBody(file.mediaFileId, variant))
    return {
      id: nativeJobId(request, file.mediaFileId),
      owner: request.owner,
      mediaId: request.mediaId,
      itemTitle: request.title,
      fileIndex: queue.findIndex((entry) => entry.mediaFileId === file.mediaFileId) + 1,
      totalFiles: queue.length,
      statusUrl: `${api}/downloads/status/${file.mediaFileId}${query}`,
      downloadUrl: `${api}/media-files/${file.mediaFileId}/download${query}`,
      cancelUrl: `${api}/downloads/cancel`,
      cancelBody: body,
      prepareUrl: `${api}/downloads/prepare`,
      prepareBody: body,
      headers,
      destDir,
      container: 'mp4',
      needsPolling: true,
      artwork: false,
    }
  })
  const current = await ensureActive(request)
  // Files cancelled while this start was under way get no job
  const open = new Set(pendingFiles(current).filter((file) => !landedIds(current).has(file.mediaFileId))
    .map((file) => nativeJobId(request, file.mediaFileId)))
  const sent = [...art, ...jobs.filter((job) => open.has(job.id))]
  if (sent.length > 0) {
    await Downloads!.enqueue(sent)
    if (request.owner !== connectionScope()) {
      await Promise.all(sent.map((job) => Downloads!.cancel(job.id, true).catch(() => {})))
      throw new DownloadCancelledError()
    }
  }
  // Every file can be on the device already, as with a playlist of tracks other downloads hold, and its art still goes out first
  if (pending.length === 0) {
    await finishItem(request)
    return
  }
  // Asked again with every enqueue, so an episode added to a series later is on the offline page too
  await cacheMetadata(request)
}

async function acknowledgeNativeJob(id: string): Promise<void> {
  try { await Downloads!.acknowledge([id]) } catch {}
}

// Interrupted jobs keep their partial transfer, and the item waits queued with its reason for the next foreground reconcile
async function parkNativeJob(fileId: string, reason: DownloadFailureReason): Promise<void> {
  const item = nativeItem(fileId)
  const ctx = item && !artworkSlot(item, fileId) ? requestContext(item, fileId) : null
  if (item && ctx) {
    clearFileProgress(item.storageId, ctx.file.mediaFileId)
    await updateItem(item, { status: 'queued', reason }, transferring)
  }
  await acknowledgeNativeJob(fileId)
}

// Cancel in the notification arrives once per file, while a file the app took out of the pending list itself is only acknowledged
async function handleNativeCancelled(fileId: string, retryable = false): Promise<void> {
  if (retryable) {
    await parkNativeJob(fileId, 'interrupted')
    return
  }
  const item = nativeItem(fileId)
  const ctx = item && !artworkSlot(item, fileId) && item.owner === connectionScope() ? requestContext(item, fileId) : null
  if (item && ctx && !landedIds(item).has(ctx.file.mediaFileId)) await takeOutFiles(item, [ctx.file.mediaFileId])
  await acknowledgeNativeJob(fileId)
}

// Parked jobs that went back to the native queue may wait behind another item without a tick, so the item stops naming the reason it waited
async function handleNativeResumed(fileId: string): Promise<void> {
  const item = nativeItem(fileId)
  if (!item || artworkSlot(item, fileId) || !requestContext(item, fileId)) return
  await updateItem(item, { reason: undefined }, (current) => current.status === 'queued' && current.reason != null)
}

// Ticks feed the live store only. The catalog hears of the first one, which turns a queued item into a downloading one
async function handleNativeProgress(event: DownloadProgressEvent): Promise<void> {
  const item = nativeItem(event.id)
  const ctx = item && transferring(item) ? requestContext(item, event.id) : null
  if (!item || !ctx || landedIds(item).has(ctx.file.mediaFileId)) return
  setFileProgress(item.storageId, ctx.file.mediaFileId, { phase: event.phase, percent: event.progress * 100 })
  if (item.status === 'queued') {
    await updateItem(item, { status: 'downloading', reason: undefined }, (current) => current.status === 'queued')
  }
}

// Track list the start could not fetch is asked for before the completion joins the file chain, so a slow server holds back no cancel or enqueue
async function handleNativeCompleted(event: DownloadCompletedEvent): Promise<void> {
  const item = nativeItem(event.id)
  const ctx = item && item.mediaType !== 'playlist' && !artworkSlot(item, event.id) ? requestContext(item, event.id) : null
  let tracks: unknown
  if (item && ctx && ctx.file.tracks === undefined && !landedIds(item).has(ctx.file.mediaFileId)) {
    tracks = await fetchQuiet(`/media-files/${ctx.file.mediaFileId}/tracks`, ctx.request.owner)
  }
  await serialized(() => applyNativeCompletion(event, tracks))
}

function finalName(event: Pick<DownloadCompletedEvent, 'id' | 'finalPath' | 'container'>): string {
  return (event.finalPath ? event.finalPath.split('/').pop() : undefined) || `${event.id}.${event.container || 'mp4'}`
}

async function applyNativeCompletion(event: DownloadCompletedEvent, tracks: unknown): Promise<void> {
  const item = nativeItem(event.id)
  if (!item) {
    await acknowledgeNativeJob(event.id)
    return
  }
  const slot = artworkSlot(item, event.id)
  if (slot) {
    const path = `${OFFLINE_ART_DIR}/${finalName(event)}`
    if (slot.kind !== 'cover') {
      await updateItemArtwork(item, slot.kind === 'still' ? { stills: { [slot.mediaFileId]: path } } : { [slot.kind]: path })
    } else if ([...item.files, ...pendingFiles(item)].some((file) => file.albumId === slot.albumId)) {
      await updateItem(item, { covers: { ...item.covers, [slot.albumId]: path } })
    } else {
      await deleteFileQuiet(path)
    }
    await acknowledgeNativeJob(event.id)
    return
  }
  const localPath = `${OFFLINE_MEDIA_DIR}/${finalName(event)}`
  // Copies of a replaced file go by another id than their job, and only the path still tells that they landed
  if (item.files.some((f) => f.localPath === localPath || nativeJobId(item, f.mediaFileId) === event.id)) {
    await updateItem(item, { files: item.files })
    await acknowledgeNativeJob(event.id)
    return
  }
  const ctx = requestContext(item, event.id)
  if (!ctx) {
    // The download was cancelled or finished as this file landed, and no catalog entry will ever point at it
    await deleteFileQuiet(localPath)
    await acknowledgeNativeJob(event.id)
    return
  }
  clearFileProgress(item.storageId, ctx.file.mediaFileId)
  const downloaded = buildDownloadedFile(ctx.file, fileVariant(ctx.request, ctx.file), {
    localPath,
    sizeBytes: event.sizeBytes,
    container: event.container || 'mp4',
    tracks: ctx.file.tracks ?? tracks,
  })
  const files = [...item.files, downloaded]
  await updateItem(item, { files })
  await acknowledgeNativeJob(event.id)
  void healSubtitlesInBackground().catch(() => {})
  if (nothingPending({ ...item, files })) await updateItem(item, finishedPatch(), nothingPending)
}

async function handleNativeFailed(event: DownloadFailedEvent): Promise<void> {
  const item = nativeItem(event.id)
  const ctx = item && item.status !== 'ready' && !artworkSlot(item, event.id) ? requestContext(item, event.id) : null
  if (!item || !ctx) {
    await acknowledgeNativeJob(event.id)
    return
  }
  if (event.retryable) {
    await parkNativeJob(event.id, event.reason ?? 'interrupted')
    return
  }
  clearFileProgress(item.storageId, ctx.file.mediaFileId)
  // pendingRequest stays on the item so a retry re-enqueues only the missing files as a Range resume
  await updateItem(item, { status: 'error', reason: event.reason, lastError: event.error })
  await acknowledgeNativeJob(event.id)
}

// Applies terminal jobs the app missed while it was not running, re-enqueues interrupted items as a Range resume and finishes cut-short tails
async function reconcileNativeDownloads(): Promise<void> {
  await loadCatalog()
  let jobs: NativeJobState[] = []
  try {
    jobs = (await Downloads!.getState()).jobs ?? []
  } catch {}

  const owner = connectionScope()
  for (const job of jobs) {
    const item = nativeItem(job.id)
    if (!item) {
      if (TERMINAL.includes(job.state)) await acknowledgeNativeJob(job.id)
      else await Downloads!.cancel(job.id, true).catch(() => {})
      continue
    }
    if (item.owner !== owner && !TERMINAL.includes(job.state)) {
      await Downloads!.cancel(job.id, true).catch(() => {})
      continue
    }
    try {
      switch (job.state) {
        case 'completed':
          await handleNativeCompleted({ id: job.id, mediaId: job.mediaId, finalPath: job.finalPath ?? '', sizeBytes: job.sizeBytes, container: job.container })
          break
        case 'cancelled':
          await handleNativeCancelled(job.id, job.retryable)
          break
        case 'failed':
          await handleNativeFailed({ id: job.id, mediaId: job.mediaId, error: job.error ?? 'download failed', reason: job.reason, retryable: job.retryable })
          break
        default: {
          const ctx = artworkSlot(item, job.id) || !transferring(item) ? null : requestContext(item, job.id)
          // Progress sent while the app was away is lost, so it starts again from the native state
          if (ctx && !job.reason && (job.state === 'preparing' || job.state === 'transferring')) {
            setFileProgress(item.storageId, ctx.file.mediaFileId, { phase: job.state, percent: job.progress * 100 })
          } else if (ctx) {
            clearFileProgress(item.storageId, ctx.file.mediaFileId)
          }
          // Native waits out a retryable failure by itself, and the item shows why it is waiting
          if (!artworkSlot(item, job.id) && item.reason !== job.reason && (item.status === 'queued' || job.reason)) {
            await updateItem(item, job.reason ? { status: 'queued', reason: job.reason } : { reason: undefined })
          }
          break
        }
      }
    } catch {}
  }

  if (owner && jobs.some((job) => job.owner === owner && !TERMINAL.includes(job.state))) {
    try {
      await syncSessionContext()
      await Downloads!.refreshHeaders(owner, await nativeHeaders(owner))
    } catch {}
  }

  const active = new Set(jobs.filter((job) => !TERMINAL.includes(job.state)).map((job) => job.id))
  for (const item of getOwnedSnapshot()) {
    if (!transferring(item)) continue
    const request = item.pendingRequest as OwnedDownloadRequest | undefined
    if (!request?.mediaId || !Array.isArray(request.files)) {
      await updateItem(item, { status: 'error' })
      continue
    }
    const missing = request.files.filter((f) => !item.files.some((e) => e.mediaFileId === f.mediaFileId))
    if (missing.length === 0) {
      // All files landed but the finishing tail was interrupted
      await finishItem(request).catch((err) => {
        if (!(err instanceof DownloadCancelledError)) throw err
      })
      continue
    }
    const idle = missing.filter((f) => !active.has(nativeJobId(item, f.mediaFileId)))
    if (idle.length === 0) continue
    cancelled.delete(item.storageId)
    // Files that joined a running download and lost their start get jobs of their own, which leaves the running ones alone
    void startNativeItemDownload(request, idle.length < missing.length ? idle : undefined).catch((err) => handleNativeStartFailure(request, err))
  }
}
