// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for playlists and watchlists offline

import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import type { DownloadedFile, DownloadedItem } from '../offline/types.ts'

mock.module('../api.ts', { exports: { request: async () => ({}), FAVORITES_ID: 'favorites' } })

const {
  asksBeforeStart,
  loadRemembered,
  offlinePlaylistRows,
  offlinePlaylists,
  offlineWatchlistTitles,
  tracksConfirmText,
  watchlistIndex,
  withWatchlistItems,
} = await import('./components/collections/collectionRules.ts')

const file = (mediaFileId: string, extra: Partial<DownloadedFile> = {}): DownloadedFile => ({
  mediaFileId,
  localPath: `matinee/${mediaFileId}.flac`,
  sizeBytes: 1,
  container: 'flac',
  ...extra,
})

const track = (id: string, extra: Record<string, unknown> = {}) => ({ media_file_id: id, track_title: `Title ${id}`, album_id: `album-${id}`, album_title: 'Album', ...extra })

const download = (mediaId: string, extra: Partial<DownloadedItem> = {}): DownloadedItem => ({
  owner: 'owner',
  storageId: `storage-${mediaId}`,
  mediaId,
  mediaType: 'playlist',
  title: mediaId,
  files: [],
  artwork: {},
  status: 'ready',
  progress: 100,
  ...extra,
})

const ids = (rows: Array<{ track: { media_file_id: string } }>) => rows.map((row) => row.track.media_file_id)

test('the offline playlist list shows only playlist downloads with a file on the device, favorites first', () => {
  const items = [
    download('b', { title: 'Bravo', files: [file('t1')] }),
    download('waiting', { title: 'Alpha', status: 'queued', files: [] }),
    download('album', { mediaType: 'music', title: 'Album', files: [file('t2')] }),
    download('favorites', { title: 'Favorites', files: [file('t3')] }),
    download('a', { title: 'Charlie', files: [file('t4')] }),
  ]
  assert.deepEqual(offlinePlaylists(items, 'title_asc').map((item) => item.mediaId), ['favorites', 'b', 'a'])
  assert.deepEqual(offlinePlaylists(items, 'title_desc').map((item) => item.mediaId), ['favorites', 'a', 'b'])
})

test('a playlist download that is still running or failed is listed offline once a track landed', () => {
  const items = [
    download('running', { title: 'Alpha', status: 'queued', files: [file('t1')] }),
    download('failed', { title: 'Bravo', status: 'error', files: [file('t2')] }),
    download('half', { title: 'Charlie', status: 'downloading', files: [file('t3', { localPath: '' })] }),
  ]
  assert.deepEqual(offlinePlaylists(items, 'title_asc').map((item) => item.mediaId), ['running', 'failed'])
})

test('the newest first sort offline reads the creation time the download kept of the playlist', () => {
  const items = [
    download('old', { title: 'A', files: [file('t1')], detail: { playlist: { id: 'old', created_at: '2024-01-01' }, tracks: [] } }),
    download('new', { title: 'B', files: [file('t2')], detail: { playlist: { id: 'new', created_at: '2025-01-01' }, tracks: [] } }),
  ]
  assert.deepEqual(offlinePlaylists(items, 'created_at_desc').map((item) => item.mediaId), ['new', 'old'])
})

test('an offline playlist follows the file positions and only queues the tracks on the device', () => {
  const item = download('p', {
    detail: { playlist: { id: 'p', name: 'P' }, tracks: [track('a'), track('b'), track('c')] },
    files: [file('c', { position: 0 }), file('a', { position: 2 })],
    pendingRequest: { files: [{ mediaFileId: 'b', position: 1 }] },
  })
  const rows = offlinePlaylistRows(item)
  assert.deepEqual(ids(rows), ['c', 'b', 'a'])
  assert.deepEqual(rows.map((row) => row.queueIndex), [0, null, 1])
  assert.equal(rows[0].track.track_title, 'Title c')
})

test('an offline playlist leaves out listed tracks the download neither holds nor waits for', () => {
  const item = download('p', {
    detail: { tracks: [track('a'), track('gone', { unavailable: true }), track('b')] },
    files: [file('a', { position: 0 }), file('b', { position: 1 }), file('half', { localPath: '', position: 2 })],
  })
  assert.deepEqual(ids(offlinePlaylistRows(item)), ['a', 'b'])
})

test('an offline playlist names a track the stored list lacks from its file', () => {
  const item = download('p', {
    detail: { tracks: [track('a')] },
    files: [file('a', { position: 1 }), file('new', { position: 0, title: 'New song', artist: 'Band', albumId: 'x', albumTitle: 'X', durationSeconds: 90 })],
  })
  const rows = offlinePlaylistRows(item)
  assert.deepEqual(ids(rows), ['new', 'a'])
  assert.equal(rows[0].track.track_title, 'New song')
  assert.equal(rows[0].track.album_id, 'x')
  assert.equal(rows[0].track.duration_seconds, 90)
  assert.equal(rows[0].queueIndex, 0)
})

test('an offline playlist without a stored list still plays its files in position order', () => {
  const rows = offlinePlaylistRows(download('p', { files: [file('b', { position: 1 }), file('a', { position: 0 })] }))
  assert.deepEqual(ids(rows), ['a', 'b'])
  assert.deepEqual(rows.map((row) => row.queueIndex), [0, 1])
})

