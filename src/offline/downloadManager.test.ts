// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the download manager with a real catalog on disk

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { progressScope } from '../progressQueueCore.ts'
import type { ItemKey } from './types.ts'

const turn = () => new Promise<void>((resolve) => setImmediate(resolve))
async function until(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i++) await turn()
  assert.ok(check(), 'operation did not settle')
}
const settle = async () => { for (let i = 0; i < 50; i++) await turn() }
async function untilAsync(check: () => Promise<boolean>) {
  for (let i = 0; i < 200 && !(await check()); i++) await turn()
  assert.ok(await check(), 'operation did not settle')
}

interface Job { id: string; mediaId: string; owner: string; state: string; headers: Record<string, string>; destDir: string; downloadUrl: string; [key: string]: unknown }

const events = new Map<string, (event: any) => void>()
const jobs = new Map<string, Job>()
const disk = new Map<string, string>()
const enqueued: Job[][] = []
const cancels: string[] = []
const refreshed: [string, Record<string, string>][] = []
let failAcknowledge = false
let writeGate: Promise<void> = Promise.resolve()
let stateGate: Promise<void> = Promise.resolve()
let freeSpace = 1e12
let active: { baseUrl: string; userId: string; deviceToken: string; username: string } | null = null
let releaseContext!: () => void
const contextReady = new Promise<void>((resolve) => { releaseContext = resolve })
let storageSerial = 0
type Handler = (path: string, options: any) => Promise<unknown>
const estimateOf = (options: any, size: (id: string) => number = () => 100) =>
  ({ files: Object.fromEntries((JSON.parse(options.body).media_file_ids as string[]).map((id) => [id, size(id)])) })
let onRequest: Handler = async (path, options) => (path === '/downloads/estimate' ? estimateOf(options) : {})
let onText: (url: string) => Promise<{ ok: boolean; status: number; body: string }> = async () => ({ ok: false, status: 404, body: '' })
const requested: string[] = []

