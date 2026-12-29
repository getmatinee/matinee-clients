// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The server's positions reach the progress memory of the account that asked for them, title by title, whatever else the catalog holds

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { progressScope } from '../progressQueueCore.ts'

let scope: string | null = null
const asked: string[] = []
let answer: (mediaId: string) => Promise<unknown[]> = async () => []
const values = new Map<string, string>()

Object.assign(globalThis, {
  positionTest: {
    api: {
      connectionScope: () => scope,
      getMediaPlaybackState: (mediaId: string) => {
        asked.push(mediaId)
        return answer(mediaId)
      },
    },
    storage: {
      getItem: async (key: string) => values.get(key) ?? null,
      setItem: async (key: string, value: string) => { values.set(key, value) },
    },
    downloads: {
      readDocument: async () => null,
      writeDocument: async () => {},
      deleteDocument: async () => {},
    },
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/offline/')) {
      const modules: Record<string, string> = {
        '../api': 'const a=globalThis.positionTest.api;export const connectionScope=()=>a.connectionScope(),getMediaPlaybackState=(id)=>a.getMediaPlaybackState(id)',
        '../progressQueue': 'export const flushProgressQueue=async()=>true',
        '@react-native-async-storage/async-storage': 'export default globalThis.positionTest.storage',
        '../../modules/downloads': 'export default globalThis.positionTest.downloads',
      }
      if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const catalog = await import('./catalog.ts')
const memory = await import('./downloadProgress.ts')
const { syncDownloadPositions } = await import('./positionSync.ts')
hooks.deregister()

const anna = progressScope('https://home.test', 'anna')!
const ben = progressScope('https://home.test', 'ben')!
await catalog.loadCatalog()

const held = (owner: string, mediaId: string, mediaType: string, fileId: string) => catalog.upsertItem({
  owner, storageId: `${owner}-${mediaId}`, mediaId, mediaType, title: mediaId, artwork: {}, status: 'ready', progress: 100,
  files: [{ mediaFileId: fileId, localPath: `matinee/media/${fileId}.mp4`, sizeBytes: 1, container: 'mp4' }],
})
const played = (fileId: string, seconds: number) => [{ media_file_id: fileId, current_time_seconds: seconds, watched: false, last_played_at: '2026-12-01T10:00:00Z' }]
const refused = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status })
const hold = () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  return { gate, release }
}
const recalled = async (owner: string, fileId: string) => {
  const before = scope
  scope = owner
  const state = await memory.downloadProgress(fileId)
  scope = before
  return state?.current_time_seconds
}

test('a playlist or a refused title never ends the pass for the titles after it', async () => {
  scope = anna
  await held(anna, 'mix', 'playlist', 'track-1')
  await held(anna, 'gone', 'movie', 'gone-file')
  await held(anna, 'film', 'movie', 'film-file')
  answer = async (mediaId) => {
    if (mediaId === 'mix') throw refused(404)
    if (mediaId === 'gone') throw refused(404)
    return played('film-file', 300)
  }
  asked.length = 0
  await syncDownloadPositions(1_000)
  assert.deepEqual(asked, ['gone', 'film'], 'a playlist has no playback state on the server')
  assert.equal(await recalled(anna, 'film-file'), 300)
  asked.length = 0
  await syncDownloadPositions(2_000)
  assert.deepEqual(asked, [], 'a pass that went through every title is not repeated within ten minutes')
})

test('a server that gives no answer leaves the next pass free to run at once', async () => {
  scope = anna
  answer = async () => { throw new Error('Network Error') }
  asked.length = 0
  await syncDownloadPositions(20 * 60_000)
  assert.deepEqual(asked, ['gone'], 'the pass stops at the first title without an answer')
  answer = async (mediaId) => (mediaId === 'film' ? played('film-file', 400) : [])
  asked.length = 0
  await syncDownloadPositions(20 * 60_000 + 1)
  assert.deepEqual(asked, ['gone', 'film'])
  assert.equal(await recalled(anna, 'film-file'), 400)
})

test('an answer that lands after a profile switch stays with the account that asked for it', async () => {
  await held(ben, 'film', 'movie', 'film-file')
  scope = anna
  const slow = hold()
  answer = async (mediaId) => {
    if (mediaId !== 'film') return []
    await slow.gate
    return played('film-file', 4_320)
  }
  asked.length = 0
  const pass = syncDownloadPositions(60 * 60_000)
  while (!asked.includes('film')) await new Promise((resolve) => setImmediate(resolve))
  scope = ben
  answer = async () => []
  slow.release()
  await pass
  assert.equal(await recalled(ben, 'film-file'), undefined, 'the account switched to never gets the position of the one before')
  assert.equal(await recalled(anna, 'film-file'), 4_320)
})

test('a call from the account switched to while a pass runs follows that pass', async () => {
  await held(ben, 'series', 'tv_series', 'episode-file')
  scope = anna
  const slow = hold()
  answer = async (mediaId) => {
    if (mediaId === 'film' && scope === anna) await slow.gate
    return mediaId === 'series' ? played('episode-file', 90) : []
  }
  asked.length = 0
  const pass = syncDownloadPositions(2 * 60 * 60_000)
  while (!asked.includes('film')) await new Promise((resolve) => setImmediate(resolve))
  scope = ben
  await syncDownloadPositions(2 * 60 * 60_000)
  slow.release()
  await pass
  assert.ok(asked.includes('series'), 'the second account gets its own pass once the first one ends')
  assert.equal(await recalled(ben, 'episode-file'), 90)
})