test('files without a position keep the stored list order after the placed ones', () => {
  const item = download('p', {
    detail: { tracks: [track('x'), track('y'), track('z')] },
    files: [file('z'), file('y', { position: 0 }), file('x')],
  })
  assert.deepEqual(ids(offlinePlaylistRows(item)), ['y', 'x', 'z'])
})

test('a stored watchlist offline shows only titles with a file on the device, in the list order', () => {
  const items = [
    { media_id: 'm1', title: 'One', media_type: 'movie' },
    { media_id: 'm2', title: 'Two', media_type: 'movie' },
    { media_id: 's1', title: 'Series', media_type: 'tv_series' },
    { media_id: 'm3', title: 'Three', media_type: 'movie' },
  ]
  const downloads = [
    download('m3', { mediaType: 'movie', files: [file('f3')] }),
    download('s1', { mediaType: 'tv_series', status: 'queued', files: [file('e1')] }),
    download('m2', { mediaType: 'movie', status: 'downloading', files: [] }),
    download('m1', { mediaType: 'playlist', files: [file('f1')] }),
  ]
  const shown = offlineWatchlistTitles(items, downloads)
  assert.deepEqual(shown.map((title) => title.entry.media_id), ['s1', 'm3'])
  assert.equal(shown[1].download.mediaType, 'movie')
})

test('the stored watchlists hold the items of every listed list, including one never opened on the device', () => {
  const stored = [
    { id: 'l1', name: 'Old name', items: [{ media_id: 'm1', title: 'One', media_type: 'movie', poster_url: null }] },
    { id: 'gone', name: 'Gone', items: [] },
  ]
  const next = watchlistIndex(stored, [
    { id: 'l2', name: 'New', items: [{ id: 'm2', title: 'Two', media_type: 'movie' }] },
    { id: 'l1', name: 'Renamed', items: [] },
  ])
  assert.deepEqual(next, [
    { id: 'l2', name: 'New', items: [{ media_id: 'm2', title: 'Two', media_type: 'movie', poster_url: null }] },
    { id: 'l1', name: 'Renamed', items: [] },
  ])
})

test('a watchlist whose items could not be loaded keeps its stored items, and one never stored is left out', () => {
  const stored = [{ id: 'l1', name: 'One', items: [{ media_id: 'm1', title: 'One', media_type: 'movie', poster_url: null }] }]
  const next = watchlistIndex(stored, [{ id: 'l1', name: 'Renamed', items: null }, { id: 'l2', name: 'Two', items: null }])
  assert.deepEqual(next, [{ id: 'l1', name: 'Renamed', items: stored[0].items }])
  assert.deepEqual(watchlistIndex(undefined, [{ id: 'l1', name: 'A', items: null }]), [])
})

test('an opened watchlist replaces its stored items and keeps the other lists', () => {
  const stored = [
    { id: 'l1', name: 'One', items: [] },
    { id: 'l2', name: 'Two', items: [{ media_id: 'old', title: 'Old', media_type: 'movie', poster_url: null }] },
  ]
  const next = withWatchlistItems(stored, { id: 'l2', name: 'Two' }, [{ id: 'm1', title: 'Film', media_type: 'movie', poster_url: '/p/1' }])
  assert.deepEqual(next, [stored[0], { id: 'l2', name: 'Two', items: [{ media_id: 'm1', title: 'Film', media_type: 'movie', poster_url: '/p/1' }] }])
  assert.deepEqual(withWatchlistItems(stored, { id: 'l3', name: 'Three' }, []).map((list) => list.id), ['l1', 'l2', 'l3'])
})

test('a failed load never replaces the stored list', async () => {
  const remembered: unknown[] = []
  const remember = async (value: unknown) => {
    remembered.push(value)
  }
  await assert.rejects(loadRemembered(() => Promise.reject(new Error('offline')), remember))
  assert.deepEqual(remembered, [])
  assert.deepEqual(await loadRemembered(async () => [], remember), [])
  assert.deepEqual(remembered, [[]])
})

test('a failing store does not fail the load', async () => {
  assert.deepEqual(await loadRemembered(async () => ['a'], () => Promise.reject(new Error('disk'))), ['a'])
})

test('the favorites confirm names the count and the size, and the count alone when the size is unknown', () => {
  assert.deepEqual(tracksConfirmText(12, '84.2 MB'), { key: 'offline.downloadTracksConfirm', vars: { count: 12, size: '84.2 MB' } })
  assert.deepEqual(tracksConfirmText(1, '7.0 MB'), { key: 'offline.downloadTracksConfirmOne', vars: { size: '7.0 MB' } })
  assert.deepEqual(tracksConfirmText(12, null), { key: 'playlists.trackCount', vars: { count: 12 } })
  assert.equal(tracksConfirmText(1, null), null)
  assert.equal(tracksConfirmText(0, '1 MB'), null)
})

test('only a tap that fetches tracks asks first', () => {
  assert.equal(asksBeforeStart(undefined, ['a']), true)
  assert.equal(asksBeforeStart({ status: 'ready' }, ['a']), true)
  assert.equal(asksBeforeStart({ status: 'ready' }, []), false)
  assert.equal(asksBeforeStart(undefined, []), false)
  assert.equal(asksBeforeStart({ status: 'downloading' }, ['a']), false)
  assert.equal(asksBeforeStart({ status: 'queued' }, ['a']), false)
  assert.equal(asksBeforeStart({ status: 'error' }, ['a']), false)
})
