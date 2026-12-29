// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests the download requests and season rules of the phone movie and series pages

import assert from 'node:assert/strict'
import test from 'node:test'
import type { SeriesDetail, SeriesSeason, VideoDetail } from './api/video.ts'
import { selectedEpisodes } from './components/downloads/episodePicker.ts'
import {
  episodeDownloadRequest,
  findEpisode,
  movieDownloadRequest,
  seasonHeading,
  seasonWatched,
  seriesBaseRequest,
  seriesDownloadRequest,
} from './components/video/videoTitles.ts'

const movie: VideoDetail = {
  id: 'm1',
  title: 'Film',
  media_type: 'movie',
  library_id: 'lib',
  poster_url: '/p.jpg',
  certification_age: 12,
  files: [{ id: 'f1', duration_seconds: 3000 }, { id: 'f2', title: 'Part 2', duration_seconds: 2000 }],
}

test('a movie download carries every part in order with the age for the kids policy', () => {
  const request = movieDownloadRequest('m1', movie)!
  assert.equal(request.mediaType, 'movie')
  assert.equal(request.libraryId, 'lib')
  assert.equal(request.certificationAge, 12)
  assert.equal(request.backdropUrl, null)
  assert.deepEqual(request.files.map((file) => [file.mediaFileId, file.title, file.durationSeconds]), [['f1', 'Film', 3000], ['f2', 'Part 2', 2000]])
  assert.equal(movieDownloadRequest('m1', { ...movie, files: [] }), null)
  assert.equal(movieDownloadRequest('m1', { ...movie, certification_age: undefined })!.certificationAge, null)
})

function season(number: number, episodes: Array<[string, string | null]>): SeriesSeason {
  return {
    id: `s${number}`,
    season_number: number,
    episode_count: episodes.length,
    episodes: episodes.map(([id, file], index) => ({ id, season_id: `s${number}`, episode_number: index + 1, media_file_id: file, duration_minutes: 40 })),
  }
}

const seasons = [season(0, [['x1', 'xf1']]), season(1, [['e1', 'f1'], ['e2', null], ['e3', 'f3']]), season(2, [['e4', null]])]
const series: SeriesDetail = { id: 'tv', title: 'Show', media_type: '', seasons }

test('the picker request carries the ticked episodes in the listed order with the chosen quality and language', () => {
  const base = seriesBaseRequest('tv', series)
  assert.equal(base.mediaType, 'tv_series')
  const picked = selectedEpisodes(seasons, new Set(['f3', 'xf1', 'f1']))
  const request = seriesDownloadRequest(base, picked, { maxHeight: 720, audioLang: 'de' })!
  assert.deepEqual(request.files.map((file) => [file.mediaFileId, file.episodeId, file.seasonNumber, file.episodeNumber, file.durationSeconds]), [
    ['xf1', 'x1', 0, 1, 2400],
    ['f1', 'e1', 1, 1, 2400],
    ['f3', 'e3', 1, 3, 2400],
  ])
  assert.equal(request.maxHeight, 720)
  assert.equal(request.audioLang, 'de')
  assert.equal(request.mediaId, 'tv')
})

test('nothing ticked builds no request, and episodes without a file are never fetched', () => {
  const base = seriesBaseRequest('tv', series)
  assert.equal(seriesDownloadRequest(base, [], { maxHeight: 0 }), null)
  assert.equal(seriesDownloadRequest(base, [{ season: seasons[2], episode: seasons[2].episodes![0] }]), null)
  const request = seriesDownloadRequest(base, [{ season: seasons[1], episode: seasons[1].episodes![1] }, { season: seasons[1], episode: seasons[1].episodes![0] }])!
  assert.deepEqual(request.files.map((file) => file.mediaFileId), ['f1'])
  assert.equal('maxHeight' in request, false)
})

test('an episode download is one file and none without one', () => {
  const base = seriesBaseRequest('tv', series)
  assert.deepEqual(episodeDownloadRequest(base, seasons[1], seasons[1].episodes![2])!.files.map((file) => file.mediaFileId), ['f3'])
  assert.equal(episodeDownloadRequest(base, seasons[1], seasons[1].episodes![1]), null)
})

test('generic provider season titles are not repeated as a heading', () => {
  for (const title of ['Season 2', 'Staffel 3', 'saison', ' Temporada 1 ', '', null]) assert.equal(seasonHeading(title), null, String(title))
  assert.equal(seasonHeading('The Long Night'), 'The Long Night')
})

test('episode lookup skips episodes without a file and keeps the season it was found in', () => {
  const found = findEpisode(seasons, (episode) => episode.id === 'e3')!
  assert.equal(found.season.season_number, 1)
  assert.equal(findEpisode(seasons, (episode) => episode.id === 'e2'), null)
})

test('a season counts as watched only when every episode with a file is', () => {
  assert.equal(seasonWatched(seasons[1], (id) => id === 'f1' || id === 'f3'), true)
  assert.equal(seasonWatched(seasons[1], (id) => id === 'f1'), false)
  assert.equal(seasonWatched(seasons[2], () => true), false)
})
