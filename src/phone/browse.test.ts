// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks the browse rules of the phone, which rows continue, where a resume lands, how grids and search sections are cut

import assert from 'node:assert/strict'
import test from 'node:test'
import type { ContinueItem, MediaItem } from '../api.ts'
import {
  backdropHeight,
  cardMarksFor,
  featuredResume,
  genreName,
  gridCellWidth,
  gridColumns,
  groupsBookSeries,
  hasSearchResults,
  homeReloadWait,
  isContinueItem,
  libraryParams,
  minutesLeft,
  offlineRows,
  playerTrackOf,
  progressShare,
  mediaTypeLabelKey,
  resumeTarget,
  searchLimited,
  showsRecentlyAdded,
  videoCard,
} from './components/browse/model.ts'

const continueItem = (patch: Partial<ContinueItem>): ContinueItem => ({
  media_file_id: 'file-1',
  media_id: 'media-1',
  current_time_seconds: 600,
  duration_seconds: 3600,
  title: 'Title',
  media_type: 'movie',
  ...patch,
})

const media = (id: string, mediaType: string): MediaItem => ({ id, title: id, media_type: mediaType })

test('the continue rows follow the web filter', () => {
  const cases: [string, Partial<ContinueItem>, boolean][] = [
    ['a watched title never continues', { watched: true }, false],
    ['a video with a position continues', {}, true],
    ['a video the server lists at zero continues', { current_time_seconds: 0, duration_seconds: 0 }, true],
    ['a video with a position but no duration or percent is left out', { current_time_seconds: 30, duration_seconds: 0 }, false],
    ['the server percent counts without a duration', { current_time_seconds: 30, duration_seconds: 0, progress_percent: 12 }, true],
    ['an album always continues', { media_type: 'music', current_time_seconds: 30, duration_seconds: 0 }, true],
    ['an audiobook always continues', { media_type: 'audiobook', current_time_seconds: 30, duration_seconds: 0 }, true],
  ]
  for (const [name, patch, expected] of cases) assert.equal(isContinueItem(continueItem(patch)), expected, name)
})

test('the card bar is a share from 0 to 1 with the server percent first', () => {
  assert.equal(progressShare({ progress_percent: 40, current_time_seconds: 10, duration_seconds: 100 }), 0.4)
  assert.equal(progressShare({ current_time_seconds: 25, duration_seconds: 100 }), 0.25)
  assert.equal(progressShare({ progress_percent: 140 }), 1)
  assert.equal(progressShare({ current_time_seconds: 25 }), 0)
})

test('poster marks take the summary percent as a clamped share and leave music and unknown titles bare', () => {
  const percents: Record<string, number> = { film: 40, over: 140, under: -5, book: 30, done: 60, read: 80, album: 50 }
  const finished = new Set(['done', 'read', 'album'])
  const marks = cardMarksFor(
    [
      media('film', 'movie'),
      media('over', 'tv_series'),
      media('under', 'movie'),
      media('book', 'audiobook'),
      media('done', 'movie'),
      media('read', 'audiobook'),
      media('album', 'music'),
      media('new', 'movie'),
    ],
    (item) => percents[item.id],
    (item) => (finished.has(item.id) ? true : undefined),
  )
  const cases: [string, string, number, boolean][] = [
    ['the percent becomes a share', 'film', 0.4, false],
    ['a share never runs past the end', 'over', 1, false],
    ['a share never drops below the start', 'under', 0, false],
    ['an audiobook shows how far the book is', 'book', 0.3, false],
    ['a watched title is marked and shows no bar', 'done', 0, true],
    ['a finished audiobook is marked and shows no bar', 'read', 0, true],
    ['music gets no marks', 'album', 0, false],
    ['an item without a summary has no marks', 'new', 0, false],
  ]
  for (const [name, id, progress, watched] of cases) {
    const mark = marks.find((entry) => entry.item.id === id)
    assert.deepEqual([mark?.progress, mark?.watched], [progress, watched], name)
  }
  assert.deepEqual(marks.map((entry) => entry.item.id), ['film', 'over', 'under', 'book', 'done', 'read', 'album', 'new'], 'the cards keep the list order')
})

