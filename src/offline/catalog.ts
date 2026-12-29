// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Catalog of downloaded media, one JSON document loaded into memory once and written back on every change

import { connectionScope } from '../api'
import { progressScope } from '../progressQueueCore'
import { OFFLINE_DIR, deleteFileQuiet, readJsonFile, writeJsonFile, writeTextFile } from './files'
import { pendingFiles } from './fileStates'
import { getKidsPolicy, kidsAllowsMedia, kidsPolicyVersion, loadKidsPolicies, subscribeKidsPolicy, type KidsPolicy } from './kidsPolicy'
import type { DownloadRequest, DownloadRequestFile, DownloadedFile, DownloadedItem, ItemKey } from './types'

const CATALOG_PATH = `${OFFLINE_DIR}/catalog.json`
const DAMAGED_PATH = `${OFFLINE_DIR}/catalog-damaged.json`

interface CatalogDocument {
  items: DownloadedItem[]
}

let catalog: CatalogDocument | null = null
let loadPromise: Promise<CatalogDocument> | null = null
let reloadRequired = false
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((fn) => {
    try {
      fn()
    } catch {}
  })
}

subscribeKidsPolicy(() => notify())

export function subscribeCatalog(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function validItem(value: unknown): value is DownloadedItem {
  if (!value || typeof value !== 'object') return false
  const item = value as DownloadedItem
  return typeof item.mediaId === 'string' && typeof item.title === 'string' && typeof item.mediaType === 'string' &&
    Array.isArray(item.files) && item.files.every((file) => file && typeof file.mediaFileId === 'string' &&
      typeof file.localPath === 'string' && Number.isFinite(file.sizeBytes) && file.sizeBytes >= 0) &&
    item.artwork != null && typeof item.artwork === 'object' && !Array.isArray(item.artwork) &&
    ['queued', 'downloading', 'ready', 'error'].includes(item.status)
}

// Includes records of signed-out accounts, which persistence and storage maintenance still need
export function getStoredItems(): DownloadedItem[] {
  return catalog?.items ?? []
}

async function loadDocument(): Promise<CatalogDocument> {
  if (catalog && !reloadRequired) return catalog
  if (!loadPromise) {
    loadPromise = (async () => {
      await loadKidsPolicies()
      let stored: CatalogDocument | null = null
      let damaged = false
      let raw: string | undefined
      try {
        stored = await readJsonFile<CatalogDocument>(CATALOG_PATH)
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error
        damaged = true
        raw = (error as SyntaxError & { raw?: string }).raw
      }
      const items = Array.isArray(stored?.items) ? stored.items.filter(validItem) : []
      damaged ||= stored != null && (!Array.isArray(stored.items) || items.length !== stored.items.length)
      if (damaged) await writeTextFile(DAMAGED_PATH, raw ?? JSON.stringify(stored))
      const next = { items }
      if (!stored || damaged) await writeJsonFile(CATALOG_PATH, next)
      catalog = next
      reloadRequired = false
      return catalog
    })().catch((error) => { loadPromise = null; throw error })
  }
  return loadPromise
}

export async function loadCatalog(): Promise<CatalogDocument> {
  await loadDocument()
  notify()
  return { items: getCatalogSnapshot() }
}

// Items cached before the certification was stored on the item still carry it in their detail payload
function downloadedItemAllowed(item: DownloadedItem, policy: KidsPolicy | null): boolean {
  const detail = (item.detail ?? {}) as { certification_age?: unknown; library_id?: unknown }
  const certificationAge = item.certificationAge !== undefined
    ? item.certificationAge
    : typeof detail.certification_age === 'number' ? detail.certification_age : null
  const libraryId = item.libraryId ?? (typeof detail.library_id === 'string' ? detail.library_id : null)
  return kidsAllowsMedia(policy, { mediaType: item.mediaType, libraryId, certificationAge })
}

const visiblePlaylists = new WeakMap<DownloadedItem, { policyVersion: number; item: DownloadedItem | null }>()

// Playlists span libraries, so each track landed or pending is judged by its own, and one still queued stays visible while a pending track passes
function visiblePlaylist(item: DownloadedItem, policy: KidsPolicy | null, policyVersion: number): DownloadedItem | null {
  if (!policy?.active && !policy?.pending) return item
  const cached = visiblePlaylists.get(item)
  if (cached?.policyVersion === policyVersion) return cached.item
  const allowed = (file: { libraryId?: string }) => kidsAllowsMedia(policy, { mediaType: 'music', libraryId: file.libraryId })
  const files = item.files.filter(allowed)
  const request = item.pendingRequest as DownloadRequest | undefined
  const queued = pendingFiles(item)
  const stillQueued = queued.filter(allowed)
  const visible = files.length === 0 && stillQueued.length === 0 ? null
    : files.length === item.files.length && stillQueued.length === queued.length ? item
    : { ...item, files, ...(Array.isArray(request?.files) ? { pendingRequest: { ...request, files: stillQueued } } : {}) }
  visiblePlaylists.set(item, { policyVersion, item: visible })
  return visible
}

let snapshotOwner: string | null = null
let snapshotSource: DownloadedItem[] | undefined
let snapshotPolicy: number | undefined
let snapshot: DownloadedItem[] = []

// What the signed-in account may see right now, so kids mode hides what it would refuse online
export function getCatalogSnapshot(): DownloadedItem[] {
  const owner = connectionScope()
  const policyVersion = kidsPolicyVersion()
  if (owner !== snapshotOwner || catalog?.items !== snapshotSource || policyVersion !== snapshotPolicy) {
    snapshotOwner = owner
    snapshotSource = catalog?.items
    snapshotPolicy = policyVersion
    const policy = getKidsPolicy(owner)
    snapshot = owner ? (catalog?.items ?? []).flatMap((item) => {
      if (item.owner !== owner) return []
      const visible = item.mediaType === 'playlist' ? visiblePlaylist(item, policy, policyVersion) : downloadedItemAllowed(item, policy) ? item : null
      return visible ? [visible] : []
    }) : []
  }
  return snapshot
}

export function getCoverSnapshot(albumId: string): string | undefined {
  const items = getCatalogSnapshot()
  return items.find((item) => item.mediaType !== 'playlist' && item.mediaId === albumId && item.artwork.poster)?.artwork.poster ??
    items.find((item) => item.covers?.[albumId])?.covers?.[albumId]
}

// Every download of the signed-in account whatever kids mode hides, for resuming and repairing them
export function getOwnedSnapshot(): DownloadedItem[] {
  const owner = connectionScope()
  return owner ? (catalog?.items ?? []).filter((item) => item.owner === owner) : []
}

// Media files the account has a copy of, whatever kids mode shows right now
export function heldFileIds(owner: string): Set<string> {
  return new Set((catalog?.items ?? []).filter((item) => item.owner === owner)
    .flatMap((item) => item.files.filter((file) => file.localPath).map((file) => file.mediaFileId)))
}

// Each update starts from the preceding durable catalog, and one that hands back the same array writes nothing
let writeChain: Promise<void> = Promise.resolve()

async function commit(update: (items: DownloadedItem[]) => DownloadedItem[]) {
  const write = writeChain
    .catch(() => {})
    .then(async () => {
      const doc = await loadDocument()
      const items = update(doc.items)
      if (items === doc.items) return
      const next = { items }
      await writeJsonFile(CATALOG_PATH, next)
      catalog = next
    })
  writeChain = write.catch(() => {})
  try {
    await write
  } catch (err) {
    reloadRequired = true
    loadPromise = null
    throw err
  }
  notify()
}

export async function getItem(mediaId: string, owner = connectionScope()): Promise<DownloadedItem | undefined> {
  const doc = await loadDocument()
  return doc.items.find((item) => item.mediaId === mediaId && item.owner === owner)
}

export function getItemSnapshot(mediaId: string): DownloadedItem | undefined {
  return getCatalogSnapshot().find((item) => item.mediaId === mediaId)
}

// Files join their item only once complete, so a series still queued or failed keeps its finished episodes playable
export function getLocalFileSnapshot(mediaFileId: string): { item: DownloadedItem; file: DownloadedFile } | undefined {
  for (const item of getCatalogSnapshot()) {
    const file = item.files.find((f) => f.mediaFileId === mediaFileId && f.localPath)
    if (file) return { item, file }
  }
  return undefined
}

export async function upsertItem(item: DownloadedItem): Promise<void> {
  await commit((items) => {
    const found = items.some((existing) => existing.mediaId === item.mediaId && existing.owner === item.owner)
    return found ? items.map((existing) => existing.mediaId === item.mediaId && existing.owner === item.owner
      ? { ...item, files: keepSubtitleState(existing.files, item.files) } : existing) : [...items, item]
  })
}

function isItem(item: DownloadedItem, { mediaId, owner, storageId }: ItemKey): boolean {
  return item.mediaId === mediaId && item.owner === owner && item.storageId === storageId
}

// when sees the item as the serialized write finds it, since a caller's copy may already be stale by then
export async function updateItem(key: ItemKey, patch: Partial<DownloadedItem>, when?: (item: DownloadedItem) => boolean): Promise<void> {
  await commit((items) => items.map((item) => isItem(item, key) && (!when || when(item))
    ? { ...item, ...patch, ...(patch.files ? { files: keepSubtitleState(item.files, patch.files) } : {}), owner: item.owner, storageId: item.storageId } : item))
}

// Download pipelines write the file list from their own copy, which must not undo subtitles fetched for a finished file meanwhile
export function keepSubtitleState(current: DownloadedFile[], next: DownloadedFile[]): DownloadedFile[] {
  return next.map((file) => {
    if (file.subtitles !== undefined || file.subtitlesRetryAt !== undefined) return file
    const known = current.find((entry) => entry.mediaFileId === file.mediaFileId && entry.localPath === file.localPath)
    if (!known || (known.subtitles === undefined && known.subtitlesRetryAt === undefined)) return file
    return { ...file, subtitles: known.subtitles, subtitlesRetryAt: known.subtitlesRetryAt, subtitleAttempts: known.subtitleAttempts }
  })
}

// Files of one title may finish at the same time. The path names the file, since the server may give it a new id
export async function updateItemFile(key: ItemKey, localPath: string, patch: Partial<DownloadedFile>): Promise<void> {
  await commit((items) => items.map((item) => isItem(item, key)
    ? { ...item, files: item.files.map((file) => file.localPath === localPath ? { ...file, ...patch } : file) } : item))
}

// Ids maps old media file ids to new ones, and detail is the server answer that lists the new ones. Files still to be fetched ask for their track list again
export async function renameItemFiles(key: ItemKey, ids: Record<string, string>, detail: unknown): Promise<void> {
  const renamed = (id: string) => ids[id] ?? id
  const rekeyed = <T>(map: Record<string, T> | undefined) => map && Object.fromEntries(Object.entries(map).map(([id, value]) => [renamed(id), value]))
  await commit((items) => items.map((item) => {
    if (!isItem(item, key)) return item
    const landed = new Set(item.files.map((file) => file.mediaFileId))
    const request = item.pendingRequest as DownloadRequest | undefined
    const queued = pendingFiles(item).map((file) => file.mediaFileId in ids
      ? { ...file, mediaFileId: ids[file.mediaFileId], tracks: landed.has(file.mediaFileId) ? file.tracks : undefined } : file)
    const episodesBySeason = item.episodesBySeason && Object.fromEntries(Object.entries(item.episodesBySeason).map(([season, episodes]) =>
      [season, (episodes as { media_file_id?: string | null }[]).map((row) => ({ ...row, media_file_id: row.media_file_id && renamed(row.media_file_id) }))]))
    return {
      ...item,
      detail,
      episodesBySeason,
      files: item.files.map((file) => ({ ...file, mediaFileId: renamed(file.mediaFileId) })),
      stills: rekeyed(item.stills),
      estimate: rekeyed(item.estimate),
      ...(Array.isArray(request?.files) ? { pendingRequest: { ...request, files: queued } } : {}),
    }
  }))
}

// Artwork lands on its own, so the patch merges into whatever the item holds at write time
export async function updateItemArtwork(
  key: ItemKey,
  patch: { poster?: string; backdrop?: string; stills?: Record<string, string> },
): Promise<void> {
  await commit((items) => items.map((item) => {
    if (!isItem(item, key)) return item
    const artwork = { ...item.artwork, ...(patch.poster ? { poster: patch.poster } : {}), ...(patch.backdrop ? { backdrop: patch.backdrop } : {}) }
    return { ...item, artwork, ...(patch.stills ? { stills: { ...item.stills, ...patch.stills } } : {}) }
  }))
}

// Estimate holds the size of each added file, and null leaves the reserved bytes alone. False means the item is gone or not queued or downloading
export async function mergePendingFiles(key: ItemKey, files: DownloadRequestFile[], estimate: Record<string, number> | null): Promise<boolean> {
  let merged = false
  await commit((items) => {
    const item = items.find((existing) => isItem(existing, key))
    const request = item?.pendingRequest as DownloadRequest | undefined
    if (!item || (item.status !== 'queued' && item.status !== 'downloading') || !Array.isArray(request?.files)) return items
    merged = true
    const known = new Set([...request.files, ...item.files].map((file) => file.mediaFileId))
    const added: DownloadRequestFile[] = []
    for (const file of files) {
      if (known.has(file.mediaFileId)) continue
      known.add(file.mediaFileId)
      added.push(file)
    }
    if (added.length === 0) return items
    const next: DownloadedItem = {
      ...item,
      pendingRequest: { ...request, files: [...request.files, ...added] },
      estimate: estimate == null ? item.estimate : {
        ...item.estimate,
        ...Object.fromEntries(added.filter((file) => Object.hasOwn(estimate, file.mediaFileId)).map((file) => [file.mediaFileId, estimate[file.mediaFileId]])),
      },
    }
    return items.map((existing) => existing === item ? next : existing)
  })
  return merged
}

// Leaves the rest of the request alone, so files merged in meanwhile survive. Patches are keyed by media file id
export async function patchPendingFiles(key: ItemKey, patches: Record<string, Partial<DownloadRequestFile>>): Promise<void> {
  await commit((items) => {
    const item = items.find((existing) => isItem(existing, key))
    const request = item?.pendingRequest as DownloadRequest | undefined
    if (!item || !Array.isArray(request?.files) || !request.files.some((file) => Object.hasOwn(patches, file.mediaFileId))) return items
    const files = request.files.map((file) => Object.hasOwn(patches, file.mediaFileId)
      ? { ...file, ...patches[file.mediaFileId], mediaFileId: file.mediaFileId } : file)
    return items.map((existing) => existing === item ? { ...item, pendingRequest: { ...request, files } } : existing)
  })
}

export function itemLocalPaths(item: DownloadedItem): string[] {
  return [
    ...item.files.flatMap((file) => [file.localPath, ...(file.subtitles ?? []).map((subtitle) => subtitle.localPath)]),
    ...Object.values(item.artwork),
    ...Object.values(item.stills ?? {}),
    ...Object.values(item.covers ?? {}),
  ].filter((path): path is string => Boolean(path))
}

// Playlists point at the files of the albums they draw on, so a path goes only once no download of any account lists it
function unlistedPaths(paths: string[], items: DownloadedItem[]): string[] {
  const listed = new Set(items.flatMap(itemLocalPaths))
  return [...new Set(paths)].filter((path) => !listed.has(path))
}

// Subtitle files count too, though artwork stays out since it is not what the user chose to download
export function itemSizeBytes(item: DownloadedItem): number {
  return item.files.reduce((sum, file) => sum + (file.sizeBytes || 0) +
    (file.subtitles ?? []).reduce((subtotal, subtitle) => subtotal + (subtitle.sizeBytes || 0), 0), 0)
}

export async function deleteItem(key: ItemKey): Promise<void> {
  let unlisted: string[] = []
  await commit((items) => {
    const item = items.find((existing) => isItem(existing, key))
    if (!item) return items
    const rest = items.filter((existing) => existing !== item)
    unlisted = unlistedPaths(itemLocalPaths(item), rest)
    return rest
  })
  for (const path of unlisted) await deleteFileQuiet(path)
}

// Resolves to the paths the caller may delete from disk. Stills of the removed files go too, and so does the cover of an album the item keeps no track of
export async function removeItemFiles(key: ItemKey, mediaFileIds: string[]): Promise<string[]> {
  const ids = new Set(mediaFileIds)
  let unlisted: string[] = []
  await commit((items) => {
    const item = items.find((existing) => isItem(existing, key))
    if (!item) return items
    const request = item.pendingRequest as DownloadRequest | undefined
    const queued = pendingFiles(item)
    const removed = [...item.files, ...queued].filter((file) => ids.has(file.mediaFileId))
    if (removed.length === 0) return items
    const files = item.files.filter((file) => !ids.has(file.mediaFileId))
    const stillQueued = queued.filter((file) => !ids.has(file.mediaFileId))
    const keptAlbums = new Set([...files, ...stillQueued].map((file) => file.albumId))
    const droppedAlbums = new Set(removed.map((file) => file.albumId).filter((albumId) => albumId && !keptAlbums.has(albumId)))
    const next: DownloadedItem = {
      ...item,
      files,
      ...(Array.isArray(request?.files) ? { pendingRequest: { ...request, files: stillQueued } } : {}),
      ...(item.estimate ? { estimate: Object.fromEntries(Object.entries(item.estimate).filter(([fileId]) => !ids.has(fileId))) } : {}),
      ...(item.stills ? { stills: Object.fromEntries(Object.entries(item.stills).filter(([fileId]) => !ids.has(fileId))) } : {}),
      ...(item.covers ? { covers: Object.fromEntries(Object.entries(item.covers).filter(([albumId]) => !droppedAlbums.has(albumId))) } : {}),
    }
    const nextItems = items.map((existing) => existing === item ? next : existing)
    unlisted = unlistedPaths(itemLocalPaths(item), nextItems)
    return nextItems
  })
  return unlisted
}

export function hasDownloadOwner(item: DownloadedItem): boolean {
  try {
    const owner = JSON.parse(item.owner)
    return Array.isArray(owner) && owner.length === 2 && typeof owner[0] === 'string' && typeof owner[1] === 'string' &&
      progressScope(owner[0], owner[1]) === item.owner
  } catch { return false }
}

export async function discardUnassignedItems(remainingPaths: ReadonlySet<string>): Promise<void> {
  await commit((items) => items.filter((item) => hasDownloadOwner(item) ||
    itemLocalPaths(item).some((path) => remainingPaths.has(path))))
}
