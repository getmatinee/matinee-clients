// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the catalog of downloads

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { progressScope } from '../progressQueueCore.ts'
import { fileDownloadState, itemTransfer } from './fileStates.ts'

const CATALOG = 'matinee/catalog.json'
const DAMAGED = 'matinee/catalog-damaged.json'
const files = new Map<string, string>()
const deleted: string[] = []
let failRead: Error | null = null
let failWrite: string | null = null
let failAfterWrite = false
let scope: string | null = null

Object.assign(globalThis, {
  catalogTest: {
    downloads: {
      readDocument: async (path: string) => {
        if (failRead) throw failRead
        return files.get(path) ?? null
      },
      writeDocument: async (path: string, data: string) => {
        if (failWrite === path) throw new Error(path === DAMAGED ? 'backup unavailable' : 'disk full')
        files.set(path, data)
        if (failAfterWrite) throw new Error('write acknowledgement lost')
      },
      deleteDocument: async (path: string) => {
        deleted.push(path)
        files.delete(path)
      },
      documentInfo: async (path: string) => ({ exists: files.has(path), isDirectory: false, sizeBytes: 0 }),
    },
    storage: { getItem: async () => null, setItem: async () => {} },
    scope: () => scope,
  },
})
const mocks: Parameters<typeof registerHooks>[0] = {
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/offline/')) {
      const modules: Record<string, string> = {
        '../../modules/downloads': 'export default globalThis.catalogTest.downloads',
        '../api': 'export const connectionScope=()=>globalThis.catalogTest.scope(),request=async()=>{throw new Error("offline")}',
        '@react-native-async-storage/async-storage': 'export default globalThis.catalogTest.storage',
      }
      if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
}
const hooks = registerHooks(mocks)
const catalog = await import('./catalog.ts')
const kids = await import('./kidsPolicy.ts')
const { reservedDownloadBytes } = await import('./downloadSpace.ts')
hooks.deregister()

let instances = 0

// Each copy of the module reads catalog.json from the fake disk the way an app start does
async function freshCatalog(document: object): Promise<typeof catalog> {
  files.set(CATALOG, JSON.stringify(document))
  const fresh = registerHooks(mocks)
  try {
    return await import(`./catalog.ts?instance=${++instances}`)
  } finally {
    fresh.deregister()
  }
}

function select(user: string | null, server = 'https://first.test'): string {
  scope = user ? progressScope(server, user) : null
  return scope!
}

