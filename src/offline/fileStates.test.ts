// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks that every file of a download reports its own state and that live progress reaches the pages only when the figure changes

import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { clearFileProgress, clearItemProgress, getFileProgress, setFileProgress, subscribeFileProgress, type FileProgress } from './fileProgress.ts'
import { fileDownloadState, fileStateReader, itemTransfer, transferReader, type LiveProgress } from './fileStates.ts'
import type { DownloadedItem } from './types.ts'

function series(status: DownloadedItem['status'], extra: Partial<DownloadedItem> = {}): DownloadedItem {
  return {
    owner: 'o', storageId: 'show-store', mediaId: 'show', mediaType: 'tv_series', title: 'Show', status, progress: 0, artwork: {},
    files: [{ mediaFileId: 'e1', localPath: 'matinee/media/show-store-e1.mp4', sizeBytes: 10, container: 'mp4' }],
    pendingRequest: { mediaId: 'show', mediaType: 'tv_series', title: 'Show', files: [{ mediaFileId: 'e2' }, { mediaFileId: 'e3' }] },
    ...extra,
  }
}

function live(entries: Record<string, FileProgress>): LiveProgress {
  return (storageId, mediaFileId) => entries[storageId + ':' + mediaFileId]
}

const idle = live({})

test('one episode in flight leaves its sibling episodes at none', () => {
  const item = series('downloading', { pendingRequest: { mediaId: 'show', mediaType: 'tv_series', title: 'Show', files: [{ mediaFileId: 'e2' }] } })
  const running = live({ 'show-store:e2': { phase: 'transferring', percent: 40 } })
  assert.deepEqual(fileDownloadState(item, 'e2', running), { kind: 'downloading', percent: 40 })
  assert.deepEqual(fileDownloadState(item, 'e3', running), { kind: 'none' })
  assert.deepEqual(fileDownloadState(item, 'e4', running), { kind: 'none' })
  assert.deepEqual(fileDownloadState(item, 'e1', running), { kind: 'done' }, 'an episode downloaded earlier stays done')
})

test('a requested file waits until the native job reports it, then follows its phase', () => {
  const item = series('queued')
  assert.deepEqual(fileDownloadState(item, 'e2', idle), { kind: 'waiting' })
  assert.deepEqual(fileDownloadState(series('queued', { reason: 'metered' }), 'e2', idle), { kind: 'waiting', reason: 'metered' }, 'a parked file says what it waits for')
  assert.deepEqual(fileDownloadState(item, 'e2', live({ 'show-store:e2': { phase: 'preparing', percent: 15 } })), { kind: 'preparing', percent: 15 })
  assert.deepEqual(fileDownloadState(series('downloading'), 'e3', live({ 'show-store:e3': { phase: 'transferring', percent: 70 } })), { kind: 'downloading', percent: 70 })
  assert.deepEqual(fileDownloadState(series('downloading'), 'e2', live({ 'other-store:e2': { phase: 'transferring', percent: 70 } })), { kind: 'waiting' },
    'progress of the same file in another download is not this one')
})

test('a finished file is done and a requested one of a failed download is failed with its reason', () => {
  assert.deepEqual(fileDownloadState(series('ready', { pendingRequest: undefined }), 'e1', idle), { kind: 'done' })
  assert.deepEqual(fileDownloadState(series('error'), 'e1', idle), { kind: 'done' }, 'a failure elsewhere leaves a landed file playable')
  assert.deepEqual(fileDownloadState(series('error', { reason: 'storage_full' }), 'e2', idle), { kind: 'failed', reason: 'storage_full' })
  assert.deepEqual(fileDownloadState(series('error'), 'e3', live({ 'show-store:e3': { phase: 'transferring', percent: 70 } })), { kind: 'failed' })
  assert.deepEqual(fileDownloadState(series('error'), 'e4', idle), { kind: 'none' })
})

