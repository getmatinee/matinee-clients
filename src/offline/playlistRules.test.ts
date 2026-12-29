// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks what a downloaded playlist fetches, drops and reorders to follow the server, and when the sync leaves it alone

import assert from 'node:assert/strict'
import test from 'node:test'
import { apiResponseError } from '../apiError.ts'
import type { RawTrack } from '../phone/api/collections.ts'
import {
  followRequest,
  kidsHoldsPlaylists,
  playlistAudioKbps,
  playlistChanged,
  playlistDiff,
  playlistGone,
  playlistMoved,
} from './playlistRules.ts'
import type { DownloadedFile, DownloadedItem, DownloadRequest } from './types.ts'

const track = (id: string, extra: Partial<RawTrack> = {}): RawTrack => ({ media_file_id: id, track_title: id, album_id: 'alb', album_title: 'Album', ...extra })

const file = (id: string, position?: number, extra: Partial<DownloadedFile> = {}): DownloadedFile =>
  ({ mediaFileId: id, localPath: `matinee/media/${id}.m4a`, sizeBytes: 10, container: 'm4a', position, ...extra })

function playlist(files: DownloadedFile[], extra: Partial<DownloadedItem> = {}): DownloadedItem {
  return { owner: 'o', storageId: 'pl-store', mediaId: 'pl', mediaType: 'playlist', title: 'Mix', status: 'ready', progress: 100, artwork: {}, files, ...extra }
}

const applied = (tracks: RawTrack[]) => ({ detail: { playlist: { id: 'pl', name: 'Mix' }, tracks } })

const kidsOff = { profileEnabled: true, active: false, maxAge: 12, libraryIds: ['kids'] }

test('a track added on the server is downloaded', () => {
  const item = playlist([file('a', 0)], {
    status: 'downloading',
    pendingRequest: { mediaId: 'pl', mediaType: 'playlist', title: 'Mix', files: [{ mediaFileId: 'a', position: 0 }, { mediaFileId: 'b', position: 1 }] },
  })
  const { add, remove } = playlistDiff(item, [track('a'), track('b'), track('c')])
  assert.deepEqual(add.map((entry) => entry.media_file_id), ['c'], 'a track already on its way is not asked for again')
  assert.deepEqual(remove, [])
  const synced = playlist([file('a', 0), file('b', 1)], applied([track('a'), track('b')]))
  assert.deepEqual(playlistDiff(synced, [track('a'), track('c'), track('b')]).add.map((entry) => entry.media_file_id), ['c'],
    'a track the applied list lacks is fetched')
})

test('a track removed on the server is removed from the device', () => {
  const item = playlist([file('a', 0), file('b', 1)], {
    status: 'queued',
    pendingRequest: { mediaId: 'pl', mediaType: 'playlist', title: 'Mix', files: [{ mediaFileId: 'a' }, { mediaFileId: 'b' }, { mediaFileId: 'c' }] },
  })
  assert.deepEqual(playlistDiff(item, [track('a')]), { add: [], remove: ['b', 'c'] }, 'a pending track leaves with the landed ones')
})

test('an unavailable track keeps its copy and is not fetched', () => {
  const item = playlist([file('a', 0), file('gone', 1)])
  const { add, remove } = playlistDiff(item, [track('a'), track('gone', { unavailable: true }), track('lost', { unavailable: true })])
  assert.deepEqual(add, [], 'a track the server cannot play is never fetched')
  assert.deepEqual(remove, [], 'and the copy of one already on the device stays')
})

test('a repeated track counts once', () => {
  const { add, remove } = playlistDiff(playlist([file('a', 0)]), [track('b'), track('a'), track('b'), track('a')])
  assert.deepEqual(add.map((entry) => entry.media_file_id), ['b'])
  assert.deepEqual(remove, [])
})

test('the server order becomes the position', () => {
  const { add } = playlistDiff(playlist([file('a', 0)]), [track('n2'), track('a'), track('n1')])
  assert.deepEqual(add.map((entry) => entry.media_file_id), ['n2', 'n1'], 'additions come in the order of the server list')

  const held = playlist([file('a', 0), file('b', 1), file('c', 2)])
  const order = (...ids: string[]) => ids.map((mediaFileId, position) => ({ mediaFileId, position }))
  assert.equal(playlistMoved(held, order('b', 'a', 'c')), true, 'two tracks swapped on the server move on the device')
  assert.equal(playlistMoved(held, order('a', 'new', 'b', 'c')), false, 'a track added in between keeps the others in their order')
  assert.equal(playlistMoved(held, order('a', 'c')), false, 'the gap a removed track leaves is no move')
  assert.equal(playlistMoved(playlist([file('a', 0), file('b')]), order('a', 'b')), true, 'a held track without a place gets one')
  assert.equal(playlistMoved(playlist([file('a', 0), file('kept', 1), file('b', 2)]), order('a', 'b')), false,
    'an unavailable track the request leaves out does not count')
  const queued = playlist([file('a', 0)], {
    status: 'downloading',
    pendingRequest: { mediaId: 'pl', mediaType: 'playlist', title: 'Mix', files: [{ mediaFileId: 'a', position: 0 }, { mediaFileId: 'b', position: 1 }] },
  })
  assert.equal(playlistMoved(queued, order('b', 'a')), true, 'pending tracks follow the server order too')
})