test('player and foreground triggers reload Home at most once per five seconds and never on top of a running load', () => {
  const cases: [string, number, number, boolean, number][] = [
    ['the first trigger reloads at once', 0, 60_000, false, 0],
    ['a trigger after the gap reloads at once', 10_000, 15_000, false, 0],
    ['a trigger inside the gap waits for the rest of it', 10_000, 12_000, false, 3_000],
    ['a trigger during a load inside the gap waits for the rest of it', 10_000, 12_000, true, 3_000],
    ['a trigger during a slow load waits a whole gap', 10_000, 30_000, true, 5_000],
    ['a clock set back never holds a trigger longer than the gap', 60_000, 10_000, false, 5_000],
  ]
  for (const [name, lastLoadAt, now, loading, wait] of cases) assert.equal(homeReloadWait(lastLoadAt, now, loading, true), wait, name)
})

test('a player or foreground trigger while Home is off screen loads nothing until Home shows again', () => {
  const cases: [string, number, number, boolean][] = [
    ['a trigger past the gap', 0, 60_000, false],
    ['a trigger inside the gap', 10_000, 12_000, false],
    ['a trigger during a load', 10_000, 30_000, true],
  ]
  for (const [name, lastLoadAt, now, loading] of cases) assert.equal(homeReloadWait(lastLoadAt, now, loading, false), null, name)
})

test('an episode resumes in the player under its series', () => {
  const target = resumeTarget(continueItem({
    media_type: 'tv_series',
    media_id: 'series-1',
    title: 'Show',
    season_number: 2,
    episode_number: 5,
    episode_title: 'Pilot',
  }))
  assert.deepEqual(target, {
    name: 'Player',
    params: {
      mediaFileId: 'file-1',
      title: 'Show, S2 E5, Pilot',
      seriesMediaId: 'series-1',
      seriesTitle: 'Show',
      filmMediaId: undefined,
      startSeconds: 600,
      art: undefined,
    },
  })
})

test('a film resumes in the player as a film, and a fresh one starts without a position', () => {
  const resumed = resumeTarget(continueItem({}))
  assert.equal(resumed.name, 'Player')
  assert.equal(resumed.name === 'Player' && resumed.params.filmMediaId, 'media-1')
  assert.equal(resumed.name === 'Player' && resumed.params.seriesMediaId, undefined)
  const fresh = resumeTarget(continueItem({ current_time_seconds: 0 }))
  assert.equal(fresh.name === 'Player' && fresh.params.startSeconds, undefined)
})

test('the player waits on the wide picture of the title and falls back to its poster', () => {
  const art = (patch: Partial<ContinueItem>) => (resumeTarget(continueItem(patch)).params as { art?: string }).art
  assert.equal(art({ backdrop_url: '/wide', poster_url: '/poster' }), '/wide')
  assert.equal(art({ poster_url: '/poster' }), '/poster')
})

test('audio resumes on its own page, not in the video player', () => {
  assert.deepEqual(resumeTarget(continueItem({ media_type: 'music' })), { name: 'Album', params: { mediaId: 'media-1' } })
  assert.deepEqual(resumeTarget(continueItem({ media_type: 'audiobook' })), { name: 'Audiobook', params: { mediaId: 'media-1' } })
})

test('grids fit three posters or two covers on a phone and more on a tablet', () => {
  const cases: [string, number, 'poster' | 'cover' | 'round', number][] = [
    ['phone posters', 390, 'poster', 3],
    ['a 360 point phone still holds three posters', 360, 'poster', 3],
    ['phone covers', 390, 'cover', 2],
    ['small phone covers keep two columns', 320, 'cover', 2],
    ['turned phone posters', 844, 'poster', 7],
    ['tablet posters', 1024, 'poster', 8],
    ['tablet covers', 1024, 'cover', 6],
  ]
  for (const [name, width, shape, columns] of cases) assert.equal(gridColumns(width, shape), columns, name)
  const cell = gridCellWidth(360, 3)
  assert.ok(cell * 3 + 2 * 12 + 2 * 16 <= 360, 'cells fit inside the gutters')
  assert.ok(cell >= 100, 'cells never shrink below the minimum')
})

test('a result names what it is, and a type nobody named reads as a video', () => {
  assert.equal(mediaTypeLabelKey('documentary_series'), 'mediaType.documentarySeries')
  assert.equal(mediaTypeLabelKey('music'), 'mediaType.album')
  assert.equal(mediaTypeLabelKey('home_video'), 'metadataEditor.video')
})