test('catalog isolation survives account changes, late writes and disk failures', async () => {
  const { loadCatalog, upsertItem, getCatalogSnapshot, getLocalFileSnapshot, getStoredItems, updateItem, deleteItem } = catalog
  files.set(CATALOG, '{truncated')
  failRead = new Error('disk unavailable')
  await assert.rejects(loadCatalog(), /disk unavailable/)
  assert.equal(files.has(DAMAGED), false)
  failRead = null
  failWrite = DAMAGED
  await assert.rejects(loadCatalog(), /backup unavailable/)
  assert.equal(files.get(CATALOG), '{truncated', 'a damaged catalog is only replaced once its copy is safe')
  failWrite = CATALOG
  await assert.rejects(loadCatalog(), /disk full/)
  assert.equal(files.get(DAMAGED), '{truncated')
  assert.equal(files.get(CATALOG), '{truncated')
  failWrite = null
  const unassigned = { mediaId: 'old', title: 'Old download', mediaType: 'movie', files: [], artwork: {}, status: 'ready' }
  files.set(CATALOG, JSON.stringify({ items: [unassigned, null] }))
  assert.deepEqual(await loadCatalog(), { items: [] })
  assert.deepEqual(JSON.parse(files.get(DAMAGED)!), { items: [unassigned, null] }, 'the unreadable entries are kept beside the catalog')
  assert.deepEqual(JSON.parse(files.get(CATALOG)!), { items: [unassigned] })
  assert.deepEqual(getStoredItems(), [unassigned])

  const first = {
    owner: select('first'), storageId: 'storage-first', mediaId: 'same-item', mediaType: 'music',
    title: 'First account', files: [{ mediaFileId: 'same-file', localPath: 'first.m4a', sizeBytes: 100, container: 'm4a' }],
    artwork: {}, status: 'ready' as const, progress: 100, downloadedAt: '', serverUrl: 'https://first.test/api',
  }
  await upsertItem(first)
  assert.equal(getCatalogSnapshot(), getCatalogSnapshot())
  const second = { ...first, owner: select('second'), storageId: 'storage-second', title: 'Second account', files: [{ ...first.files[0], localPath: 'second.m4a' }] }
  assert.deepEqual(getCatalogSnapshot(), [])
  await upsertItem(second)
  await updateItem(first, { title: 'Late first response' })
  assert.equal(getCatalogSnapshot()[0].title, 'Second account')
  assert.equal(getLocalFileSnapshot('same-file')?.file.localPath, 'second.m4a')
  for (const status of ['queued', 'downloading', 'error'] as const) {
    await updateItem(second, { status })
    assert.equal(getLocalFileSnapshot('same-file')?.file.localPath, 'second.m4a', `a finished file stays playable while its item is ${status}`)
  }
  await updateItem(second, { status: 'ready' })
  failWrite = CATALOG
  await assert.rejects(deleteItem(second), /disk full/)
  assert.equal(getLocalFileSnapshot('same-file')?.file.localPath, 'second.m4a')
  assert.deepEqual(deleted, [])
  failWrite = null
  await deleteItem(second)
  assert.deepEqual(deleted, ['second.m4a'])
  const replacement = { ...second, storageId: 'replacement', title: 'New download' }
  await upsertItem(replacement)
  await updateItem(second, { title: 'Stale completion' })
  await deleteItem(second)
  assert.equal(getCatalogSnapshot()[0].title, 'New download')
  select('first', 'https://another.test')
  assert.deepEqual(getCatalogSnapshot(), [])
  select('first')
  assert.equal(getCatalogSnapshot()[0].title, 'Late first response')
  failAfterWrite = true
  await assert.rejects(updateItem(first, { title: 'Persisted without acknowledgement' }), /acknowledgement lost/)
  assert.equal(getCatalogSnapshot()[0].title, 'Late first response')
  failAfterWrite = false
  await upsertItem(replacement)
  assert.equal(getCatalogSnapshot()[0].title, 'Persisted without acknowledgement')
  select(null)
  assert.deepEqual(getCatalogSnapshot(), [])
})

test('a download keeps the owner the Capacitor app wrote, whatever spelling the server address now has', async () => {
  select('first')
  const stored = catalog.getStoredItems().find((item) => item.storageId === 'storage-first')!
  assert.equal(stored.owner, '["https://first.test","first"]', 'catalog.json keeps the JSON array of server and user')
  scope = progressScope('HTTPS://First.Test:443/api/', 'first')
  assert.equal(catalog.getCatalogSnapshot().some((item) => item.storageId === 'storage-first'), true)
})

test('subtitle files belong to their download for size, cleanup and deletion', () => {
  const subtitle = (localPath: string, sizeBytes?: number) => ({ language: 'de', title: '', forced: false, default: false, localPath, sizeBytes })
  const item = {
    owner: 'o', storageId: 's', mediaId: 'm', mediaType: 'tv_series', title: 'Show', status: 'ready' as const, progress: 100,
    artwork: { poster: 'matinee/art/s-poster.jpg' }, stills: { e1: 'matinee/art/s-e1.jpg' },
    files: [
      { mediaFileId: 'e1', localPath: 'matinee/media/s-e1.mp4', sizeBytes: 1000, container: 'mp4', subtitles: [subtitle('matinee/media/s-e1.0.vtt', 20), subtitle('matinee/media/s-e1.1.vtt')] },
      { mediaFileId: 'e2', localPath: 'matinee/media/s-e2.mp4', sizeBytes: 500, container: 'mp4' },
    ],
  }
  assert.equal(catalog.itemSizeBytes(item), 1520)
  assert.deepEqual(catalog.itemLocalPaths(item), [
    'matinee/media/s-e1.mp4', 'matinee/media/s-e1.0.vtt', 'matinee/media/s-e1.1.vtt', 'matinee/media/s-e2.mp4',
    'matinee/art/s-poster.jpg', 'matinee/art/s-e1.jpg',
  ])
})

