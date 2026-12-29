// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Storage cleanup accounts for unassigned files and preserves every owned or active download with its subtitle files

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const item = (owner: string | undefined, storageId: string, name: string) => ({
  owner, storageId, mediaId: name, title: name, mediaType: 'movie', status: 'ready',
  files: [{ mediaFileId: name, localPath: 'matinee/media/' + name + '.mp4', sizeBytes: 100, container: 'mp4' }], artwork: {},
})
const first = item('["https://server.test","first"]', 'first-store', 'first')
const subtitle = { language: 'de', title: '', forced: false, default: false, localPath: 'matinee/media/first.0.vtt', sizeBytes: 10 }
const files = new Map<string, number>([
  ['matinee/media/first.mp4', 100], ['matinee/media/second.mp4', 100], ['matinee/media/old.mp4', 100],
  ['matinee/media/orphan.mp4', 100], ['matinee/media/active.mp4.part', 100], ['matinee/media/second-store-unused.mp4.part', 100],
  ['matinee/art/orphan.jpg', 50], ['matinee/media/first.0.vtt', 10],
])
const DIRECTORIES = ['matinee/media', 'matinee/art']
let catalogText = JSON.stringify({ items: [{ ...first, files: [{ ...first.files[0], subtitles: [subtitle] }] }, item('["https://server.test","second"]', 'second-store', 'second'), item(undefined, '', 'old')] })
let failDelete = false

Object.assign(globalThis, {
  storageTest: {
    downloads: {
      readDocument: async (path: string) => (path === 'matinee/catalog.json' ? catalogText : null),
      writeDocument: async (path: string, data: string) => { if (path === 'matinee/catalog.json') catalogText = data },
      documentInfo: async (path: string) => DIRECTORIES.includes(path)
        ? { exists: true, isDirectory: true, sizeBytes: 0 }
        : { exists: files.has(path), isDirectory: false, sizeBytes: files.get(path) ?? 0 },
      listDocuments: async (path: string) => [...files.keys()].filter((name) => name.startsWith(path + '/')).map((name) => name.split('/').pop()),
      deleteDocument: async (path: string) => {
        if (failDelete) throw new Error('disk unavailable')
        files.delete(path)
      },
      getState: async () => ({ running: true, jobs: [{ id: 'active', state: 'transferring' }] }),
    },
    storage: { getItem: async () => null, setItem: async () => {} },
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/offline/')) {
      const modules: Record<string, string> = {
        '../../modules/downloads': 'export default globalThis.storageTest.downloads',
        '../api': 'export const connectionScope=()=>null',
        '@react-native-async-storage/async-storage': 'export default globalThis.storageTest.storage',
      }
      if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { inspectDownloadStorage, removeUnassignedDownloads } = await import('./storage.ts')
hooks.deregister()

test('unassigned cleanup preserves other accounts and active native jobs', async () => {
  const usage = await inspectDownloadStorage()
  assert.equal(usage.totalBytes, 660)
  assert.equal(usage.unassignedBytes, 250, 'the subtitle file of an owned download is not unassigned')
  failDelete = true
  await assert.rejects(removeUnassignedDownloads(), /disk unavailable/)
  assert.equal(JSON.parse(catalogText).items.length, 3)
  assert.equal(files.size, 8)
  failDelete = false
  await removeUnassignedDownloads()
  assert.equal(JSON.parse(catalogText).items.length, 2)
  assert.equal(files.size, 5)
  assert.ok(files.has('matinee/media/first.0.vtt'))
  const after = await inspectDownloadStorage()
  assert.equal(after.totalBytes, 410)
  assert.equal(after.unassignedBytes, 0)
  assert.ok(files.has('matinee/media/second.mp4'))
  assert.ok(files.has('matinee/media/active.mp4.part'))
  assert.ok(files.has('matinee/media/second-store-unused.mp4.part'))
})