test('a cut search list is what the server says, and the limits only stand in for an older server', () => {
  const limits = { titles: 2, episodes: 2, actors: 2, artists: 2, tracks: 2 }
  const empty = { media: [], episodes: [], artists: [], tracks: [], people: [] }
  assert.equal(searchLimited({ ...empty, media: [1, 2], hasMore: { media: false } }, limits), false)
  assert.equal(searchLimited({ ...empty, hasMore: { tracks: true } }, limits), true)
  assert.equal(searchLimited({ ...empty, media: [1, 2] }, limits), true)
  assert.equal(searchLimited({ ...empty, media: [1] }, limits), false)
  assert.equal(searchLimited({ ...empty, episodes: [1, 2] }, limits), true)
})

test('a search that only finds episodes shows them instead of the empty page', () => {
  const nothing = { media: [], episodes: [], artists: [], tracks: [], people: [] }
  assert.equal(hasSearchResults(nothing), false)
  assert.equal(hasSearchResults({ ...nothing, episodes: [1] }), true)
})

test('an episode found by the search plays inside its series and at its saved position', () => {
  const hit = { ...continueItem({ media_type: 'tv_series', title: 'Channel', season_number: 2024, episode_number: 7, episode_title: 'Video' }), id: 'episode-1' }
  assert.deepEqual(resumeTarget(hit), {
    name: 'Player',
    params: { mediaFileId: 'file-1', title: 'Channel, S2024 E7, Video', seriesMediaId: 'media-1', seriesTitle: 'Channel', filmMediaId: undefined, startSeconds: 600, art: undefined },
  })
})

test('a card and a library page take the square shape from the plugin library', () => {
  assert.equal(videoCard({ square_poster: true }).shape, 'cover')
  assert.equal(videoCard({}).shape, 'poster')
  assert.equal(libraryParams({ id: 'l', name: 'L', library_type: 'tv', square_posters: true }).square, true)
  assert.equal(libraryParams({ id: 'l', name: 'L', library_type: 'tv' }).square, false)
})

test('a genre handed over by id filters by its name', () => {
  const genres = [{ id: 'g-1', name: 'Science Fiction' }]
  assert.equal(genreName(genres, 'g-1'), 'Science Fiction')
  assert.equal(genreName(genres, 'Drama'), 'Drama')
  assert.equal(genreName(genres, undefined), '')
})

test('library flags default to on unless the library switches them off', () => {
  assert.equal(groupsBookSeries({ library_type: 'audiobooks' }), true)
  assert.equal(groupsBookSeries({ library_type: 'audiobooks', advanced_settings: { group_book_series: false } }), false)
  assert.equal(groupsBookSeries({ library_type: 'music' }), false)
  assert.equal(showsRecentlyAdded({ id: 'l', name: 'L', library_type: 'movie' }), true)
  assert.equal(showsRecentlyAdded({ id: 'l', name: 'L', library_type: 'movie', advanced_settings: { show_recently_added: false } }), false)
})

test('a search track keeps its album and gains for the music player', () => {
  assert.deepEqual(playerTrackOf({
    media_file_id: 'f',
    track_title: 'Song',
    artist: 'Band',
    track_number: 3,
    album_id: 'al',
    album_title: 'Album',
    poster_url: '/p.jpg',
    duration_seconds: 200,
    replaygain_track_gain: -6,
  }), {
    mediaFileId: 'f',
    trackTitle: 'Song',
    artist: 'Band',
    trackNumber: 3,
    discNumber: undefined,
    albumId: 'al',
    albumTitle: 'Album',
    posterUrl: '/p.jpg',
    durationSeconds: 200,
    mediaType: 'music',
    replaygainTrackGain: -6,
    replaygainAlbumGain: undefined,
  })
})

const onDevice = [{ localPath: 'matinee/media/a.mp4' }]
const download = (id: string, mediaType: string, libraryId?: string, files: Array<{ localPath?: string }> = onDevice) => ({ id, mediaType, libraryId, files })
const storedLibraries = [{ id: 'lib-music', name: 'Music' }, { id: 'lib-films', name: 'Films' }, { id: 'lib-kids', name: 'Kids' }]
const offlineTitles = (items: ReturnType<typeof download>[], libraries = storedLibraries) =>
  offlineRows(items, libraries, (key) => key).map((row) => [row.title, row.items.map((item) => item.id)])