test('an unchanged list changes nothing', () => {
  const item = playlist([file('a', 0), file('gone', 1), file('b', 2)])
  const tracks = [track('a'), track('gone', { unavailable: true }), track('b'), track('a')]
  assert.deepEqual(playlistDiff(item, tracks), { add: [], remove: [] })
  assert.equal(playlistMoved(item, [{ mediaFileId: 'a', position: 0 }, { mediaFileId: 'b', position: 1 }]), false)
  assert.equal(playlistChanged({ ...item, ...applied(tracks) }, 'Mix', tracks), false)
})

test('additions come in the bitrate the playlist was downloaded in', () => {
  assert.equal(playlistAudioKbps(playlist([file('a', 0, { audioKbps: 128 })])), 128)
  const running = playlist([], { status: 'queued', pendingRequest: { mediaId: 'pl', mediaType: 'playlist', title: 'Mix', audioKbps: 256, files: [{ mediaFileId: 'a' }] } })
  assert.equal(playlistAudioKbps(running), 256, 'a running download names its bitrate in the request')
  assert.equal(playlistAudioKbps(playlist([file('a', 0, { audioKbps: 0 })])), 0, 'an original-quality download stays original')
})

test('a track whose download was cancelled is not fetched again', () => {
  const cancelled = playlist([file('a', 0)], applied([track('a'), track('b'), track('back', { unavailable: true })]))
  const { add, remove } = playlistDiff(cancelled, [track('a'), track('b'), track('back'), track('new')])
  assert.deepEqual(add.map((entry) => entry.media_file_id), ['back', 'new'], 'only a track the applied list lacked or could not play is fetched')
  assert.deepEqual(remove, [])
  const request: DownloadRequest = {
    mediaId: 'pl', mediaType: 'playlist', title: 'Mix',
    files: ['a', 'b', 'back', 'new'].map((mediaFileId, position) => ({ mediaFileId, position })),
  }
  assert.deepEqual(followRequest(cancelled, request, add).files,
    [{ mediaFileId: 'a', position: 0 }, { mediaFileId: 'back', position: 2 }, { mediaFileId: 'new', position: 3 }],
    'the request leaves the cancelled track out and the others keep their server place')
})

test('only a name or track list other than the applied one is stored again', () => {
  const list = [track('a'), track('b'), track('gone', { unavailable: true })]
  const item = playlist([file('a', 0)], applied(list))
  assert.equal(playlistChanged(item, 'Mix', [track('a'), track('b'), track('gone', { unavailable: true })]), false, 'an unchanged answer stores nothing')
  assert.equal(playlistChanged(item, 'Mix', [track('b'), track('a'), track('gone', { unavailable: true })]), true, 'a new order')
  assert.equal(playlistChanged(item, 'Mix', [track('a'), track('b'), track('gone')]), true, 'a track the server can play again')
  assert.equal(playlistChanged(item, 'Renamed', list), true, 'a new name')
  assert.equal(playlistChanged(playlist([file('a', 0)]), 'Mix', [track('a')]), true, 'a download that kept no list')

  const shorter = [track('a'), track('gone', { unavailable: true })]
  assert.equal(playlistChanged(item, 'Mix', shorter), true, 'a track the device never held leaving the list is stored')
  const returned = playlistDiff(playlist([file('a', 0)], applied(shorter)), list)
  assert.deepEqual(returned.add.map((entry) => entry.media_file_id), ['b'], 'so the same track added again later is fetched')
})

test('only a Matinee 404 for a playlist the list lacks removes its download', () => {
  const t = (key: string) => key
  const notFound = apiResponseError(404, { error: 'Playlist not found' }, t)
  assert.equal(playlistGone(notFound, false), true, 'a deleted or unshared playlist goes')
  assert.equal(playlistGone(apiResponseError(404, '404 page not found', t), false), false, 'a proxy page while the server restarts keeps it')
  assert.equal(playlistGone(notFound, true), false, 'a playlist the list still shows keeps it')
  assert.equal(playlistGone(apiResponseError(500, { error: 'Could not load tracks' }, t), false), false)
  assert.equal(playlistGone(apiResponseError(403, { error: 'kids_mode_active' }, t), false), false)
  assert.equal(playlistGone(new Error('Network request failed'), false), false, 'a server out of reach says nothing about the playlist')
})

test('kids mode or a policy still pending holds every playlist download as it is', () => {
  assert.equal(kidsHoldsPlaylists({ ...kidsOff, active: true }), true)
  assert.equal(kidsHoldsPlaylists({ ...kidsOff, pending: true }), true)
  assert.equal(kidsHoldsPlaylists(kidsOff), false)
  assert.equal(kidsHoldsPlaylists(null), false, 'an account this device knows nothing of yet is synced')
})