test('a file list written from a pipeline copy keeps the subtitles fetched meanwhile', () => {
  const file = (mediaFileId: string, extra: object = {}) => ({ mediaFileId, localPath: `matinee/media/s-${mediaFileId}.mp4`, sizeBytes: 1, container: 'mp4', ...extra })
  const fetched = { subtitles: [{ language: 'de', title: '', forced: false, default: true, localPath: 'matinee/media/s-e1.2.vtt' }], subtitlesRetryAt: 5, subtitleAttempts: 1 }
  const current = [file('e1', fetched), file('e2')]
  assert.deepEqual(catalog.keepSubtitleState(current, [file('e1'), file('e2'), file('e3')]), [file('e1', fetched), file('e2'), file('e3')])
  const settled = file('e1', { subtitles: [] })
  assert.deepEqual(catalog.keepSubtitleState(current, [settled]), [settled], 'a list that carries its own subtitle state wins')
  const moved = { ...file('e1'), localPath: 'matinee/media/other.mp4' }
  assert.deepEqual(catalog.keepSubtitleState(current, [moved]), [moved], 'subtitles named after another video file are not carried over')
})

test('artwork that lands late merges into what the item holds at that moment', async () => {
  select('art')
  const item = {
    owner: scope!, storageId: 'art-store', mediaId: 'show', mediaType: 'tv_series', title: 'Show', files: [],
    artwork: { backdrop: 'matinee/art/art-store-show-backdrop.jpg' }, stills: { e1: 'matinee/art/e1.jpg' }, status: 'queued' as const, progress: 0,
  }
  await catalog.upsertItem(item)
  await catalog.updateItemArtwork(item, { poster: 'matinee/art/art-store-show-poster.jpg' })
  await catalog.updateItemArtwork(item, { stills: { e2: 'matinee/art/e2.jpg' } })
  const stored = await catalog.getItem('show')
  assert.deepEqual(stored?.artwork, { backdrop: 'matinee/art/art-store-show-backdrop.jpg', poster: 'matinee/art/art-store-show-poster.jpg' })
  assert.deepEqual(stored?.stills, { e1: 'matinee/art/e1.jpg', e2: 'matinee/art/e2.jpg' })
})

test('a catalog written before playlists and album details existed still loads', async () => {
  const owner = select('veteran')
  const stored = {
    owner, storageId: 'old-store', mediaId: 'album-1', mediaType: 'music', title: 'Old album', libraryId: 'music', certificationAge: null,
    posterUrl: '/api/assets?path=a.jpg', artwork: { poster: 'matinee/art/old-store-album-1-poster.jpg' }, status: 'ready', progress: 100,
    downloadedAt: '2026-11-01T10:00:00.000Z', serverUrl: 'https://first.test/api', detail: { id: 'album-1', title: 'Old album' },
    files: [{ mediaFileId: 't1', localPath: 'matinee/media/old-store-t1.m4a', sizeBytes: 10, container: 'm4a', title: 'Track', artist: 'Artist', trackNumber: 1, durationSeconds: 200 }],
  }
  files.delete(DAMAGED)
  const old = await freshCatalog({ items: [stored] })
  assert.deepEqual(await old.loadCatalog(), { items: [stored] })
  assert.equal(files.has(DAMAGED), false, 'nothing of it reads as damaged')
  assert.deepEqual(old.itemLocalPaths(old.getCatalogSnapshot()[0]), ['matinee/media/old-store-t1.m4a', 'matinee/art/old-store-album-1-poster.jpg'])
  assert.equal(old.getCoverSnapshot('album-1'), 'matinee/art/old-store-album-1-poster.jpg')
  assert.equal(old.getLocalFileSnapshot('t1')?.file.localPath, 'matinee/media/old-store-t1.m4a')
})