test('a file without a download or without a local copy is none', () => {
  assert.deepEqual(fileDownloadState(undefined, 'e1', idle), { kind: 'none' })
  const unfinished = series('ready', { pendingRequest: undefined, files: [{ mediaFileId: 'e1', localPath: '', sizeBytes: 0, container: 'mp4' }] })
  assert.deepEqual(fileDownloadState(unfinished, 'e1', idle), { kind: 'none' })
})

test('the transfer of a download counts its landed files and the transferring share of the rest', () => {
  const item = series('downloading', {
    pendingRequest: { mediaId: 'show', mediaType: 'tv_series', title: 'Show', files: [{ mediaFileId: 'e1' }, { mediaFileId: 'e2' }, { mediaFileId: 'e3' }, { mediaFileId: 'e4' }] },
  })
  assert.deepEqual(itemTransfer(item, idle), { done: 1, total: 4, percent: 25, phase: null })
  const preparing = live({ 'show-store:e2': { phase: 'preparing', percent: 90 } })
  assert.deepEqual(itemTransfer(item, preparing), { done: 1, total: 4, percent: 25, phase: 'preparing' }, 'the render progress of the server adds nothing')
  const both = live({ 'show-store:e2': { phase: 'preparing', percent: 90 }, 'show-store:e3': { phase: 'transferring', percent: 50 } })
  assert.deepEqual(itemTransfer(item, both), { done: 1, total: 4, percent: 37, phase: 'transferring' })
  assert.deepEqual(itemTransfer(series('error', { pendingRequest: item.pendingRequest }), both), { done: 1, total: 4, percent: 25, phase: null },
    'stale live progress of a failed download counts for nothing')
  assert.deepEqual(itemTransfer(series('ready', { pendingRequest: undefined }), both), { done: 0, total: 0, percent: 0, phase: null })
  assert.deepEqual(itemTransfer(undefined, both), { done: 0, total: 0, percent: 0, phase: null })
})

type Reading = [DownloadedItem, LiveProgress]

function readTwice<T>(open: (item: () => DownloadedItem, live: LiveProgress) => () => T, first: Reading, second: Reading): [T, T] {
  let current = first
  const read = open(() => current[0], (storageId, mediaFileId) => current[1](storageId, mediaFileId))
  const before = read()
  current = second
  return [before, read()]
}

function queue(...ids: string[]): Partial<DownloadedItem> {
  return { pendingRequest: { mediaId: 'show', mediaType: 'tv_series', title: 'Show', files: ids.map((mediaFileId) => ({ mediaFileId })) } }
}

function landed(...ids: string[]): Partial<DownloadedItem> {
  return { files: ids.map((mediaFileId) => ({ mediaFileId, localPath: `matinee/media/show-store-${mediaFileId}.mp4`, sizeBytes: 10, container: 'mp4' })) }
}

const transferring = (percent: number): FileProgress => ({ phase: 'transferring', percent })

test('a row keeps its state object until its own kind, percent or reason changes', () => {
  const e2 = (item: () => DownloadedItem, progress: LiveProgress) => fileStateReader(item, 'e2', progress)
  const [before, after] = readTwice(e2,
    [series('downloading'), live({ 'show-store:e2': transferring(10) })],
    [series('downloading'), live({ 'show-store:e2': transferring(10), 'show-store:e3': transferring(50) })])
  assert.equal(after, before, 'a sibling in flight and a fresh catalog copy leave the row alone')
  const changes: [string, Reading, Reading][] = [
    ['kind', [series('downloading'), live({ 'show-store:e2': { phase: 'preparing', percent: 10 } })], [series('downloading'), live({ 'show-store:e2': transferring(10) })]],
    ['percent', [series('downloading'), live({ 'show-store:e2': transferring(10) })], [series('downloading'), live({ 'show-store:e2': transferring(11) })]],
    ['reason', [series('queued'), idle], [series('queued', { reason: 'metered' }), idle]],
  ]
  for (const [field, first, second] of changes) {
    const [old, next] = readTwice(e2, first, second)
    assert.notEqual(next, old, `a change of ${field} renders the row again`)
  }
})

