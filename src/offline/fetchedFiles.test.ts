// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for which files a download fetches

import assert from 'node:assert/strict'
import test from 'node:test'
import { filesToFetch, linkedCopies } from './fetchedFiles.ts'
import type { DownloadedFile } from './types.ts'

const file = (mediaFileId: string, extra: Partial<DownloadedFile> = {}): DownloadedFile => ({
  mediaFileId,
  localPath: `matinee/${mediaFileId}.flac`,
  sizeBytes: 1,
  container: 'flac',
  ...extra,
})

const holding = (mediaId: string, files: DownloadedFile[]) => ({ mediaId, files })

test('a download fetches only the files its own download does not list yet', () => {
  const request = { mediaId: 'favorites', mediaType: 'playlist', files: [{ mediaFileId: 'a' }, { mediaFileId: 'b' }, { mediaFileId: 'c' }] }
  assert.deepEqual(filesToFetch(request, []), ['a', 'b', 'c'])
  assert.deepEqual(filesToFetch(request, [holding('favorites', [file('b')])]), ['a', 'c'])
  assert.deepEqual(filesToFetch(request, [holding('favorites', [file('c', { localPath: '' })])]), ['a', 'b'], 'a listed file still transferring is not fetched twice')
})

test('a playlist links a track another download holds in the same quality instead of fetching it', () => {
  const request = {
    mediaId: 'favorites',
    mediaType: 'playlist',
    audioKbps: 320,
    files: [{ mediaFileId: 'album' }, { mediaFileId: 'other-quality' }, { mediaFileId: 'not-landed' }, { mediaFileId: 'new' }, { mediaFileId: 'own', audioKbps: 128 }],
  }
  const downloads = [
    holding('album-1', [file('album', { audioKbps: 320 }), file('other-quality', { audioKbps: 128 })]),
    holding('album-2', [file('not-landed', { localPath: '', audioKbps: 320 })]),
    holding('album-3', [file('own', { audioKbps: 128 })]),
  ]
  assert.deepEqual(filesToFetch(request, downloads), ['other-quality', 'not-landed', 'new'])
  assert.deepEqual(filesToFetch({ ...request, mediaType: 'music' }, downloads), ['album', 'other-quality', 'not-landed', 'new', 'own'], 'only a playlist links')
  assert.deepEqual(linkedCopies(request, request.files, downloads).map(({ file, copy }) => [file.mediaFileId, copy.localPath]), [
    ['album', 'matinee/album.flac'],
    ['own', 'matinee/own.flac'],
  ])
})

test('a playlist never links a track from its own download', () => {
  const request = { mediaId: 'mix', mediaType: 'playlist', files: [{ mediaFileId: 'a' }] }
  assert.deepEqual(linkedCopies(request, request.files, [holding('mix', [file('a')])]), [])
})