test('files join a download only while it still runs, and patches leave the files merged meanwhile', async () => {
  const owner = select('merger')
  const request = { mediaId: 'mix', mediaType: 'playlist', title: 'Mix', owner, storageId: 'mix-store', files: [{ mediaFileId: 'a', position: 0 }] }
  const item = {
    owner, storageId: 'mix-store', mediaId: 'mix', mediaType: 'playlist', title: 'Mix', status: 'downloading' as const, progress: 0, artwork: {},
    files: [{ mediaFileId: 'b', localPath: 'matinee/media/mix-store-b.m4a', sizeBytes: 5, container: 'm4a' }],
    pendingRequest: request, estimate: { a: 100 },
  }
  const mix = await freshCatalog({ items: [item] })
  const pending = async () => ((await mix.getItem('mix', owner))?.pendingRequest as typeof request | undefined)?.files
  assert.equal(await mix.mergePendingFiles(item, [{ mediaFileId: 'a' }, { mediaFileId: 'b' }, { mediaFileId: 'c', position: 2 }, { mediaFileId: 'c' }], { a: 7, b: 9, c: 40 }), true)
  assert.deepEqual(await pending(), [{ mediaFileId: 'a', position: 0 }, { mediaFileId: 'c', position: 2 }], 'a file already queued or landed joins once')
  assert.deepEqual((await mix.getItem('mix', owner))?.estimate, { a: 100, c: 40 }, 'only a file that joins adds its size')
  assert.equal(await mix.mergePendingFiles(item, [{ mediaFileId: 'd' }], null), true)
  assert.deepEqual((await mix.getItem('mix', owner))?.estimate, { a: 100, c: 40 }, 'an unknown size leaves the reservation alone')

  await mix.patchPendingFiles(item, { c: { tracks: ['aac'], mediaFileId: 'other' }, gone: { title: 'Never queued' } })
  assert.deepEqual(await pending(), [{ mediaFileId: 'a', position: 0 }, { mediaFileId: 'c', position: 2, tracks: ['aac'] }, { mediaFileId: 'd' }])

  for (const status of ['ready', 'error'] as const) {
    await mix.updateItem(item, { status })
    assert.equal(await mix.mergePendingFiles(item, [{ mediaFileId: 'e' }], { e: 10 }), false, `a ${status} download takes no more files`)
    assert.equal((await pending())?.some((file) => file.mediaFileId === 'e'), false)
  }
  await mix.updateItem(item, { status: 'ready', pendingRequest: undefined })
  assert.equal(await mix.mergePendingFiles(item, [{ mediaFileId: 'e' }], { e: 10 }), false)
  assert.equal(await mix.mergePendingFiles({ ...item, storageId: 'replaced' }, [{ mediaFileId: 'e' }], { e: 10 }), false, 'a download that is gone takes no files')
})