test('a download keeps its transfer object until done, total, percent or phase changes', () => {
  const three = queue('e1', 'e2', 'e3')
  const [before, after] = readTwice(transferReader,
    [series('downloading', three), live({ 'show-store:e2': transferring(50) })],
    [series('downloading', three), live({ 'show-store:e2': transferring(50), 'other-store:e3': transferring(80) })])
  assert.equal(after, before, 'progress of another download and a fresh catalog copy leave the row alone')
  const changes: [string, Reading, Reading][] = [
    ['done', [series('downloading', three), live({ 'show-store:e2': transferring(100), 'show-store:e3': transferring(50) })],
      [series('downloading', { ...three, ...landed('e1', 'e2') }), live({ 'show-store:e2': transferring(100), 'show-store:e3': transferring(50) })]],
    ['total', [series('downloading', queue('e1', 'e2')), live({ 'show-store:e2': transferring(100) })],
      [series('downloading', three), live({ 'show-store:e2': transferring(100), 'show-store:e3': transferring(100) })]],
    ['percent', [series('downloading', three), live({ 'show-store:e2': transferring(100), 'show-store:e3': transferring(50) })],
      [series('downloading', three), live({ 'show-store:e2': transferring(100), 'show-store:e3': transferring(60) })]],
    ['phase', [series('downloading', queue('e1', 'e2')), live({ 'show-store:e2': { phase: 'preparing', percent: 0 } })],
      [series('downloading', queue('e1', 'e2')), live({ 'show-store:e2': transferring(0) })]],
  ]
  for (const [field, first, second] of changes) {
    const [old, next] = readTwice(transferReader, first, second)
    assert.notEqual(next, old, `a change of ${field} renders the row again`)
  }
})

test('live progress notifies at most once per 300 ms and only when the whole percent or the phase changes', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  let calls = 0
  const stop = subscribeFileProgress(() => calls++)
  try {
    setFileProgress('s', 'f', { phase: 'preparing', percent: 0 })
    assert.equal(calls, 1, 'the first change goes out at once')
    const first = getFileProgress('s', 'f')
    setFileProgress('s', 'f', { phase: 'preparing', percent: 0.8 })
    assert.equal(getFileProgress('s', 'f'), first, 'a fraction of a percent keeps the entry')
    setFileProgress('s', 'f', { phase: 'preparing', percent: 12.6 })
    setFileProgress('s', 'f', { phase: 'transferring', percent: 3 })
    assert.equal(calls, 1, 'changes inside the window wait for it to end')
    mock.timers.tick(299)
    assert.equal(calls, 1)
    mock.timers.tick(1)
    assert.equal(calls, 2, 'and leave as one notification')
    assert.deepEqual(getFileProgress('s', 'f'), { phase: 'transferring', percent: 3 })
    mock.timers.tick(1000)
    setFileProgress('s', 'f', { phase: 'transferring', percent: 3.9 })
    mock.timers.tick(1000)
    assert.equal(calls, 2, 'the same whole percent in the same phase notifies nobody')
    setFileProgress('s', 'f', { phase: 'transferring', percent: 250 })
    assert.equal(calls, 3)
    assert.deepEqual(getFileProgress('s', 'f'), { phase: 'transferring', percent: 100 })
  } finally {
    stop()
    clearItemProgress('s')
    mock.timers.reset()
  }
})

test('clearing the files of one download leaves the files of another', () => {
  setFileProgress('show-store', 'e2', { phase: 'transferring', percent: 10 })
  setFileProgress('show-store', 'e3', { phase: 'preparing', percent: 20 })
  setFileProgress('show-store-2', 'e2', { phase: 'transferring', percent: 30 })
  clearFileProgress('show-store', 'e3')
  assert.equal(getFileProgress('show-store', 'e3'), undefined)
  clearItemProgress('show-store')
  assert.equal(getFileProgress('show-store', 'e2'), undefined)
  assert.deepEqual(getFileProgress('show-store-2', 'e2'), { phase: 'transferring', percent: 30 }, 'a storage id that merely starts the same is another download')
  clearItemProgress('show-store-2')
})
