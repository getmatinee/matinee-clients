// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Downloads follow a replaced file only where a single newcomer can be meant, since a wrong match plays another episode

import assert from 'node:assert/strict'
import test from 'node:test'
import { replacedFiles } from './replacedFiles.ts'
import type { DownloadRequestFile, DownloadedFile, DownloadedItem } from './types.ts'

const copy = (mediaFileId: string, extra: Partial<DownloadedFile> = {}): DownloadedFile =>
  ({ mediaFileId, localPath: `matinee/media/${mediaFileId}.mp4`, sizeBytes: 1, container: 'mp4', ...extra })
const item = (mediaType: string, files: DownloadedFile[], extra: Partial<DownloadedItem> = {}): DownloadedItem =>
  ({ owner: 'home', storageId: 's', mediaId: 'm', mediaType, title: 'Title', files, artwork: {}, status: 'ready', progress: 100, ...extra })
const waiting = (...files: DownloadRequestFile[]) => ({ pendingRequest: { mediaId: 'm', mediaType: 'x', title: 'Title', files } })
const episode = (season: number, number: number, id: string | null, extra = {}) => ({ season, episode_number: number, media_file_id: id, ...extra })
const series = (...rows: ReturnType<typeof episode>[]) => ({
  seasons: [...new Set(rows.map((row) => row.season))].map((season) => ({ season_number: season, episodes: rows.filter((row) => row.season === season) })),
})
const slot = (seasonNumber: number, episodeNumber: number) => ({ seasonNumber, episodeNumber })

test('an episode is followed by season and episode', () => {
  const show = item('tv_series', [copy('old', slot(2, 2)), copy('kept', slot(2, 3))])
  assert.deepEqual(replacedFiles(show, series(episode(1, 2, 'other'), episode(2, 2, 'new'), episode(2, 3, 'kept'), episode(2, 4, 'next'))), { old: 'new' })
  assert.deepEqual(replacedFiles(show, series(episode(1, 2, 'other'), episode(2, 2, null), episode(2, 3, 'kept'))), {}, 'an episode without a file has no successor')
  assert.deepEqual(replacedFiles(show, series(episode(2, 2, 'new', { missing_since: '2026-12-01' }), episode(2, 3, 'kept'))), {}, 'nor has one whose new file is missing')
})

test('a file the server still lists stays, even while it misses it', () => {
  const show = item('tv_series', [copy('a', slot(1, 1))])
  assert.deepEqual(replacedFiles(show, series(episode(1, 1, 'a', { missing_since: '2026-12-01' }), episode(1, 1, 'b'))), {})
  const film = item('movie', [copy('part-1')])
  assert.deepEqual(replacedFiles(film, { files: [{ id: 'part-1', missing_since: '2026-12-01' }, { id: 'part-2' }] }), {})
})

test('two files that could follow one another are left alone', () => {
  const split = item('tv_series', [copy('first', slot(1, 1)), copy('second', slot(1, 1))])
  assert.deepEqual(replacedFiles(split, series(episode(1, 1, 'new'))), {})
  const merged = item('tv_series', [copy('first', slot(1, 1)), copy('second', slot(1, 2))])
  assert.deepEqual(replacedFiles(merged, series(episode(1, 1, 'both'), episode(1, 2, 'both'))), {})
  assert.deepEqual(replacedFiles(item('tv_series', [copy('old', slot(1, 1))]), series(episode(1, 1, 'x'), episode(1, 1, 'y'))), {})
})

test('a file the device already holds is nobody\'s successor', () => {
  const show = item('tv_series', [copy('old', slot(1, 1)), copy('new', slot(1, 1))])
  assert.deepEqual(replacedFiles(show, series(episode(1, 1, 'new'))), {})
  const asked = item('tv_series', [copy('old', slot(1, 1))], waiting({ mediaFileId: 'new', ...slot(1, 1) }))
  assert.deepEqual(replacedFiles(asked, series(episode(1, 1, 'new'))), {})
})

test('a file still to be fetched is followed too', () => {
  const show = item('tv_series', [], { status: 'error', ...waiting({ mediaFileId: 'old', ...slot(1, 1) }) })
  assert.deepEqual(replacedFiles(show, series(episode(1, 1, 'new'))), { old: 'new' })
})

test('a track is followed by disc and track, with the disc the stored page knows', () => {
  const listed = { files: [{ id: 'new', disc_number: 2, track_number: 1 }, { id: 'one', disc_number: 1, track_number: 1 }, { id: 'three', track_number: 3 }] }
  const files = [copy('old', { trackNumber: 1 })]
  assert.deepEqual(replacedFiles(item('music', files), listed), {}, 'without a disc both first tracks fit')
  assert.deepEqual(replacedFiles(item('music', files, { detail: { files: [{ id: 'old', disc_number: 2, track_number: 1 }] } }), listed), { old: 'new' })
  assert.deepEqual(replacedFiles(item('music', files, { detail: { files: [{ id: 'old', track_number: 1 }] } }), listed), { old: 'one' }, 'an untagged disc is the first')
  assert.deepEqual(replacedFiles(item('music', [copy('old', { trackNumber: 3 })]), listed), { old: 'three' })
  assert.deepEqual(replacedFiles(item('audiobook', [copy('old'), copy('three')]), { files: [{ id: 'new' }, { id: 'three' }] }), {}, 'chapters without a number tell nothing')
})

test('a book of one file needs no number', () => {
  const book = item('audiobook', [copy('old')])
  assert.deepEqual(replacedFiles(book, { files: [{ id: 'new' }] }), { old: 'new' })
  assert.deepEqual(replacedFiles(book, { files: [{ id: 'new' }, { id: 'other' }] }), {})
})

test('a film is followed only when one file went and one came', () => {
  assert.deepEqual(replacedFiles(item('movie', [copy('old')]), { files: [{ id: 'new' }] }), { old: 'new' })
  assert.deepEqual(replacedFiles(item('movie', [copy('part-1'), copy('part-2')]), { files: [{ id: 'part-1' }, { id: 'new-2' }] }), { 'part-2': 'new-2' })
  assert.deepEqual(replacedFiles(item('movie', [copy('part-1'), copy('part-2')]), { files: [{ id: 'new-1' }, { id: 'new-2' }] }), {})
  assert.deepEqual(replacedFiles(item('documentary', [copy('old')]), { files: [{ id: 'hd' }, { id: 'uhd' }] }), {})
  assert.deepEqual(replacedFiles(item('movie', [copy('part-1'), copy('part-2')]), { files: [{ id: 'whole' }] }), {})
})

test('playlists and unreadable answers change nothing', () => {
  assert.deepEqual(replacedFiles(item('playlist', [copy('old')]), { files: [{ id: 'new' }] }), {})
  for (const detail of [undefined, null, {}, { files: null, seasons: null }]) {
    assert.deepEqual(replacedFiles(item('movie', [copy('old')]), detail), {})
    assert.deepEqual(replacedFiles(item('tv_series', [copy('old', slot(1, 1))]), detail), {})
  }
})