test('a file another download still lists stays on disk when one download lets it go', async () => {
  const neighbour = select('neighbour')
  const owner = select('sharer')
  const track = (mediaFileId: string, localPath: string, albumId?: string) => ({ mediaFileId, localPath, sizeBytes: 5, container: 'm4a', albumId })
  const shared = 'matinee/media/album-store-t1.m4a'
  const borrowed = 'matinee/media/n-store-t9.m4a'
  const poster = 'matinee/art/album-store-album-poster.jpg'
  const album = {
    owner, storageId: 'album-store', mediaId: 'album', mediaType: 'music', title: 'Album', status: 'ready' as const, progress: 100,
    artwork: { poster }, files: [track('t1', shared, 'album'), track('t2', 'matinee/media/album-store-t2.m4a', 'album')],
  }
  const playlist = {
    owner, storageId: 'mix-store', mediaId: 'mix', mediaType: 'playlist', title: 'Mix', status: 'downloading' as const, progress: 0, artwork: {},
    covers: { album: poster, other: 'matinee/art/mix-store-other.jpg' }, stills: { t3: 'matinee/art/mix-store-t3-still.jpg' },
    files: [track('t1', shared, 'album'), track('t3', 'matinee/media/mix-store-t3.m4a', 'other'), track('t9', borrowed, 'far')],
    pendingRequest: { mediaId: 'mix', mediaType: 'playlist', title: 'Mix', files: [{ mediaFileId: 't1' }, { mediaFileId: 't3' }, { mediaFileId: 't4', albumId: 'other' }, { mediaFileId: 't9' }] },
  }
  const elsewhere = { ...album, owner: neighbour, storageId: 'n-store', mediaId: 'far', files: [track('t9', borrowed, 'far')], artwork: {} }
  const disk = await freshCatalog({ items: [album, playlist, elsewhere] })
  deleted.length = 0

  await disk.deleteItem(album)
  assert.deepEqual(deleted, ['matinee/media/album-store-t2.m4a'], 'the playlist still plays the shared track and shows the album cover')

  assert.deepEqual((await disk.removeItemFiles(playlist, ['t1', 't3', 't4'])).sort(), [
    'matinee/art/album-store-album-poster.jpg', 'matinee/art/mix-store-other.jpg', 'matinee/art/mix-store-t3-still.jpg', shared, 'matinee/media/mix-store-t3.m4a',
  ].sort())
  const left = (await disk.getItem('mix', owner))!
  assert.deepEqual(left.files.map((file) => file.mediaFileId), ['t9'])
  assert.deepEqual((left.pendingRequest as typeof playlist.pendingRequest).files, [{ mediaFileId: 't9' }])
  assert.deepEqual(left.covers, {}, 'no track of either album is left')
  assert.deepEqual(left.stills, {})
  assert.deepEqual(await disk.removeItemFiles(playlist, ['t9']), [], 'a path another account lists stays')
  assert.deepEqual(await disk.removeItemFiles(playlist, ['never']), [])
  assert.deepEqual(deleted, ['matinee/media/album-store-t2.m4a'], 'removing files leaves the deleting to the caller')
})

test('a file that leaves a running download takes its own share out of the reserved space, landed or still pending', async () => {
  const owner = select('reserver')
  const track = (mediaFileId: string, sizeBytes: number) => ({ mediaFileId, localPath: `matinee/media/res-store-${mediaFileId}.m4a`, sizeBytes, container: 'm4a' })
  const item = {
    owner, storageId: 'res-store', mediaId: 'res', mediaType: 'tv_series', title: 'Res', status: 'downloading' as const, progress: 0, artwork: {},
    files: [track('big', 50), track('kept', 20), track('earlier', 7)],
    pendingRequest: { mediaId: 'res', mediaType: 'tv_series', title: 'Res', files: ['big', 'kept', 'next', 'later'].map((mediaFileId) => ({ mediaFileId })) },
    estimate: { big: 50, kept: 20, next: 30, later: 4_000 },
  }
  const res = await freshCatalog({ items: [item] })
  await res.loadCatalog()
  const reserved = () => reservedDownloadBytes(res.getStoredItems(), [])
  assert.equal(reserved(), 4_030)
  await res.removeItemFiles(item, ['big', 'earlier'])
  assert.equal(reserved(), 4_030, 'a landed file had claimed nothing any more')
  await res.removeItemFiles(item, ['later'])
  assert.equal(reserved(), 30, 'a cancelled episode no longer claims the space it would have taken')
  assert.deepEqual((await res.getItem('res', owner))?.estimate, { kept: 20, next: 30 })
})