Object.assign(globalThis, {
  managerTest: {
    downloads: {
      addListener: (name: string, callback: (event: any) => void) => {
        events.set(name, callback)
        return { remove: () => events.delete(name) }
      },
      enqueue: async (incoming: Job[]) => {
        enqueued.push(incoming)
        for (const job of incoming) jobs.set(job.id, { ...job, state: 'queued' })
        return {}
      },
      getState: async () => {
        await stateGate
        return { running: true, jobs: [...jobs.values()] }
      },
      acknowledge: async (ids: string[]) => {
        if (failAcknowledge) throw new Error('native persistence unavailable')
        for (const id of ids) jobs.delete(id)
      },
      cancel: async (id: string) => { cancels.push(id) },
      refreshHeaders: async (owner: string, headers: Record<string, string>) => {
        refreshed.push([owner, headers])
        return {}
      },
      getFreeSpace: async () => freeSpace,
      dataRoot: () => '/data',
      readDocument: async (path: string) => disk.get(path) ?? null,
      writeDocument: async (path: string, data: string) => {
        await writeGate
        disk.set(path, data)
      },
      deleteDocument: async (path: string) => { disk.delete(path) },
      documentInfo: async (path: string) => ({ exists: disk.has(path), isDirectory: false, sizeBytes: 0 }),
    },
    api: {
      connectionScope: (conn = active) => (conn ? progressScope(conn.baseUrl, conn.userId) : null),
      currentConnection: () => active,
      ensureDeviceId: async () => 'device-1',
      generateUUID: () => `store${++storageSerial}`,
      request: async (path: string, options: any = {}, conn: unknown) => {
        assert.equal(conn, active, `${path} goes out under the signed-in connection`)
        requested.push(path)
        return onRequest(path, options)
      },
    },
    readResponse: (url: string) => onText(url),
    contextReady: () => contextReady,
    storage: { getItem: async () => null, setItem: async () => {} },
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/offline/')) {
      const modules: Record<string, string> = {
        '../../modules/downloads': 'export default globalThis.managerTest.downloads',
        '../api': 'const a=globalThis.managerTest.api;export const connectionScope=(...x)=>a.connectionScope(...x),currentConnection=()=>a.currentConnection(),ensureDeviceId=()=>a.ensureDeviceId(),generateUUID=()=>a.generateUUID(),request=(...x)=>a.request(...x),FAVORITES_ID="favorites"',
        '../http': 'export const readResponse=(url)=>globalThis.managerTest.readResponse(url)',
        '../i18n': 'export const t=(key)=>key',
        '../lib/codecSupport': 'export const getClientCapabilities=()=>({video_codecs:["h264"],audio_codecs:["aac"],containers:["mp4"],video_limits:["av1:1920x1080:60:8"]})',
        '../audio/sessionContext': 'export const syncSessionContext=()=>globalThis.managerTest.contextReady()',
        '@react-native-async-storage/async-storage': 'export default globalThis.managerTest.storage',
      }
      if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const catalog = await import('./catalog.ts')
const manager = await import('./downloadManager.ts')
const fileProgress = await import('./fileProgress.ts')
const playbackMemory = await import('./downloadProgress.ts')
const { fileDownloadState } = await import('./fileStates.ts')
const { playlistDiff } = await import('./playlistRules.ts')
hooks.deregister()

const select = (id: string) => {
  active = { baseUrl: 'https://server.test', userId: id, deviceToken: 'mtk_' + id, username: id }
  return progressScope(active.baseUrl, id)!
}
const vttKeys = () => [...disk.keys()].filter((path) => path.endsWith('.vtt')).sort()

test('double taps share one download and foreign completions survive acknowledgement failures', async () => {
  manager.attachNativeListeners()
  const owner = select('first')
  const request = { mediaId: 'album', mediaType: 'music', title: 'Album', files: [{ mediaFileId: 'one' }, { mediaFileId: 'two' }] }
  await Promise.all([manager.enqueueDownload(request), manager.enqueueDownload(request)])
  assert.equal(catalog.getStoredItems().length, 1)
  await settle()
  assert.equal(jobs.size, 0, 'nothing reaches the native downloader before the native session holds the account')
  releaseContext()
  await until(() => {
    const failed = catalog.getStoredItems().find((item) => item.status === 'error')
    assert.equal(failed, undefined, failed?.lastError ?? '')
    return jobs.size === 2
  })
  assert.equal(enqueued.length, 1)
  const item = (await catalog.getItem('album', owner))!
  assert.ok([...jobs.keys()].every((id) => id.startsWith(item.storageId + '-')))
  const [job] = jobs.values()
  assert.equal(job.destDir, '/data/matinee/media')
  assert.deepEqual(job.headers, { Authorization: 'Bearer mtk_first', 'X-Matinee-Device': 'device-1' })

  select('second')
  failAcknowledge = true
  for (const job of jobs.values()) {
    Object.assign(job, { state: 'completed', finalPath: '/data/matinee/media/' + job.id + '.m4a', sizeBytes: 50, container: 'm4a' })
  }
  await manager.resumeIncompleteDownloads()
  assert.deepEqual(catalog.getCatalogSnapshot(), [])
  const landed = (await catalog.getItem('album', owner))!
  assert.equal(landed.files.length, 2)
  assert.equal(landed.status, 'ready')
  assert.equal(landed.files[0].localPath, `matinee/media/${landed.storageId}-one.m4a`, 'catalog paths stay relative to the data root')
  assert.equal(jobs.size, 2)
  failAcknowledge = false
  await manager.resumeIncompleteDownloads()
  assert.equal(jobs.size, 0)
  assert.equal((await catalog.getItem('album', owner))?.files.length, 2)
  jobs.set('unassigned-terminal', { id: 'unassigned-terminal', mediaId: '', owner: '', state: 'completed', headers: {}, destDir: '', downloadUrl: '' })
  await manager.resumeIncompleteDownloads()
  assert.equal(jobs.size, 0)

  select('first')
  await manager.enqueueDownload({ ...request, mediaId: 'pending' })
  await until(() => {
    const failed = catalog.getStoredItems().find((item) => item.status === 'error')
    assert.equal(failed, undefined, failed?.lastError ?? '')
    return jobs.size === 2
  })
  select('second')
  for (const job of jobs.values()) Object.assign(job, { state: 'cancelled', retryable: true })
  await manager.resumeIncompleteDownloads()
  assert.equal((await catalog.getItem('pending', owner))?.status, 'queued')
  assert.ok((await catalog.getItem('pending', owner))?.pendingRequest)
  assert.equal(jobs.size, 0)

  select('first')
  const liveJobs = () => [...jobs.values()].filter((job) => job.mediaId === 'live')
  const liveItem = () => catalog.getStoredItems().find((item) => item.mediaId === 'live')
  await manager.enqueueDownload({ ...request, mediaId: 'live', mediaType: 'movie', certificationAge: 6 })
  assert.equal(liveItem()?.certificationAge, 6, 'kids mode can judge a download before its metadata is cached')
  await until(() => liveJobs().length === 2)
  await manager.resumeIncompleteDownloads()
  assert.equal(refreshed.at(-1)?.[0], owner, 'restored native jobs need headers from the app')
  assert.equal(refreshed.at(-1)?.[1].Authorization, 'Bearer mtk_first')
  const [interrupted] = liveJobs()
  events.get('downloadProgress')!({ id: interrupted.id, mediaId: 'live', phase: 'transferring', progress: 0.5, bytes: 1, total: 2 })
  await until(() => liveItem()?.status === 'downloading')
  events.get('downloadFailed')!({ id: interrupted.id, mediaId: 'live', error: 'fgs-timeout', reason: 'network', retryable: true })
  await until(() => !jobs.has(interrupted.id))
  assert.equal(liveItem()?.status, 'queued', 'a retryable failure resumes later instead of failing the item')
  assert.equal(liveItem()?.reason, 'network', 'a parked item says what it waits for')

  const margin = 500 * 1024 * 1024
  freeSpace = margin + 150
  await assert.rejects(manager.enqueueDownload({ ...request, mediaId: 'roomy', files: [{ mediaFileId: 'big' }] }), /offline\.notEnoughSpace/,
    'the queued downloads still claim their estimated bytes')
  assert.equal(catalog.getStoredItems().some((item) => item.mediaId === 'roomy'), false)
  freeSpace = 1e12

  const [running] = liveJobs()
  events.get('downloadProgress')!({ id: running.id, mediaId: 'live', phase: 'transferring', progress: 0.1, bytes: 1, total: 10 })
  await until(() => liveItem()?.status === 'downloading')
  assert.equal(liveItem()?.reason, undefined, 'bytes flowing again clear the waiting reason')
  const vtt = 'WEBVTT\n\n00:00.000 --> 00:01.000\nHallo\n'
  let thirdTrack = '<html>proxy error</html>'
  const statusAsked: string[] = []
  const trackAsked: string[] = []
  let releaseStatus!: () => void
  const statusGate = new Promise<void>((resolve) => { releaseStatus = resolve })
  let statusUnreachable = false
  onRequest = async (path, options) => {
    if (path.startsWith('/downloads/status/')) {
      statusAsked.push(path)
      await statusGate
      if (statusUnreachable) throw new Error('Network Error')
      return { status: 'none', subtitles: [
        { index: 2, language: 'de', title: 'Deutsch', forced: false, default: true, url: '/api/media-files/f/subtitles/2.vtt' },
        { index: 3, language: 'en', title: '', forced: true, default: false, url: '/api/media-files/f/subtitles/3.vtt' },
      ] }
    }
    return path === '/downloads/estimate' ? estimateOf(options) : {}
  }
  onText = async (url) => {
    trackAsked.push(url)
    if (url === 'https://server.test/api/media-files/f/subtitles/2.vtt') return { ok: true, status: 200, body: vtt }
    if (url === 'https://server.test/api/media-files/f/subtitles/3.vtt') return { ok: true, status: 200, body: thirdTrack }
    return { ok: false, status: 404, body: '' }
  }
  events.get('downloadCompleted')!({ id: running.id, mediaId: 'live', finalPath: '/data/matinee/media/' + running.id + '.mp4', sizeBytes: 10, container: 'mp4' })
  await until(() => liveItem()?.files.length === 1 && statusAsked.length > 0)
  assert.equal(liveItem()?.files[0].subtitles, undefined, 'the finished file is playable before its subtitles arrive')
  releaseStatus()
  await until(() => liveItem()?.files[0].subtitlesRetryAt !== undefined)
  const base = 'matinee/media/' + running.id
  const german = { language: 'de', title: 'Deutsch', forced: false, default: true, localPath: base + '.2.vtt', sizeBytes: vtt.length }
  const english = { language: 'en', title: '', forced: true, default: false, localPath: base + '.3.vtt', sizeBytes: vtt.length }
  assert.deepEqual(liveItem()?.files[0].subtitles, [german], 'one bad subtitle leaves the others playable, even while the item still downloads')
  assert.equal(liveItem()?.files[0].subtitleAttempts, 1)
  assert.ok(liveItem()!.files[0].subtitlesRetryAt! > Date.now(), 'the missing track waits out a back-off')
  assert.deepEqual(vttKeys(), [base + '.2.vtt'])
  assert.equal(liveItem()?.status, 'downloading', 'the video itself still counts as downloaded')

  assert.equal(manager.canRetryDownload(liveItem()!), false, 'a download waiting for the network resumes by itself')
  const pendingItem = (await catalog.getItem('pending', owner))!
  const pendingItemState = () => catalog.getStoredItems().find((item) => item.mediaId === 'pending')
  await until(() => jobs.has(pendingItem.storageId + '-one') && jobs.has(pendingItem.storageId + '-two'))
  for (const file of ['two', 'one']) {
    events.get('downloadFailed')!({ id: pendingItem.storageId + '-' + file, mediaId: 'pending', error: 'ENOSPC', reason: 'storage_full', retryable: true })
    await until(() => !jobs.has(pendingItem.storageId + '-' + file))
  }
  assert.equal(pendingItemState()?.status, 'queued')
  assert.equal(pendingItemState()?.reason, 'storage_full')
  assert.equal(manager.canRetryDownload(pendingItemState()!), true, 'a full disk does not clear by itself, so the parked item offers a retry')
  await manager.retryDownload(pendingItemState()!)
  await until(() => jobs.has(pendingItem.storageId + '-one') && jobs.has(pendingItem.storageId + '-two'))
  await until(() => pendingItemState()?.reason === undefined)
  events.get('downloadFailed')!({ id: pendingItem.storageId + '-one', mediaId: 'pending', error: 'ENOSPC', reason: 'storage_full', retryable: false })
  await until(() => pendingItemState()?.status === 'error')
  const failedItem = (await catalog.getItem('pending', owner))!
  assert.equal(failedItem.reason, 'storage_full')
  assert.equal(manager.canRetryDownload(failedItem), true, 'a failed item keeps the request its retry needs')
  await manager.retryDownload(failedItem)
  const retried = (await catalog.getItem('pending', owner))!
  assert.equal(retried.status, 'queued')
  assert.equal(retried.reason, undefined)
  assert.equal(retried.storageId, failedItem.storageId, 'a retry resumes into the same storage')

  requested.length = 0
  await manager.cancelDownload(liveItem()!)
  assert.equal(requested.includes('/downloads/cancel'), false, 'the native job already posts the server cancel')

  const liveFile = () => liveItem()!.files[0]
  let asked = statusAsked.length
  await manager.resumeIncompleteDownloads()
  await settle()
  assert.equal(statusAsked.length, asked, 'a file inside its back-off is not asked again')

  thirdTrack = vtt
  trackAsked.length = 0
  await catalog.updateItemFile(liveItem()!, liveFile().localPath, { subtitlesRetryAt: 0 })
  await manager.resumeIncompleteDownloads()
  await until(() => liveFile().subtitlesRetryAt === undefined)
  assert.deepEqual(liveFile().subtitles, [german, english], 'the next reconcile after the back-off fetches what is missing')
  assert.deepEqual(trackAsked, ['https://server.test/api/media-files/f/subtitles/3.vtt'], 'and only that')
  assert.equal(liveFile().subtitleAttempts, undefined)
  assert.deepEqual(vttKeys(), [base + '.2.vtt', base + '.3.vtt'])
  asked = statusAsked.length
  await manager.resumeIncompleteDownloads()
  await settle()
  assert.equal(statusAsked.length, asked, 'a file whose subtitles are stored is not asked for again')

  statusUnreachable = true
  await catalog.updateItemFile(liveItem()!, liveFile().localPath, { subtitlesRetryAt: 0 })
  await manager.resumeIncompleteDownloads()
  await until(() => statusAsked.length > asked)
  await settle()
  assert.equal(liveFile().subtitleAttempts, undefined, 'an unreachable server charges the file no attempt')
  assert.equal(liveFile().subtitlesRetryAt, 0)
  assert.deepEqual(liveFile().subtitles, [german, english])
  await catalog.updateItemFile(liveItem()!, liveFile().localPath, { subtitlesRetryAt: undefined })
  await manager.removeDownload(liveItem()!)
  assert.deepEqual(vttKeys(), [], 'removing the download removes its subtitle files')

  select('first')
  const album = (await catalog.getItem('album', owner))!
  assert.equal(album.status, 'ready')
  await catalog.updateItem(album, { stills: { one: 'matinee/art/one-still' } })
  await manager.enqueueDownload({ ...request, files: [{ mediaFileId: 'three' }] })
  assert.deepEqual((await catalog.getItem('album', owner))?.stills, { one: 'matinee/art/one-still' },
    'queuing more episodes keeps the stills of the downloaded ones, which offline has no way to fetch again')
})

test('artwork rides along as its own native jobs and never decides the fate of the download', async () => {
  select('art')
  jobs.clear()
  enqueued.length = 0
  await manager.enqueueDownload({
    mediaId: 'film', mediaType: 'movie', title: 'Film',
    posterUrl: '/api/assets?path=film-poster.jpg', backdropUrl: 'https://images.example/backdrop.jpg',
    files: [{ mediaFileId: 'part', stillUrl: '/api/assets?path=still.jpg' }],
  })
  await until(() => enqueued.length === 1)
  const film = () => catalog.getStoredItems().find((item) => item.mediaId === 'film')!
  const ids = enqueued[0].map((job) => job.id.slice(film().storageId.length + 1))
  assert.deepEqual(ids, ['film-poster', 'part-still', 'part'], 'small art goes first, and art from another host is never fetched with the device token')
  const [poster, still] = enqueued[0]
  assert.equal(poster.downloadUrl, 'https://server.test/api/assets?path=film-poster.jpg')
  assert.equal(still.downloadUrl, 'https://server.test/api/assets?path=still.jpg&w=480')
  assert.equal(poster.destDir, '/data/matinee/art')
  assert.equal(poster.headers.Authorization, 'Bearer mtk_art')

  events.get('downloadProgress')!({ id: poster.id, mediaId: 'film', phase: 'transferring', progress: 0.5, bytes: 1, total: 2 })
  events.get('downloadCompleted')!({ id: poster.id, mediaId: 'film', finalPath: `/data/matinee/art/${poster.id}.jpg`, sizeBytes: 5, container: 'jpg' })
  await until(() => film().artwork.poster !== undefined)
  assert.equal(film().artwork.poster, `matinee/art/${poster.id}.jpg`)
  assert.equal(film().status, 'queued', 'art progress does not read as the film downloading')
  assert.deepEqual(film().files, [])
  events.get('downloadFailed')!({ id: still.id, mediaId: 'film', error: 'HTTP 404', reason: 'server', retryable: false })
  await until(() => !jobs.has(still.id))
  assert.equal(film().status, 'queued', 'a missing still does not fail the download')
  assert.equal(film().stills, undefined)
})

test('a cancelled download stays finished against late native events, and a file that lands as it is cancelled is removed', async () => {
  select('race')
  jobs.clear()
  enqueued.length = 0
  await manager.enqueueDownload({ mediaId: 'record', mediaType: 'music', title: 'Record', files: [{ mediaFileId: 'a' }, { mediaFileId: 'b' }, { mediaFileId: 'c' }] })
  await until(() => enqueued.length === 1)
  const record = () => catalog.getStoredItems().find((item) => item.mediaId === 'record')!
  const [first, second, third] = enqueued[0]
  events.get('downloadCompleted')!({ id: first.id, mediaId: 'record', finalPath: `/data/matinee/media/${first.id}.m4a`, sizeBytes: 5, container: 'm4a' })
  await until(() => record().files.length === 1)
  events.get('downloadProgress')!({ id: second.id, mediaId: 'record', phase: 'transferring', progress: 0.5, bytes: 1, total: 2 })
  await until(() => record().status === 'downloading')

  let release!: () => void
  writeGate = new Promise<void>((resolve) => { release = resolve })
  const cancelling = manager.cancelDownload(record())
  await settle()
  assert.equal(record().status, 'downloading', 'the cancel is still on its way to disk')
  events.get('downloadFailed')!({ id: third.id, mediaId: 'record', error: 'timeout', reason: 'network', retryable: true })
  await settle()
  release()
  writeGate = Promise.resolve()
  await cancelling
  await until(() => !jobs.has(third.id))
  assert.equal(record().status, 'ready', 'a failure parked from a stale copy does not reopen the cancelled download')
  assert.equal(record().pendingRequest, undefined)

  const landed = `matinee/media/${second.id}.m4a`
  disk.set(landed, 'audio')
  Object.assign(jobs.get(second.id)!, { state: 'completed', finalPath: '/data/' + landed, sizeBytes: 5, container: 'm4a' })
  await manager.resumeIncompleteDownloads()
  assert.equal(jobs.has(second.id), false, 'the completion is acknowledged, so no reconcile applies it again')
  assert.equal(disk.has(landed), false, 'and no file is left that no download owns')
  assert.equal(record().files.length, 1)
})

const itemOf = (mediaId: string, owner: string) => catalog.getStoredItems().find((item) => item.mediaId === mediaId && item.owner === owner)
const queuedIds = (item: { pendingRequest?: unknown } | undefined) =>
  ((item?.pendingRequest as { files?: { mediaFileId: string }[] } | undefined)?.files ?? []).map((file) => file.mediaFileId)
const answer = async (path: string, options?: any) => {
  if (path.startsWith('/downloads/status/')) throw new Error('Network Error')
  return path === '/downloads/estimate' ? estimateOf(options) : {}
}
const land = (job: Job, container = 'mp4') =>
  events.get('downloadCompleted')!({ id: job.id, mediaId: job.mediaId, finalPath: `/data/matinee/media/${job.id}.${container}`, sizeBytes: 10, container })
const tick = (job: Job, phase: string, progress: number) =>
  events.get('downloadProgress')!({ id: job.id, mediaId: job.mediaId, phase, progress, bytes: 0, total: 0 })
const fresh = (id: string) => {
  jobs.clear()
  enqueued.length = 0
  cancels.length = 0
  requested.length = 0
  onRequest = answer
  return select(id)
}

const hold = () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  return { gate, release }
}

test('a request for more files joins a running download and only the new jobs are enqueued', async () => {
  const owner = fresh('join')
  const sizes: Record<string, number> = { e1: 100, e2: 40, e3: 1e9 }
  const estimates: string[][] = []
  onRequest = async (path, options) => {
    if (path !== '/downloads/estimate') return answer(path, options)
    estimates.push(JSON.parse(options.body).media_file_ids)
    return estimateOf(options, (id) => sizes[id])
  }
  const series = { mediaId: 'show', mediaType: 'tv_series', title: 'Show' }
  await manager.enqueueDownload({ ...series, files: [{ mediaFileId: 'e1' }] })
  await until(() => enqueued.length === 1)
  const show = () => itemOf('show', owner)!
  const [first] = enqueued[0]
  tick(first, 'transferring', 0.5)
  await until(() => show().status === 'downloading')

  await manager.enqueueDownload({ ...series, maxHeight: 720, files: [{ mediaFileId: 'e1' }, { mediaFileId: 'e2' }] })
  await until(() => enqueued.length === 2)
  assert.deepEqual(enqueued[1].map((job) => job.id), [`${show().storageId}-e2`], 'only the added episode reaches the native downloader')
  assert.match(enqueued[1][0].downloadUrl, /max_height=720/, 'the added episode comes in the quality asked for it')
  assert.doesNotMatch(first.downloadUrl, /max_height/)
  assert.deepEqual(queuedIds(show()), ['e1', 'e2'])
  assert.equal(show().status, 'downloading', 'the running episode goes on')
  assert.deepEqual(estimates, [['e1'], ['e2']], 'the join asks only for the size of the added episode')
  assert.deepEqual(show().estimate, { e1: 100, e2: 40 }, 'and reserves its bytes beside the running ones')

  const margin = 500 * 1024 * 1024
  freeSpace = margin + 50
  await assert.rejects(manager.enqueueDownload({ ...series, files: [{ mediaFileId: 'e3' }] }), /offline\.notEnoughSpace/,
    'a join that does not fit is refused')
  freeSpace = 1e12
  assert.deepEqual(queuedIds(show()), ['e1', 'e2'], 'and leaves the pending list alone')
  assert.deepEqual(show().estimate, { e1: 100, e2: 40 })
  assert.equal(enqueued.length, 2)

  land(first)
  await until(() => show().files.length === 1)
  assert.equal(show().status, 'downloading', 'the joined episode is still on its way')
  land(enqueued[1][0])
  await until(() => show().status === 'ready')
  assert.deepEqual(show().files.map((file) => [file.mediaFileId, file.maxHeight]), [['e1', undefined], ['e2', 720]])
})

test('a file that joins while the first start still asks for track lists keeps its place and gets a job of its own', async () => {
  const owner = fresh('held-start')
  const tracks = hold()
  onRequest = async (path, options) => {
    if (path !== '/media-files/h1/tracks') return answer(path, options)
    await tracks.gate
    return [{ index: 1 }]
  }
  const series = { mediaId: 'held', mediaType: 'tv_series', title: 'Held' }
  await manager.enqueueDownload({ ...series, files: [{ mediaFileId: 'h1' }] })
  await until(() => requested.includes('/media-files/h1/tracks'))
  await manager.enqueueDownload({ ...series, files: [{ mediaFileId: 'h2' }] })
  await until(() => enqueued.length === 1)
  tracks.release()
  await until(() => enqueued.length === 2)
  const held = itemOf('held', owner)!
  assert.deepEqual(queuedIds(held), ['h1', 'h2'], 'the first start does not write its copy of the request over the joined file')
  const pending = (held.pendingRequest as { files: { mediaFileId: string; tracks?: unknown }[] }).files
  assert.deepEqual(pending.map((file) => file.tracks), [[{ index: 1 }], {}], 'each start stores the track list of its own file')
  assert.deepEqual(enqueued.flat().map((job) => job.id).sort(), [`${held.storageId}-h1`, `${held.storageId}-h2`])
})

test('a cancel that empties a download and a join waiting on its estimate decide in turn, so the joined file is never lost', async () => {
  const stops = [
    { rule: 'cancelling its last file', stop: (key: ItemKey) => manager.cancelDownloadFiles(key, ['a']) },
    { rule: 'cancelling the download', stop: (key: ItemKey) => manager.cancelDownload(key) },
  ]
  for (const [index, { rule, stop }] of stops.entries()) {
    const owner = fresh(`turns-${index}`)
    let estimate: ReturnType<typeof hold> | null = null
    onRequest = async (path, options) => {
      if (path === '/downloads/estimate' && estimate) await estimate.gate
      return answer(path, options)
    }
    const series = { mediaId: 'turns', mediaType: 'tv_series', title: 'Turns' }
    await manager.enqueueDownload({ ...series, files: [{ mediaFileId: 'a' }] })
    await until(() => enqueued.length === 1)
    estimate = hold()
    const joining = manager.enqueueDownload({ ...series, files: [{ mediaFileId: 'b' }] })
    await settle()

    const state = hold()
    stateGate = state.gate
    const stopping = stop(itemOf('turns', owner)!)
    await settle()
    const answered = estimate
    estimate = null
    answered.release()
    await settle()
    stateGate = Promise.resolve()
    state.release()
    await Promise.all([stopping, joining])
    assert.deepEqual(queuedIds(itemOf('turns', owner)), ['b'], `${rule} does not take the joined episode with it`)
    await until(() => enqueued.length === 2)
    assert.deepEqual(enqueued[1].map((job) => job.id), [`${itemOf('turns', owner)!.storageId}-b`], rule)
  }
})

test('a merge that races a finished download starts a fresh one for the files it adds', async () => {
  const owner = fresh('late-join')
  let gate: Promise<void> | null = null
  let release!: () => void
  onRequest = async (path, options) => {
    if (path === '/downloads/estimate' && gate) await gate
    return answer(path, options)
  }
  const album = { mediaId: 'lp', mediaType: 'music', title: 'LP' }
  await manager.enqueueDownload({ ...album, files: [{ mediaFileId: 'side-a' }] })
  await until(() => enqueued.length === 1)
  const lp = () => itemOf('lp', owner)!
  const storageId = lp().storageId

  gate = new Promise<void>((resolve) => { release = resolve })
  const joining = manager.enqueueDownload({ ...album, files: [{ mediaFileId: 'side-b' }] })
  await settle()
  land(enqueued[0][0], 'm4a')
  await until(() => lp().status === 'ready')
  gate = null
  release()
  await joining
  assert.equal(lp().status, 'queued', 'the added file is not lost with the finished download')
  assert.equal(lp().storageId, storageId)
  assert.deepEqual(lp().files.map((file) => file.mediaFileId), ['side-a'])
  assert.deepEqual(queuedIds(lp()), ['side-b'])
  await until(() => enqueued.length === 2)
  assert.deepEqual(enqueued[1].map((job) => job.id), [`${storageId}-side-b`])
})

test('a failed download combines the files it still misses with a new request', async () => {
  const owner = fresh('combine')
  const series = { mediaId: 'saga', mediaType: 'tv_series', title: 'Saga' }
  await manager.enqueueDownload({ ...series, maxHeight: 480, files: [{ mediaFileId: 'p1' }, { mediaFileId: 'p2' }] })
  await until(() => enqueued.length === 1)
  const saga = () => itemOf('saga', owner)!
  const [p1, p2] = enqueued[0]
  land(p1)
  await until(() => saga().files.length === 1)
  events.get('downloadFailed')!({ id: p2.id, mediaId: 'saga', error: 'HTTP 500', reason: 'server', retryable: false })
  await until(() => saga().status === 'error')

  await manager.enqueueDownload({ ...series, files: [{ mediaFileId: 'p3' }] })
  assert.deepEqual(queuedIds(saga()), ['p2', 'p3'], 'the failed episode is not dropped by the next request')
  await until(() => enqueued.length === 2)
  const urls = Object.fromEntries(enqueued[1].map((job) => [job.id.slice(saga().storageId.length + 1), job.downloadUrl]))
  assert.deepEqual(Object.keys(urls), ['p2', 'p3'])
  assert.match(urls.p2, /max_height=480/, 'the failed episode keeps the quality it was asked in')
  assert.doesNotMatch(urls.p3, /max_height/)
  assert.deepEqual(saga().files.map((file) => file.mediaFileId), ['p1'])
})

test('progress ticks reach the live store and leave the catalog item alone', async () => {
  const owner = fresh('ticks')
  await manager.enqueueDownload({ mediaId: 'doc', mediaType: 'tv_series', title: 'Doc', files: [{ mediaFileId: 'd1' }, { mediaFileId: 'd2' }] })
  await until(() => enqueued.length === 1)
  const doc = () => itemOf('doc', owner)!
  const [d1, d2] = enqueued[0]
  tick(d1, 'preparing', 0.2)
  await until(() => doc().status === 'downloading')
  await settle()
  const before = doc()
  tick(d1, 'transferring', 0.25)
  tick(d1, 'transferring', 0.42)
  await settle()
  assert.equal(doc(), before, 'a tick writes nothing into the catalog')
  assert.equal(before.progress, 0)
  assert.deepEqual(fileProgress.getFileProgress(before.storageId, 'd1'), { phase: 'transferring', percent: 42 })
  assert.equal(fileProgress.getFileProgress(before.storageId, 'd2'), undefined, 'the sibling episode shows no figure of its own')

  land(d1)
  await until(() => doc().files.length === 1)
  assert.equal(fileProgress.getFileProgress(before.storageId, 'd1'), undefined, 'a landed file leaves the live store')

  Object.assign(jobs.get(d2.id)!, { state: 'transferring', phase: 'transferring', progress: 0.6 })
  await manager.resumeIncompleteDownloads()
  assert.deepEqual(fileProgress.getFileProgress(before.storageId, 'd2'), { phase: 'transferring', percent: 60 },
    'a reconcile seeds the figure the ticks of the time away would have set')

  events.get('downloadFailed')!({ id: d2.id, mediaId: 'doc', error: 'timeout', reason: 'network', retryable: true })
  await until(() => !jobs.has(d2.id))
  assert.equal(fileProgress.getFileProgress(before.storageId, 'd2'), undefined, 'a parked file shows no figure while it waits')
  tick(d2, 'transferring', 0.7)
  await until(() => fileProgress.getFileProgress(before.storageId, 'd2') !== undefined)
  events.get('downloadFailed')!({ id: d2.id, mediaId: 'doc', error: 'HTTP 500', reason: 'server', retryable: false })
  await until(() => doc().status === 'error')
  assert.equal(fileProgress.getFileProgress(before.storageId, 'd2'), undefined, 'a failed file shows no figure')
})

test('cancelling one file leaves its siblings running', async () => {
  const owner = fresh('cancel-one')
  await manager.enqueueDownload({ mediaId: 'season', mediaType: 'tv_series', title: 'Season', files: ['c1', 'c2', 'c3'].map((mediaFileId) => ({ mediaFileId })) })
  await until(() => enqueued.length === 1)
  const season = () => itemOf('season', owner)
  const [c1, c2, c3] = enqueued[0]
  land(c1)
  await until(() => season()?.files.length === 1)
  tick(c2, 'transferring', 0.3)
  await until(() => season()?.status === 'downloading')

  await manager.cancelDownloadFiles(season()!, ['c2'])
  assert.deepEqual(queuedIds(season()), ['c1', 'c3'])
  assert.equal(season()?.status, 'downloading', 'the sibling keeps downloading')
  assert.ok(cancels.includes(c2.id))
  assert.equal(cancels.includes(c3.id), false)
  assert.equal(fileProgress.getFileProgress(season()!.storageId, 'c2'), undefined)

  events.get('downloadCancelled')!({ id: c2.id, mediaId: 'season' })
  await until(() => !jobs.has(c2.id))
  assert.deepEqual(queuedIds(season()), ['c1', 'c3'], 'the cancel event of a file no longer pending is only acknowledged')
  assert.equal(season()?.status, 'downloading')

  await manager.cancelDownloadFiles(season()!, ['c3'])
  assert.equal(season()?.status, 'ready', 'nothing left pending finishes the download with what landed')
  assert.deepEqual(season()?.files.map((file) => file.mediaFileId), ['c1'])

  await manager.enqueueDownload({ mediaId: 'pilot', mediaType: 'tv_series', title: 'Pilot', files: [{ mediaFileId: 'x1' }, { mediaFileId: 'x2' }] })
  await until(() => enqueued.length === 2)
  const pilot = () => itemOf('pilot', owner)
  const [x1] = enqueued[1]
  events.get('downloadCancelled')!({ id: x1.id, mediaId: 'pilot' })
  await until(() => !jobs.has(x1.id))
  assert.deepEqual(queuedIds(pilot()), ['x2'], 'cancel in the notification takes out its own file only')
  await manager.cancelDownloadFiles(pilot()!, ['x2'])
  assert.equal(pilot(), undefined, 'nothing pending and nothing landed removes the download')
})

test('removing one file of a series keeps the others and removes the item with the last', async () => {
  const owner = fresh('remove-one')
  await manager.enqueueDownload({ mediaId: 'run', mediaType: 'tv_series', title: 'Run', files: ['r1', 'r2', 'r3'].map((mediaFileId) => ({ mediaFileId })) })
  await until(() => enqueued.length === 1)
  const run = () => itemOf('run', owner)
  const [r1, r2, r3] = enqueued[0]
  const pathOf = (job: Job) => `matinee/media/${job.id}.mp4`
  for (const job of [r1, r2]) {
    disk.set(pathOf(job), 'video')
    land(job)
  }
  await until(() => run()?.files.length === 2)

  await manager.removeDownloadFiles(run()!, ['r1'])
  assert.deepEqual(run()?.files.map((file) => file.mediaFileId), ['r2'])
  assert.deepEqual(queuedIds(run()), ['r2', 'r3'])
  assert.equal(disk.has(pathOf(r1)), false)
  assert.equal(disk.has(pathOf(r2)), true)

  await manager.removeDownloadFiles(run()!, ['r3'])
  assert.ok(cancels.includes(r3.id), 'the running job of a removed file stops')
  assert.equal(run()?.status, 'ready')

  await manager.removeDownloadFiles(run()!, ['r2'])
  assert.equal(run(), undefined, 'the last file takes the download with it')
  assert.equal(disk.has(pathOf(r2)), false)
})

test('a playlist download stores its tracks with album, library and position and fetches the playlist detail without a cast request', async () => {
  const owner = fresh('mixtape')
  const playlist = { id: 'pl', name: 'Road trip', cover_url: '/api/assets?path=pl.jpg', is_public: false, owner: true, track_count: 4 }
  const tracks = [
    { media_file_id: 'm1', track_title: 'One', artist: 'Band', track_number: 1, disc_number: 2, album_id: 'alb-a', album_title: 'A', album_artist: 'Band',
      library_id: 'lib-1', duration_seconds: 200, poster_url: '/api/assets?path=a.jpg' },
    { media_file_id: 'gone', track_title: 'Gone', album_id: 'alb-a', album_title: 'A', unavailable: true },
    { media_file_id: 'm2', track_title: 'Two', album_id: 'alb-b', album_title: 'B', library_id: 'lib-2', poster_url: '/api/assets?path=b.jpg' },
    { media_file_id: 'm3', track_title: 'Three', album_id: 'alb-a', album_title: 'A', library_id: 'lib-1', poster_url: '/api/assets?path=a.jpg' },
  ]
  onRequest = async (path, options) => (path === '/playlists/pl' ? { playlist, tracks } : answer(path, options))
  const request = manager.playlistDownloadRequest(playlist, tracks, { audioKbps: 128 })!
  assert.deepEqual(request.files.map((file) => [file.mediaFileId, file.position]), [['m1', 0], ['m2', 1], ['m3', 2]],
    'unavailable tracks are left out and the order counts from 0')
  await manager.enqueueDownload(request)
  await until(() => enqueued.length === 1)
  const mix = () => itemOf('pl', owner)!
  const storageId = mix().storageId
  const sent = new Map(enqueued[0].map((job) => [job.id.slice(storageId.length + 1), job]))
  assert.deepEqual([...sent.keys()], ['pl-poster', 'alb-a-cover', 'alb-b-cover', 'm1', 'm2', 'm3'], 'each album gets one cover job')
  assert.equal(sent.get('pl-poster')!.downloadUrl, 'https://server.test/api/assets?path=pl.jpg')
  assert.equal(sent.get('alb-a-cover')!.downloadUrl, 'https://server.test/api/assets?path=a.jpg&w=480')
  assert.match(sent.get('m1')!.downloadUrl, /audio_kbps=128/)

  for (const key of ['m1', 'm2', 'm3', 'alb-a-cover', 'alb-b-cover']) land(sent.get(key)!, key.endsWith('-cover') ? 'jpg' : 'm4a')
  await until(() => mix().status === 'ready' && Object.keys(mix().covers ?? {}).length === 2 && mix().detail !== undefined)
  assert.deepEqual(mix().covers, { 'alb-a': `matinee/art/${storageId}-alb-a-cover.jpg`, 'alb-b': `matinee/art/${storageId}-alb-b-cover.jpg` })
  const one = mix().files[0]
  assert.deepEqual(
    [one.albumId, one.albumTitle, one.albumArtist, one.libraryId, one.trackNumber, one.discNumber, one.durationSeconds, one.position, one.audioKbps],
    ['alb-a', 'A', 'Band', 'lib-1', 1, 2, 200, 0, 128])
  assert.deepEqual(mix().files.map((file) => [file.mediaFileId, file.libraryId, file.position]), [['m1', 'lib-1', 0], ['m2', 'lib-2', 1], ['m3', 'lib-1', 2]])
  assert.deepEqual(mix().detail, { playlist, tracks })
  assert.ok(requested.includes('/playlists/pl'))
  assert.deepEqual(requested.filter((path) => path.includes('/cast') || path.startsWith('/media/') || path.startsWith('/media-files/') || path.startsWith('/downloads/status/')), [],
    'a playlist asks for no cast, no track lists and no subtitles')
})

test('a playlist request lists each track once in contiguous order and takes its poster from the playlist, else from its first track', () => {
  const track = (id: string, poster?: string) => ({ media_file_id: id, track_title: id, album_id: 'alb', album_title: 'Alb', poster_url: poster })
  const cases = [
    {
      rule: 'a repeated track appears once and the positions after it close up',
      playlist: { id: 'rep', name: 'Repeat', cover_url: '/api/assets?path=rep.jpg' },
      tracks: [track('t1', '/api/assets?path=a.jpg'), track('t2'), track('t1', '/api/assets?path=a.jpg'), track('t3')],
      files: [['t1', 0], ['t2', 1], ['t3', 2]],
      poster: '/api/assets?path=rep.jpg',
    },
    {
      rule: 'a playlist without a cover shows the cover of its first track',
      playlist: { id: 'bare', name: 'Bare', cover_url: '' },
      tracks: [track('t1', '/api/assets?path=a.jpg'), track('t2', '/api/assets?path=b.jpg')],
      files: [['t1', 0], ['t2', 1]],
      poster: '/api/assets?path=a.jpg',
    },
  ]
  for (const { rule, playlist, tracks, files, poster } of cases) {
    const request = manager.playlistDownloadRequest(playlist, tracks)!
    assert.deepEqual(request.files.map((file) => [file.mediaFileId, file.position]), files, rule)
    assert.equal(request.posterUrl, poster, rule)
  }
})

test('favorites keep the tracks of the favorites pages under a playlist entry of their own', async () => {
  const owner = fresh('hearts')
  const tracks = [{ media_file_id: 'f1', track_title: 'Loved', album_id: 'alb-f', album_title: 'F', library_id: 'lib-1' }]
  onRequest = async (path, options) => (path === '/music/favorites?page=1&limit=500' ? tracks : answer(path, options))
  await manager.enqueueDownload(manager.playlistDownloadRequest({ id: 'favorites', name: 'Favorites' }, tracks)!)
  await until(() => enqueued.length === 1)
  land(enqueued[0][0], 'm4a')
  const hearts = () => itemOf('favorites', owner)
  await until(() => hearts()?.status === 'ready' && hearts()?.detail !== undefined)
  assert.deepEqual(hearts()!.detail, { playlist: { id: 'favorites', name: 'Favorites', is_public: false, owner: false, track_count: 1 }, tracks })
  assert.ok(requested.includes('/music/favorites?page=1&limit=500'))
  assert.equal(requested.some((path) => path.startsWith('/playlists/')), false)
})

test('a track another download already holds is linked and not downloaded again', async () => {
  const owner = fresh('linker')
  const estimates: string[][] = []
  onRequest = async (path, options) => {
    if (path === '/downloads/estimate') estimates.push(JSON.parse(options.body).media_file_ids)
    return answer(path, options)
  }
  await manager.enqueueDownload({ mediaId: 'alb-a', mediaType: 'music', title: 'A', audioKbps: 0, files: [{ mediaFileId: 'm1' }] })
  await until(() => enqueued.length === 1)
  const album = () => itemOf('alb-a', owner)
  const shared = `matinee/media/${enqueued[0][0].id}.m4a`
  disk.set(shared, 'audio')
  land(enqueued[0][0], 'm4a')
  await until(() => album()?.status === 'ready')

  const tracks = [
    { media_file_id: 'm1', track_title: 'One', album_id: 'alb-a', album_title: 'A', library_id: 'lib-1' },
    { media_file_id: 'm2', track_title: 'Two', album_id: 'alb-b', album_title: 'B', library_id: 'lib-1' },
  ]
  await manager.enqueueDownload(manager.playlistDownloadRequest({ id: 'pl-link', name: 'Linked' }, tracks)!)
  await until(() => enqueued.length === 2)
  const mix = () => itemOf('pl-link', owner)
  assert.deepEqual(enqueued[1].map((job) => job.id), [`${mix()!.storageId}-m2`], 'the held track starts no native job')
  assert.equal(mix()!.files.find((file) => file.mediaFileId === 'm1')?.localPath, shared, 'the playlist points at the copy the album holds')
  assert.deepEqual(estimates.at(-1), ['m2'], 'and reserves no room for it')

  await manager.enqueueDownload(manager.playlistDownloadRequest({ id: 'pl-hq', name: 'Better' }, tracks, { audioKbps: 128 })!)
  await until(() => enqueued.length === 3)
  assert.ok(enqueued[2].some((job) => job.id.endsWith('-m1')), 'another bitrate is another file')

  playbackMemory.rememberDownloadProgress('m1', 30, false)
  await untilAsync(async () => (await playbackMemory.downloadProgress('m1')) !== undefined)
  await manager.removeDownloadFiles(album()!, ['m1'])
  assert.equal(album(), undefined)
  assert.equal(disk.has(shared), true, 'a file the playlist still lists stays on disk')
  await settle()
  assert.equal((await playbackMemory.downloadProgress('m1'))?.current_time_seconds, 30, 'and so does its playback memory')

  await manager.removeDownloadFiles(mix()!, ['m1'])
  assert.equal(disk.has(shared), false, 'the last download that lists it lets it go')
  await untilAsync(async () => (await playbackMemory.downloadProgress('m1')) === undefined)
})

test('a track whose held copy goes while the playlist waits on its estimate is fetched instead of linked', async () => {
  const owner = fresh('vanish')
  let estimate: ReturnType<typeof hold> | null = null
  onRequest = async (path, options) => {
    if (path === '/downloads/estimate' && estimate) await estimate.gate
    return answer(path, options)
  }
  const holdAlbum = async (mediaId: string, mediaFileId: string) => {
    await manager.enqueueDownload({ mediaId, mediaType: 'music', title: mediaId, files: [{ mediaFileId }] })
    await until(() => enqueued.some((batch) => batch.some((job) => job.mediaId === mediaId)))
    const job = enqueued.flat().find((sent) => sent.mediaId === mediaId)!
    disk.set(`matinee/media/${job.id}.m4a`, 'audio')
    land(job, 'm4a')
    await until(() => itemOf(mediaId, owner)?.status === 'ready')
    return `matinee/media/${job.id}.m4a`
  }
  const track = (id: string, album: string) => ({ media_file_id: id, track_title: id, album_id: album, album_title: album })
  const removedWhileWaiting = async (queuing: Promise<void>, album: string) => {
    await settle()
    await manager.removeDownload(itemOf(album, owner)!)
    const answered = estimate!
    estimate = null
    answered.release()
    await queuing
  }

  const first = await holdAlbum('alb-v', 'v1')
  const playlist = { id: 'pl-v', name: 'Vanish' }
  estimate = hold()
  const sent = enqueued.length
  await removedWhileWaiting(manager.enqueueDownload(manager.playlistDownloadRequest(playlist, [track('v1', 'alb-v'), track('v2', 'alb-v')])!), 'alb-v')
  assert.equal(disk.has(first), false)
  const mix = () => itemOf('pl-v', owner)!
  assert.deepEqual(mix().files, [], 'no entry points at the removed copy')
  assert.deepEqual(queuedIds(mix()), ['v1', 'v2'])
  await until(() => enqueued.length === sent + 1)
  assert.deepEqual(enqueued.at(-1)!.map((job) => job.id), [`${mix().storageId}-v1`, `${mix().storageId}-v2`])

  const second = await holdAlbum('alb-w', 'w1')
  estimate = hold()
  const joined = enqueued.length
  await removedWhileWaiting(manager.enqueueDownload(manager.playlistDownloadRequest(playlist,
    [track('v1', 'alb-v'), track('v2', 'alb-v'), track('w1', 'alb-w'), track('w3', 'alb-w')])!), 'alb-w')
  assert.equal(disk.has(second), false)
  assert.deepEqual(mix().files, [], 'a join links nothing that has gone either')
  assert.deepEqual(queuedIds(mix()), ['v1', 'v2', 'w1', 'w3'], 'and fetches the track itself')
  await until(() => enqueued.length === joined + 1)
  assert.deepEqual(enqueued.at(-1)!.map((job) => job.id), [`${mix().storageId}-w1`, `${mix().storageId}-w3`])

  const third = await holdAlbum('alb-x', 'x1')
  const write = hold()
  writeGate = write.gate
  const removing = manager.removeDownload(itemOf('alb-x', owner)!)
  await settle()
  const late = manager.enqueueDownload(manager.playlistDownloadRequest({ id: 'pl-x', name: 'Late' }, [track('x1', 'alb-x')])!)
  await settle()
  writeGate = Promise.resolve()
  write.release()
  await Promise.all([removing, late])
  assert.equal(disk.has(third), false)
  assert.deepEqual(itemOf('pl-x', owner)!.files, [], 'a removal still on its way to disk is never linked')
  assert.deepEqual(queuedIds(itemOf('pl-x', owner)), ['x1'])
})

test('a playlist queued again takes the order and albums of its latest request', async () => {
  const owner = fresh('reorder')
  const track = (id: string, album = 'alb-r') => ({ media_file_id: id, track_title: id, album_id: album, album_title: album, library_id: 'lib-1' })
  const playlist = { id: 'pl-r', name: 'Reorder' }
  await manager.enqueueDownload(manager.playlistDownloadRequest(playlist, [track('r1'), track('r2'), track('r3')])!)
  await until(() => enqueued.length === 1)
  const mix = () => itemOf('pl-r', owner)!
  for (const job of enqueued[0]) land(job, 'm4a')
  await until(() => mix().status === 'ready')
  const order = () => Object.fromEntries([...mix().files, ...((mix().pendingRequest as { files?: { mediaFileId: string; position?: number }[] })?.files ?? [])]
    .map((file) => [file.mediaFileId, file.position]))

  await manager.enqueueDownload(manager.playlistDownloadRequest(playlist, [track('r3', 'alb-s'), track('r1'), track('r4')])!)
  assert.deepEqual(mix().files.map((file) => [file.mediaFileId, file.position, file.albumId]), [['r1', 1, 'alb-r'], ['r2', undefined, 'alb-r'], ['r3', 0, 'alb-s']],
    'downloaded tracks move to their new place, and one the playlist dropped keeps no place')
  assert.deepEqual(order(), { r1: 1, r2: undefined, r3: 0, r4: 2 })

  await until(() => enqueued.length === 2)
  await manager.enqueueDownload(manager.playlistDownloadRequest(playlist, [track('r4'), track('r5'), track('r3', 'alb-s'), track('r1')])!)
  assert.equal(mix().status, 'queued')
  assert.deepEqual(order(), { r1: 3, r2: undefined, r3: 2, r4: 0, r5: 1 }, 'a join reorders the downloaded and the pending tracks too')
})

test('a completion that still has to ask for its track list holds back no cancel of another download', async () => {
  const owner = fresh('slow-tracks')
  let tracks: ReturnType<typeof hold> | null = null
  onRequest = async (path, options) => {
    if (path !== '/media-files/s1/tracks') return answer(path, options)
    if (!tracks) throw new Error('Network Error')
    await tracks.gate
    return [{ index: 1 }]
  }
  await manager.enqueueDownload({ mediaId: 'slow', mediaType: 'movie', title: 'Slow', files: [{ mediaFileId: 's1' }] })
  await manager.enqueueDownload({ mediaId: 'other', mediaType: 'tv_series', title: 'Other', files: [{ mediaFileId: 'o1' }, { mediaFileId: 'o2' }] })
  await until(() => enqueued.length === 2)
  tracks = hold()
  land(enqueued.flat().find((job) => job.mediaId === 'slow')!)
  await until(() => requested.filter((path) => path === '/media-files/s1/tracks').length === 2)

  let cancelled = false
  void manager.cancelDownloadFiles(itemOf('other', owner)!, ['o2']).then(() => { cancelled = true })
  await until(() => cancelled)
  assert.deepEqual(queuedIds(itemOf('other', owner)), ['o1'])
  tracks.release()
  await until(() => itemOf('slow', owner)?.files.length === 1)
  assert.deepEqual(itemOf('slow', owner)!.files[0].tracks, [{ index: 1 }], 'the track list the start missed is still stored')
})

test('a track added on the server after the page loaded its list is still fetched by the next sync', async () => {
  const owner = fresh('late-track')
  const track = (id: string) => ({ media_file_id: id, track_title: id, album_id: 'alb', album_title: 'Alb', library_id: 'lib-1' })
  const playlist = { id: 'pl-late', name: 'Late', is_public: false, owner: true, track_count: 3 }
  const server = [track('l1'), track('l2'), track('l3')]
  onRequest = async (path, options) => (path === '/playlists/pl-late' ? { playlist, tracks: server } : answer(path, options))
  await manager.enqueueDownload(manager.playlistDownloadRequest(playlist, server.slice(0, 2))!)
  await until(() => enqueued.length === 1)
  for (const job of enqueued[0]) land(job, 'm4a')
  const mix = () => itemOf('pl-late', owner)!
  await until(() => mix().status === 'ready' && mix().detail !== undefined)
  assert.deepEqual((mix().detail as { tracks: { media_file_id: string }[] }).tracks.map((entry) => entry.media_file_id), ['l1', 'l2'],
    'the stored list holds only what the download asked for')
  assert.deepEqual(playlistDiff(mix(), server).add.map((entry) => entry.media_file_id), ['l3'])
})

test('a playlist cancelled or removed while a sync waits to join it keeps the cancelled tracks away and does not come back', async () => {
  const track = (id: string) => ({ media_file_id: id, track_title: id, album_id: 'alb', album_title: 'Alb', library_id: 'lib-1' })
  const playlist = { id: 'pl-race', name: 'Race' }
  const stops = [
    { rule: 'a cancel', stop: (key: ItemKey) => manager.cancelDownload(key), left: ['r1', 'r4'] },
    { rule: 'a removal', stop: (key: ItemKey) => manager.removeDownload(key), left: null },
  ]
  for (const [index, { rule, stop, left }] of stops.entries()) {
    const owner = fresh(`join-race-${index}`)
    let estimate: ReturnType<typeof hold> | null = null
    onRequest = async (path, options) => {
      if (path === '/downloads/estimate' && estimate) await estimate.gate
      return answer(path, options)
    }
    await manager.enqueueDownload(manager.playlistDownloadRequest(playlist, [track('r1'), track('r2'), track('r3')])!)
    await until(() => enqueued.length === 1)
    land(enqueued[0][0], 'm4a')
    await until(() => itemOf('pl-race', owner)?.files.length === 1)
    estimate = hold()
    const following = manager.enqueueDownload(manager.playlistDownloadRequest(playlist, ['r1', 'r2', 'r3', 'r4'].map(track))!, { follow: true })
    await settle()
    await stop(itemOf('pl-race', owner)!)
    const answered = estimate
    estimate = null
    answered.release()
    await following
    await settle()
    const mix = itemOf('pl-race', owner)
    if (left === null) {
      assert.equal(mix, undefined, `${rule} is not undone by the sync`)
      assert.equal(enqueued.length, 1, rule)
      continue
    }
    assert.deepEqual(queuedIds(mix), left, `${rule} leaves only the held track and the one the server added`)
    await until(() => enqueued.length === 2)
    assert.deepEqual(enqueued[1].map((job) => job.id), [`${mix!.storageId}-r4`], rule)
  }
})

test('a ready playlist removed while a sync waits on its estimate is not recreated', async () => {
  const owner = fresh('ready-race')
  const track = (id: string) => ({ media_file_id: id, track_title: id, album_id: 'alb', album_title: 'Alb', library_id: 'lib-1' })
  const playlist = { id: 'pl-ready', name: 'Ready' }
  let estimate: ReturnType<typeof hold> | null = null
  onRequest = async (path, options) => {
    if (path === '/downloads/estimate' && estimate) await estimate.gate
    return answer(path, options)
  }
  await manager.enqueueDownload(manager.playlistDownloadRequest(playlist, [track('y1')])!)
  await until(() => enqueued.length === 1)
  land(enqueued[0][0], 'm4a')
  await until(() => itemOf('pl-ready', owner)?.status === 'ready')
  estimate = hold()
  const following = manager.enqueueDownload(manager.playlistDownloadRequest(playlist, [track('y1'), track('y2')])!, { follow: true }).catch(() => {})
  await settle()
  await manager.removeDownload(itemOf('pl-ready', owner)!)
  estimate.release()
  await following
  assert.equal(itemOf('pl-ready', owner), undefined)
  assert.equal(enqueued.length, 1)
})

test('cancelling a series with an episode on the device takes the stills of the cancelled episodes with it', async () => {
  const owner = fresh('still-cancel')
  const still = (id: string) => ({ mediaFileId: id, stillUrl: `/api/assets?path=${id}.jpg` })
  await manager.enqueueDownload({ mediaId: 'stills', mediaType: 'tv_series', title: 'Stills', files: [still('s1'), still('s2'), still('s3')] })
  await until(() => enqueued.length === 1)
  const show = () => itemOf('stills', owner)!
  land(enqueued[0].find((job) => job.id.endsWith('-s1'))!)
  await until(() => show().files.length === 1)
  cancels.length = 0
  await manager.cancelDownload(show())
  await settle()
  const storageId = show().storageId
  for (const id of ['s2', 's3']) {
    assert.ok(cancels.includes(`${storageId}-${id}-still`), `the still of ${id} stops with its episode`)
  }
  assert.equal(cancels.includes(`${storageId}-s1-still`), false, 'the episode on the device keeps its still')
  assert.equal(show().status, 'ready')
})

test('a download waiting for Wi-Fi offers no retry, shows as waiting through a reconcile, and stops waiting once the native queue resumes it', async () => {
  const owner = fresh('metered')
  await manager.enqueueDownload({ mediaId: 'wifi', mediaType: 'movie', title: 'Wifi', files: [{ mediaFileId: 'w1' }] })
  await until(() => enqueued.length === 1)
  const film = () => itemOf('wifi', owner)!
  const [job] = enqueued[0]
  tick(job, 'transferring', 0.37)
  await until(() => film().status === 'downloading')
  events.get('downloadFailed')!({ id: job.id, mediaId: 'wifi', error: 'Waiting for Wi-Fi', reason: 'metered', retryable: true })
  await until(() => film().reason === 'metered')
  assert.equal(film().status, 'queued')
  assert.equal(manager.canRetryDownload(film()), false, 'the wait ends by itself, so a retry would do nothing')
  jobs.set(job.id, { ...job, state: 'transferring', phase: 'transferring', progress: 0.37, reason: 'metered', retryable: true })
  await manager.resumeIncompleteDownloads()
  assert.equal(fileProgress.getFileProgress(film().storageId, 'w1'), undefined, 'iOS keeps the parked job running, and its frozen figure is not shown')
  assert.deepEqual(fileDownloadState(film(), 'w1', fileProgress.getFileProgress), { kind: 'waiting', reason: 'metered' })
  assert.equal(enqueued.length, 1, 'a parked job is not started again')
  events.get('downloadResumed')!({ id: job.id, mediaId: 'wifi' })
  await until(() => film().reason === undefined)
  assert.equal(film().status, 'queued', 'a resumed job may still wait behind another download')
  assert.deepEqual(fileDownloadState(film(), 'w1', fileProgress.getFileProgress), { kind: 'waiting' })
})

test('a download follows its replaced files to their new ids, and a repeated completion deletes none of them', async () => {
  const owner = fresh('replaced')
  await manager.enqueueDownload({ mediaId: 'show', mediaType: 'tv_series', title: 'Show', files: [
    { mediaFileId: 'old1', seasonNumber: 1, episodeNumber: 1, stillUrl: '/still1' }, { mediaFileId: 'old2', seasonNumber: 1, episodeNumber: 2 },
  ] })
  await until(() => enqueued.length === 1)
  const show = () => itemOf('show', owner)!
  const job = (id: string) => enqueued[0].find((entry) => entry.id.endsWith('-' + id))!
  const path = `matinee/media/${job('old1').id}.mp4`
  disk.set(path, 'video')
  land(job('old1'))
  land(job('old1-still'), 'jpg')
  await until(() => show().stills?.old1 !== undefined && show().files.length === 1)
  await catalog.updateItem(show(), { episodesBySeason: { 1: [{ id: 'e1', media_file_id: 'old1' }, { id: 'e2', media_file_id: null }] } })
  playbackMemory.rememberDownloadProgress('old1', 640, false)
  await settle()

  const listed = { seasons: [{ season_number: 1, episodes: [{ episode_number: 1, media_file_id: 'new1' }, { episode_number: 2, media_file_id: 'new2' }] }] }
  await manager.followReplacedFiles('show', listed)
  assert.deepEqual(show().files.map((file) => [file.mediaFileId, file.localPath]), [['new1', path]])
  assert.deepEqual(queuedIds(show()), ['new1', 'old2'], 'the native job of the second episode still goes by its old id')
  assert.deepEqual(Object.keys(show().stills!), ['new1'])
  assert.deepEqual(Object.keys(show().estimate!).sort(), ['new1', 'old2'])
  assert.deepEqual(show().detail, listed)
  assert.deepEqual(show().episodesBySeason, { 1: [{ id: 'e1', media_file_id: 'new1' }, { id: 'e2', media_file_id: null }] })
  assert.equal((await playbackMemory.downloadProgress('new1'))?.current_time_seconds, 640)
  assert.equal(await playbackMemory.downloadProgress('old1'), undefined)

  jobs.set(job('old1').id, { ...job('old1'), state: 'completed' })
  land(job('old1'))
  await until(() => !jobs.has(job('old1').id))
  await settle()
  assert.ok(disk.has(path), 'the native side repeats a completion it could not hand over, and the copy stays')
  assert.equal(show().files.length, 1)
  land(job('old2'))
  await until(() => show().status === 'ready')
  await manager.followReplacedFiles('show', listed)
  assert.deepEqual(show().files.map((file) => file.mediaFileId), ['new1', 'new2'])
})

test('a retry asks for the file that replaced the one it failed on', async () => {
  const owner = fresh('retried')
  await manager.enqueueDownload({ mediaId: 'film', mediaType: 'movie', title: 'Film', files: [{ mediaFileId: 'old' }] })
  await until(() => enqueued.length === 1)
  const film = () => itemOf('film', owner)!
  const [job] = enqueued[0]
  onRequest = async (path, options) => (path === '/media-files/old/tracks' ? { audio: ['old'] } : answer(path, options))
  events.get('downloadFailed')!({ id: job.id, mediaId: 'film', error: 'gone', reason: 'server', retryable: false })
  await until(() => film().status === 'error')
  onRequest = async (path, options) => (path === '/media/film' ? { id: 'film', files: [{ id: 'new' }] } : answer(path, options))
  requested.length = 0
  await Promise.all([manager.retryDownload(film()), manager.retryDownload(film())])
  await until(() => enqueued.length === 2)
  assert.deepEqual(queuedIds(film()), ['new'])
  assert.deepEqual(enqueued[1].map((entry) => entry.id), [`${film().storageId}-new`])
  assert.ok(requested.includes('/media-files/new/tracks'), 'the track list of the old file does not describe the new one')
  await settle()
  assert.equal(enqueued.length, 2, 'a second tap finds the download already running')
})

test('a retry of a download removed while the server is asked does not bring it back', async () => {
  const owner = fresh('retried-gone')
  await manager.enqueueDownload({ mediaId: 'film', mediaType: 'movie', title: 'Film', files: [{ mediaFileId: 'old' }] })
  await until(() => enqueued.length === 1)
  const film = () => itemOf('film', owner)
  events.get('downloadFailed')!({ id: enqueued[0][0].id, mediaId: 'film', error: 'gone', reason: 'server', retryable: false })
  await until(() => film()?.status === 'error')
  const slow = hold()
  onRequest = async (path, options) => { if (path === '/media/film') await slow.gate; return answer(path, options) }
  const retry = manager.retryDownload(film()!)
  await settle()
  await manager.removeDownload(film()!)
  slow.release()
  await retry
  await settle()
  assert.equal(film(), undefined)
  assert.equal(enqueued.length, 1)
})

test('subtitles that arrive while a file is followed to its new id stay with the copy', async () => {
  const owner = fresh('followed-subtitles')
  const slow = hold()
  let asked = false
  onRequest = async (path, options) => {
    if (!path.startsWith('/downloads/status/old')) return answer(path, options)
    asked = true
    await slow.gate
    return { status: 'none', subtitles: [{ index: 2, language: 'de', title: 'Deutsch', forced: false, default: true, url: '/api/media-files/f/subtitles/2.vtt' }] }
  }
  onText = async () => ({ ok: true, status: 200, body: 'WEBVTT\n\n00:01.000 --> 00:02.000\nHallo\n' })
  await manager.enqueueDownload({ mediaId: 'film', mediaType: 'movie', title: 'Film', files: [{ mediaFileId: 'old' }] })
  await until(() => enqueued.length === 1)
  land(enqueued[0][0])
  await until(() => asked)
  const film = () => itemOf('film', owner)!
  await manager.followReplacedFiles('film', { files: [{ id: 'new' }] })
  assert.equal(film().files[0].mediaFileId, 'new')
  slow.release()
  await until(() => film().files[0].subtitles !== undefined)
  assert.equal(film().files[0].subtitles!.length, 1)
  assert.ok(disk.has(film().files[0].subtitles![0].localPath))
})
