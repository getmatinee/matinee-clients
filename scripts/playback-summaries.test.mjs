// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Watched and progress badges survive appended pages and lookups still on the way, and a new refresh key asks for every item again

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let requests = []
test.mock.module(new URL('../src/api.ts', import.meta.url).href, { exports: {
  getPlaybackSummary: (ids) => new Promise((resolve, reject) => requests.push({ ids, resolve, reject })),
} })
const { summaryIdsToAsk, usePlaybackSummaries } = await import('../src/hooks/usePlaybackSummaries.ts')

let latest
function Probe({ items, refreshKey }) {
  latest = usePlaybackSummaries(items, refreshKey)
  return null
}

const movie = (id) => ({ id, title: id, media_type: 'movie' })
const album = (id) => ({ id, title: id, media_type: 'music' })
const watched = (id) => ({ media_id: id, watched: true, in_progress: false, progress_percent: 100 })
const halfway = (id) => ({ media_id: id, watched: false, in_progress: true, progress_percent: 50 })

async function mount(t, items, refreshKey) {
  requests = []
  const root = createRoot()
  await act(async () => root.render(React.createElement(Probe, { items, refreshKey })))
  t.after(async () => { await act(async () => root.unmount()) })
  return root
}

const show = (root, items, refreshKey) => act(async () => root.render(React.createElement(Probe, { items, refreshKey })))

test('a changed key asks for every current id again', () => {
  assert.deepEqual(summaryIdsToAsk(new Set(['a', 'b']), [movie('a'), movie('b'), movie('c')], true), ['a', 'b', 'c'])
})

test('an unchanged key asks only for ids not asked yet', () => {
  assert.deepEqual(summaryIdsToAsk(new Set(['a', 'b']), [movie('a'), movie('b'), movie('c')], false), ['c'])
  assert.deepEqual(summaryIdsToAsk(new Set(['a']), [movie('a')], false), [])
})

test('music ids are never asked, not even under a new key', () => {
  assert.deepEqual(summaryIdsToAsk(new Set(), [album('x'), movie('a')], false), ['a'])
  assert.deepEqual(summaryIdsToAsk(new Set(['a']), [album('x'), movie('a')], true), ['a'])
})

test('an id listed twice is asked for once', () => {
  assert.deepEqual(summaryIdsToAsk(new Set(), [movie('a'), movie('a')], true), ['a'])
})

test('a rebuilt list without a refresh key asks for nothing it asked before', async (t) => {
  const root = await mount(t, [movie('a')])
  await act(async () => requests[0].resolve([watched('a')]))
  await show(root, [movie('a')])
  assert.deepEqual(requests.map((request) => request.ids), [['a']])
})

test('a new refresh key asks for every item of the list again', async (t) => {
  const root = await mount(t, [movie('a'), movie('b')], 1)
  await act(async () => requests[0].resolve([watched('a')]))
  await show(root, [movie('a'), movie('b')], 1)
  await show(root, [movie('a'), movie('b')], 2)
  assert.deepEqual(requests.map((request) => request.ids), [['a', 'b'], ['a', 'b']])
})

test('a list that grows under the same refresh key asks only for the new items', async (t) => {
  const root = await mount(t, [movie('a')], 1)
  await act(async () => requests[0].resolve([]))
  await show(root, [movie('a'), movie('b')], 1)
  assert.deepEqual(requests.map((request) => request.ids), [['a'], ['b']])
})

test('known marks stay shown while the refreshed answer is on its way and then follow it', async (t) => {
  const root = await mount(t, [movie('a')], 1)
  await act(async () => requests[0].resolve([watched('a')]))
  await show(root, [movie('a')], 2)
  assert.equal(latest.watchedFor(movie('a')), true)
  await act(async () => requests[1].resolve([halfway('a')]))
  assert.equal(latest.watchedFor(movie('a')), false)
  assert.equal(latest.progressFor(movie('a')), 50)
})

test('a failed refreshed lookup is asked again once the list changes', async (t) => {
  const root = await mount(t, [movie('a')], 1)
  await act(async () => requests[0].resolve([]))
  await show(root, [movie('a')], 2)
  await act(async () => requests[1].reject(new Error('offline')))
  await show(root, [movie('a'), movie('b')], 2)
  assert.deepEqual(requests.map((request) => request.ids), [['a'], ['a'], ['a', 'b']])
})

test('a lookup from before the refresh that fails later leaves the refreshed ids asked', async (t) => {
  const root = await mount(t, [movie('a')], 1)
  await show(root, [movie('a')], 2)
  await act(async () => requests[0].reject(new Error('offline')))
  await show(root, [movie('a'), movie('b')], 2)
  assert.deepEqual(requests.map((request) => request.ids), [['a'], ['a'], ['b']])
})

test('a page appended before the first lookup answers keeps the badges of the first page', async (t) => {
  const first = [movie('a')]
  const root = await mount(t, first)
  await act(async () => root.render(React.createElement(Probe, { items: [...first, movie('b')] })))
  assert.deepEqual(requests.map((request) => request.ids), [['a'], ['b']])
  await act(async () => requests[0].resolve([watched('a')]))
  await act(async () => requests[1].resolve([watched('b')]))
  assert.equal(latest.watchedFor(movie('a')), true)
  assert.equal(latest.watchedFor(movie('b')), true)
})

test('a failed lookup is asked again once the list changes', async (t) => {
  const root = await mount(t, [movie('a')])
  await act(async () => requests[0].reject(new Error('offline')))
  await act(async () => root.render(React.createElement(Probe, { items: [movie('a'), movie('b')] })))
  assert.deepEqual(requests.map((request) => request.ids), [['a'], ['a', 'b']])
})

test('music never asks for a summary', async (t) => {
  await mount(t, [{ id: 'album', title: 'Album', media_type: 'music' }])
  assert.equal(requests.length, 0)
})