test('kids mode judges a playlist track by track and hides one with no track left', async () => {
  const owner = select('kid')
  const idle = () => undefined
  const track =(mediaFileId: string, libraryId: string) => ({ mediaFileId, localPath: `matinee/media/${mediaFileId}.m4a`, sizeBytes: 1, container: 'm4a', libraryId })
  const mixed = {
    owner, storageId: 'mixed', mediaId: 'mixed', mediaType: 'playlist', title: 'Mixed', status: 'ready' as const, progress: 100, artwork: {},
    files: [track('k1', 'kids'), track('a1', 'adult')],
  }
  const adult = { ...mixed, storageId: 'adult', mediaId: 'adult', files: [track('a2', 'adult')] }
  const queued = {
    ...mixed, storageId: 'queued', mediaId: 'queued', status: 'queued' as const, progress: 0, files: [],
    pendingRequest: { mediaId: 'queued', mediaType: 'playlist', title: 'Queued', files: [{ mediaFileId: 'k2', libraryId: 'kids' }] },
  }
  const running = {
    ...mixed, storageId: 'running', mediaId: 'running', status: 'downloading' as const, progress: 0, files: [track('k3', 'kids'), track('a3', 'adult')],
    pendingRequest: {
      mediaId: 'running', mediaType: 'playlist', title: 'Running',
      files: [{ mediaFileId: 'k3', libraryId: 'kids' }, { mediaFileId: 'a3', libraryId: 'adult' }, { mediaFileId: 'k4', libraryId: 'kids' }, { mediaFileId: 'a4', libraryId: 'adult' }],
    },
  }
  const view = await freshCatalog({ items: [mixed, adult, queued, running] })
  await view.loadCatalog()
  const shown = () => view.getCatalogSnapshot().map((item) => [item.mediaId, item.files.map((file) => file.mediaFileId)])
  assert.deepEqual(shown(), [['mixed', ['k1', 'a1']], ['adult', ['a2']], ['queued', []], ['running', ['k3', 'a3']]], 'without kids mode every playlist shows whole')
  assert.deepEqual(itemTransfer(view.getItemSnapshot('running'), idle), { done: 2, total: 4, percent: 50, phase: null })
  kids.rememberKidsPolicy(owner, { profileEnabled: true, active: true, maxAge: 6, libraryIds: ['kids'] })
  assert.deepEqual(shown(), [['mixed', ['k1']], ['queued', []], ['running', ['k3']]], 'a queued playlist stays while a track it waits for would pass')
  assert.equal(view.getLocalFileSnapshot('a1'), undefined)
  assert.equal(view.getLocalFileSnapshot('k1')?.item.mediaId, 'mixed')
  const visible = view.getItemSnapshot('running')
  assert.deepEqual(itemTransfer(visible, idle), { done: 1, total: 2, percent: 50, phase: null }, 'a hidden track counts neither as landed nor as pending')
  assert.deepEqual(fileDownloadState(visible, 'a4', idle), { kind: 'none' })
  assert.deepEqual(fileDownloadState(visible, 'k4', idle), { kind: 'waiting' })
  assert.equal(((await view.getItem('running', owner))?.pendingRequest as typeof running.pendingRequest).files.length, 4, 'the stored request keeps every track')
  const before = view.getCatalogSnapshot()[0]
  await view.updateItem(adult, { title: 'Renamed' })
  assert.equal(view.getCatalogSnapshot()[0], before, 'a change to another download keeps the filtered playlist the same object')
  kids.rememberKidsPolicy(owner, { pending: true })
  assert.deepEqual(shown(), [], 'an account whose kids mode is not known yet sees no playlist')
  kids.rememberKidsPolicy(owner, { active: false, pending: false })
})

test('the poster of a downloaded album wins over the copy a playlist keeps of its cover', async () => {
  const owner = select('covers')
  const playlist = {
    owner, storageId: 'mix-store', mediaId: 'favorites', mediaType: 'playlist', title: 'Favorites', status: 'ready' as const, progress: 100, artwork: {},
    covers: { alb: 'matinee/art/mix-store-alb.jpg' }, files: [],
  }
  const album = {
    owner, storageId: 'alb-store', mediaId: 'alb', mediaType: 'music', title: 'Album', status: 'ready' as const, progress: 100,
    artwork: { poster: 'matinee/art/alb-store-alb-poster.jpg' }, files: [],
  }
  const art = await freshCatalog({ items: [playlist] })
  await art.loadCatalog()
  assert.equal(art.getCoverSnapshot('alb'), 'matinee/art/mix-store-alb.jpg')
  assert.equal(art.getCoverSnapshot('unknown'), undefined)
  await art.upsertItem(album)
  assert.equal(art.getCoverSnapshot('alb'), 'matinee/art/alb-store-alb-poster.jpg')
  await art.updateItem(album, { artwork: {} })
  assert.equal(art.getCoverSnapshot('alb'), 'matinee/art/mix-store-alb.jpg', 'an album without its poster yet falls back to the playlist copy')
})