test('offline home lists the libraries in the stored order under their names, each with its downloads in catalog order', () => {
  assert.deepEqual(offlineTitles([
    download('film', 'movie', 'lib-films'),
    download('album', 'music', 'lib-music'),
    download('sequel', 'movie', 'lib-films'),
  ]), [
    ['Music', ['album']],
    ['Films', ['film', 'sequel']],
  ])
})

test('offline home puts a download from an unknown library under its media type, after the libraries', () => {
  assert.deepEqual(offlineTitles([
    download('book', 'audiobook'),
    download('show', 'tv_series', 'lib-gone'),
    download('docs', 'documentary_series'),
    download('album', 'music', 'lib-gone'),
    download('film', 'movie'),
    download('doc', 'documentary'),
    download('home', 'home_video'),
    download('known', 'movie', 'lib-films'),
  ]), [
    ['Films', ['known']],
    ['mediaType.movies', ['film']],
    ['mediaType.seriesPlural', ['show']],
    ['mediaType.documentaries', ['docs', 'doc']],
    ['mediaType.music', ['album']],
    ['mediaType.audiobooks', ['book']],
    ['search.sectionOther', ['home']],
  ])
})

test('offline home falls back to the media types while no library list is stored', () => {
  assert.deepEqual(offlineTitles([download('film', 'movie', 'lib-films'), download('album', 'music', 'lib-music')], []), [
    ['mediaType.movies', ['film']],
    ['mediaType.music', ['album']],
  ])
})

test('offline home gives downloaded playlists their own row, last', () => {
  assert.deepEqual(offlineTitles([
    download('mix', 'playlist'),
    download('album', 'music', 'lib-music'),
    download('favorites', 'playlist', 'lib-music'),
    download('film', 'movie'),
  ]), [
    ['Music', ['album']],
    ['mediaType.movies', ['film']],
    ['common.playlists', ['mix', 'favorites']],
  ])
})

test('offline home shows no row for a library without downloads', () => {
  assert.deepEqual(offlineTitles([download('film', 'movie', 'lib-films')]), [['Films', ['film']]])
})

test('offline home leaves out every download without a file on the device, whatever its status', () => {
  assert.deepEqual(offlineTitles([
    download('queued', 'movie', 'lib-films', []),
    download('moving', 'movie', 'lib-films', [{ localPath: '' }]),
    download('mix', 'playlist', undefined, []),
    download('lost', 'music', undefined, [{}]),
    download('season', 'tv_series', 'lib-kids', [...onDevice, { localPath: '' }]),
  ]), [['Kids', ['season']]])
})

test('Home leads with the most recent video still in progress', () => {
  const cases: [string, Partial<ContinueItem>[], string | null][] = [
    ['the newest video', [{ media_id: 'a' }, { media_id: 'b' }], 'a'],
    ['music and audiobooks never lead', [{ media_id: 'm', media_type: 'music' }, { media_id: 'b', media_type: 'audiobook' }, { media_id: 'v' }], 'v'],
    ['a finished title is skipped', [{ media_id: 'w', watched: true }, { media_id: 'f', progress_percent: 100 }, { media_id: 'n' }], 'n'],
    ['nothing to lead with', [{ media_id: 'm', media_type: 'music' }], null],
  ]
  for (const [name, items, expected] of cases) assert.equal(featuredResume(items.map(continueItem))?.media_id ?? null, expected, name)
})

test('the time left is whole minutes and at least one while anything is left', () => {
  assert.equal(minutesLeft(continueItem({ current_time_seconds: 600, duration_seconds: 3600 })), 50)
  assert.equal(minutesLeft(continueItem({ current_time_seconds: 3590, duration_seconds: 3600 })), 1)
  assert.equal(minutesLeft(continueItem({ duration_seconds: 0 })), null)
})

test('the 16:9 picture never takes more than half the window, so a tablet on its side shows the page below it', () => {
  assert.equal(backdropHeight(411, 731), 231, 'a phone keeps the whole picture')
  assert.equal(backdropHeight(1032, 1376), 581, 'so does a tablet held upright')
  assert.equal(backdropHeight(1376, 1032), 516, 'a tablet on its side')
  assert.equal(backdropHeight(1422, 800), 400, 'a short and wide window')
})
