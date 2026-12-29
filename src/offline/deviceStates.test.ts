// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks what the offline pages make of the positions the device holds

import assert from 'node:assert/strict'
import test from 'node:test'
import { audiobookResumePoint } from '../phone/components/audio/audioRules.ts'
import { seriesPlayLabelKey, seriesResumeEpisode } from '../seriesResume.ts'
import { deviceEpisodeStates, deviceSeriesResume, downloadedNeighbour, knownPercent, offlineBookStates } from './deviceStates.ts'

const episode = (season: number, number: number) => ({
  mediaFileId: `s${season}e${number}`,
  episodeId: `episode-${season}-${number}`,
  seasonNumber: season,
  episodeNumber: number,
  durationSeconds: 1200,
})
const season = [episode(1, 3), episode(1, 1), episode(1, 2), episode(2, 1)]

test('a started file of unknown length still counts as started', () => {
  assert.equal(knownPercent({ current_time_seconds: 90, watched: false }), 1)
  assert.equal(knownPercent({ current_time_seconds: 300, watched: false }, 1200), 25)
  assert.equal(knownPercent({ current_time_seconds: 5000, watched: false }, 1200), 100)
  assert.equal(knownPercent({ current_time_seconds: 0, watched: false }, 1200), 0)
})

test('only episodes the device knows something about get a state', () => {
  const states = deviceEpisodeStates(season, {
    s1e1: { current_time_seconds: 1200, watched: true, at: 10 },
    s1e2: { current_time_seconds: 300, watched: false, at: 20 },
    s1e3: { current_time_seconds: 0, watched: false, at: 30 },
    s2e1: null,
  })
  assert.deepEqual(states, { s1e1: { watched: true, progress: 100 }, s1e2: { watched: false, progress: 25 } })
})

test('a series continues offline in the episode played last, at its position', () => {
  const resume = deviceSeriesResume('series', season, {
    s1e1: { current_time_seconds: 1200, watched: true, at: 10 },
    s1e2: { current_time_seconds: 300, watched: false, at: 20 },
  }, false)
  assert.equal(seriesResumeEpisode(resume)?.mediaFileId, 's1e2')
  assert.equal(resume?.position_seconds, 300)
  assert.equal(seriesPlayLabelKey(resume), 'detailCommon.resume')
})

test('after a finished episode the next downloaded one opens from its start, across the season end', () => {
  const resume = deviceSeriesResume('series', season, {
    s1e2: { current_time_seconds: 300, watched: false, at: 20 },
    s1e3: { current_time_seconds: 1200, watched: true, at: 40 },
  }, false)
  assert.equal(seriesResumeEpisode(resume)?.mediaFileId, 's2e1')
  assert.equal(resume?.position_seconds, 0)
  assert.equal(seriesPlayLabelKey(resume), 'common.play')
})

test('a series the device never played, or finished to its last download, offers nothing to continue', () => {
  assert.equal(deviceSeriesResume('series', season, {}, false), null)
  assert.equal(deviceSeriesResume('series', season, { s2e1: { current_time_seconds: 1200, watched: true, at: 40 } }, false), null)
  assert.equal(deviceSeriesResume('series', [{ mediaFileId: 'loose' }], { loose: { current_time_seconds: 60, watched: false, at: 1 } }, false), null)
})

const chapters = [1, 2, 3, 4].map((n) => ({ id: `ch${n}`, duration_seconds: 600 }))
const fromServer = {
  ch1: { current_time_seconds: 600, watched: true, at: 100 },
  ch2: { current_time_seconds: 120, watched: false, at: 200 },
}

test('a book continues offline where the server last knew it', () => {
  const states = offlineBookStates(chapters, fromServer, null)
  assert.deepEqual(audiobookResumePoint(chapters, states), { fileId: 'ch2', startTime: 120, resuming: true })
  assert.equal(states.ch2.progress_percent, 20)
})

test('listening on this device after the last answer of the server moves the book on', () => {
  const states = offlineBookStates(chapters, fromServer, { mediaFileId: 'ch3', positionSeconds: 45, watched: false, at: 900 })
  assert.deepEqual(audiobookResumePoint(chapters, states), { fileId: 'ch3', startTime: 45, resuming: true })
  assert.equal(states.ch2.watched, true)
  assert.equal(states.ch4, undefined)
})

test('a chapter this device finished hands the book to the next one', () => {
  const states = offlineBookStates(chapters, {}, { mediaFileId: 'ch2', positionSeconds: 600, watched: true, at: 900 })
  assert.deepEqual(audiobookResumePoint(chapters, states), { fileId: 'ch3', startTime: 0, resuming: true })
})

test('a position from another device that is newer than this device keeps the upper hand', () => {
  const states = offlineBookStates(chapters, fromServer, { mediaFileId: 'ch1', positionSeconds: 30, watched: false, at: 150 })
  assert.deepEqual(audiobookResumePoint(chapters, states), { fileId: 'ch2', startTime: 120, resuming: true })
})

test('a remembered chapter that is no longer part of the book is ignored', () => {
  const states = offlineBookStates(chapters, fromServer, { mediaFileId: 'gone', positionSeconds: 30, watched: false, at: 900 })
  assert.deepEqual(audiobookResumePoint(chapters, states), { fileId: 'ch2', startTime: 120, resuming: true })
})

test('offline the next and previous episode are the downloaded ones around it, across seasons and over gaps', () => {
  const onDevice = (season: number, number: number) => ({ ...episode(season, number), localPath: `matinee/media/s${season}e${number}.mp4`, title: `Episode ${number}` })
  const files = [onDevice(2, 1), onDevice(1, 1), { ...episode(1, 2), localPath: '' }, onDevice(1, 3)]
  assert.equal(downloadedNeighbour('series', files, 's1e1', 1, false)?.media_file_id, 's1e3')
  assert.deepEqual(downloadedNeighbour('series', files, 's1e3', 1, false), {
    media_file_id: 's2e1', episode_id: 'episode-2-1', series_media_id: 'series', season_number: 2, episode_number: 1, title: 'Episode 1',
  })
  assert.equal(downloadedNeighbour('series', files, 's1e3', -1, false)?.media_file_id, 's1e1')
  assert.equal(downloadedNeighbour('series', files, 's2e1', 1, false), null)
  assert.equal(downloadedNeighbour('series', files, 's1e1', -1, false), null)
  assert.equal(downloadedNeighbour('series', files, 'unknown', 1, false), null)
})

test('with the newest video on top, offline playback runs down the list from one year into the one before', () => {
  const onDevice = (season: number, number: number) => ({ ...episode(season, number), localPath: `matinee/media/s${season}e${number}.mp4` })
  const files = [onDevice(1, 1), onDevice(1, 2), onDevice(2, 1), onDevice(2, 2)]
  assert.equal(downloadedNeighbour('channel', files, 's2e2', 1, true)?.media_file_id, 's2e1')
  assert.equal(downloadedNeighbour('channel', files, 's2e1', 1, true)?.media_file_id, 's1e2')
  assert.equal(downloadedNeighbour('channel', files, 's2e1', -1, true)?.media_file_id, 's2e2')
  assert.equal(downloadedNeighbour('channel', files, 's2e2', -1, true), null)
  const finished = deviceSeriesResume('channel', files, { s2e1: { current_time_seconds: 1200, watched: true, at: 40 } }, true)
  assert.equal(seriesResumeEpisode(finished)?.mediaFileId, 's1e2')
})
