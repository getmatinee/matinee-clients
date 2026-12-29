// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the free space check before a download

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

type Answer = (ids: string[]) => Promise<unknown>
const asked: string[][] = []
const sized = (ids: string[], bytes: number) => ({ bytes: ids.length * bytes, files: Object.fromEntries(ids.map((id) => [id, bytes])) })
let answer: Answer = async (ids) => sized(ids, 1)

Object.assign(globalThis, {
  spaceTest: {
    request: async (path: string, options: { body: string }) => {
      assert.equal(path, '/downloads/estimate')
      const ids = JSON.parse(options.body).media_file_ids as string[]
      asked.push(ids)
      return answer(ids)
    },
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/offline/') && specifier === '../api') {
      return { url: `data:text/javascript,${encodeURIComponent('export const request=(...x)=>globalThis.spaceTest.request(...x)')}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { FREE_SPACE_MARGIN_BYTES, downloadFits, estimateDownloadBytes, reservedDownloadBytes, totalBytes } = await import('./downloadSpace.ts')
hooks.deregister()

const GB = 1024 * 1024 * 1024

test('a download that leaves the margin free fits, one that eats into it does not', () => {
  assert.equal(downloadFits(4 * GB, 3 * GB), true)
  assert.equal(downloadFits(4 * GB, 4 * GB - FREE_SPACE_MARGIN_BYTES), true)
  assert.equal(downloadFits(4 * GB, 4 * GB - FREE_SPACE_MARGIN_BYTES + 1), false)
  assert.equal(downloadFits(GB, 2 * GB), false)
})

test('an unknown free space or size passes rather than blocking every download', () => {
  assert.equal(downloadFits(null, 3 * GB), true)
  assert.equal(downloadFits(4 * GB, null), true)
})

test('queued and running downloads reserve what they still have to write', () => {
  const file = (mediaFileId: string, sizeBytes: number) => ({ mediaFileId, sizeBytes })
  const items: Parameters<typeof reservedDownloadBytes>[0] = [
    { storageId: 'queued', status: 'queued', files: [], estimate: { a: 3 * GB } },
    { storageId: 'running', status: 'downloading', files: [file('old', 5 * GB), file('b', GB)], estimate: { b: GB, c: 3 * GB } },
    { storageId: 'done', status: 'ready', files: [file('d', GB)], estimate: { d: 9 * GB } },
    { storageId: 'failed', status: 'error', files: [], estimate: { e: 9 * GB } },
    { storageId: 'unknown', status: 'queued', files: [] },
  ]
  const jobs = [
    { id: 'running-c', state: 'transferring', bytesDownloaded: GB },
    { id: 'running-b', state: 'completed', bytesDownloaded: GB },
    { id: 'queued-a', state: 'failed', bytesDownloaded: GB },
  ]
  assert.equal(reservedDownloadBytes(items, jobs), 3 * GB + 2 * GB, 'landed files and partial transfers are already on the disk, finished and failed items reserve nothing')
  assert.equal(reservedDownloadBytes(items, []), 3 * GB + 3 * GB)
  assert.equal(reservedDownloadBytes([{ storageId: 'over', status: 'downloading', files: [file('x', 2 * GB)], estimate: { x: GB } }], []), 0, 'a render larger than its estimate never frees space')
})

test('a completed job not yet in the catalog counts its bytes once', () => {
  const items = [{ storageId: 's', status: 'downloading', files: [], estimate: { a: GB, b: GB } }]
  assert.equal(reservedDownloadBytes(items, [{ id: 's-a', state: 'completed', bytesDownloaded: GB }]), GB)
})

test('each file claims only its own share, so a larger sibling landing small frees nothing it did not claim', () => {
  const items = [{ storageId: 's', status: 'downloading', files: [{ mediaFileId: 'big', sizeBytes: GB }], estimate: { big: 4 * GB, next: 2 * GB } }]
  assert.equal(reservedDownloadBytes(items, [{ id: 's-poster', state: 'transferring', bytesDownloaded: GB }]), 2 * GB, 'artwork transfers are no part of a file share')
})

const ids = (count: number) => Array.from({ length: count }, (_, index) => `f${index}`)

test('the size of more files than the server takes in one request is asked in batches and kept file by file', async () => {
  asked.length = 0
  answer = async (batch) => sized(batch, 10)
  const files = ids(1200)
  const sizes = await estimateDownloadBytes(files)
  assert.equal(totalBytes(sizes!), 12_000)
  assert.equal(sizes!.f700, 10)
  assert.deepEqual(asked.map((batch) => batch.length), [500, 500, 200])
  assert.deepEqual(asked.flat(), files)
})

test('one failed batch or file leaves the size unknown and never answers the sizes of the others', async () => {
  for (const failure of [
    async () => { throw new Error('HTTP 500') },
    async () => ({ error: 'no size' }),
    async (batch: string[]) => sized(batch.slice(1), 10),
  ]) {
    asked.length = 0
    answer = async (batch) => (batch[0] === 'f500' ? failure(batch) : sized(batch, 10))
    assert.equal(await estimateDownloadBytes(ids(1200)), null)
    assert.equal(asked.length, 3)
  }
})

test('no files need no request, and files without any size are an unknown size', async () => {
  asked.length = 0
  assert.deepEqual(await estimateDownloadBytes([]), {})
  assert.equal(asked.length, 0)
  answer = async (batch) => sized(batch, 0)
  assert.equal(await estimateDownloadBytes(ids(3)), null)
})
