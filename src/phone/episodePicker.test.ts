// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the download picker of a series

import assert from 'node:assert/strict'
import test from 'node:test'
import type { DownloadedFile, DownloadedItem, DownloadRequest } from '../offline/index.ts'
import type { SeriesSeason } from './api/video.ts'
import {
  episodeStart,
  heldFiles,
  heldLabel,
  initialSelection,
  languageProbe,
  offersUnwatched,
  openingQuality,
  rowDownloads,
  seasonCount,
  seasonEpisodes,
  seasonSelectable,
  seasonState,
  selectedEpisodes,
  selectUnwatched,
  seriesEpisodes,
  storedLanguage,
  storedVariant,
  toggleEpisode,
  toggleSeason,
} from './components/downloads/episodePicker.ts'

function season(number: number, rows: Array<[string, string | null, number, string?]>): SeriesSeason {
  return {
    id: `s${number}`,
    season_number: number,
    episode_count: rows.length,
    episodes: rows.map(([id, file, episodeNumber, missingSince]) => ({
      id, season_id: `s${number}`, episode_number: episodeNumber, media_file_id: file, missing_since: missingSince ?? null,
    })),
  }
}

const s1 = season(1, [['e1', 'f1', 1], ['e2', null, 2], ['e3', 'f3', 3], ['e4', 'f4', 4], ['e5', 'f5', 5, '2026-11-02T10:00:00Z']])
const s2 = season(2, [['e6', 'f6', 1], ['e7', 'f7', 2]])
const seasons = [s1, s2]

const sorted = (selection: ReadonlySet<string>) => [...selection].sort()

function item(files: Array<Partial<DownloadedFile> & { mediaFileId: string }>, pending?: Partial<DownloadRequest>): Pick<DownloadedItem, 'files' | 'pendingRequest'> {
  return { files: files.map((file) => ({ localPath: `media/${file.mediaFileId}.mp4`, sizeBytes: 1, container: 'mp4', ...file })), pendingRequest: pending }
}

test('opening the picker ticks the active season episodes that are not on the device', () => {
  const onDevice = new Set(['f3'])
  assert.deepEqual(sorted(initialSelection(seasons, 1, onDevice)), ['f1', 'f4'])
  assert.deepEqual(sorted(initialSelection(seasons, 2, onDevice)), ['f6', 'f7'])
  assert.deepEqual(sorted(initialSelection(seasons, 9, onDevice)), ['f1', 'f4'])
  assert.deepEqual(sorted(initialSelection([], 1, onDevice)), [])
})

test('an episode row opens the picker with only that episode ticked', () => {
  const onDevice = new Set(['f3'])
  assert.deepEqual(sorted(initialSelection(seasons, 1, onDevice, 'f7')), ['f7'])
  assert.deepEqual(sorted(initialSelection(seasons, 1, onDevice, 'f3')), ['f1', 'f4'])
})

test('a downloaded or pending episode can never be ticked or unticked', () => {
  const onDevice = heldFiles(item([{ mediaFileId: 'f1' }], { files: [{ mediaFileId: 'f4' }] }))
  assert.deepEqual(sorted(onDevice), ['f1', 'f4'])
  assert.deepEqual(sorted(heldFiles(undefined)), [])
  assert.deepEqual(sorted(toggleEpisode(new Set(), 'f1', onDevice)), [])
  const stale = new Set(['f4'])
  assert.equal(toggleEpisode(stale, 'f4', onDevice), stale)
  assert.deepEqual(sorted(toggleEpisode(new Set(), 'f3', onDevice)), ['f3'])
  assert.deepEqual(sorted(toggleEpisode(new Set(['f3']), 'f3', onDevice)), [])
  assert.deepEqual(sorted(toggleSeason(s1, new Set(), onDevice)), ['f3'])
  assert.deepEqual(sorted(selectUnwatched(s1, new Set(), onDevice, () => false)), ['f3'])
  assert.deepEqual(sorted(initialSelection(seasons, 1, onDevice)), ['f3'])
})

test('an episode without a file, or with a file the server lost, is not offered', () => {
  assert.deepEqual(seasonEpisodes(s1).map((episode) => episode.id), ['e1', 'e3', 'e4'])
  assert.deepEqual(seriesEpisodes(seasons).map(({ episode }) => episode.id), ['e1', 'e3', 'e4', 'e6', 'e7'])
  assert.equal(seasonCount(s1, new Set()).total, 3)
  assert.equal(toggleSeason(s1, new Set(), new Set()).has('f5'), false)
  assert.deepEqual(selectedEpisodes(seasons, new Set(['f5'])), [])
})

test('an episode the picker does not offer gets no row download unless the device holds or fetches it', () => {
  const [e1, e2, , e4, e5] = s1.episodes!
  const nothing = new Set<string>()
  assert.equal(rowDownloads(e1, nothing), true)
  assert.equal(rowDownloads(e4, nothing), true)
  assert.equal(rowDownloads(e2, nothing), false)
  assert.equal(rowDownloads(e5, nothing), false)
  assert.equal(rowDownloads(e5, new Set(['f5'])), true)
})

test('a season checkbox reads none, some, all and ticks only what is selectable', () => {
  const onDevice = new Set(['f3'])
  assert.equal(seasonState(s1, new Set(), onDevice), 'none')
  assert.equal(seasonState(s1, new Set(['f1']), onDevice), 'some')
  assert.equal(seasonState(s1, new Set(['f1', 'f4']), onDevice), 'all')
  const ticked = toggleSeason(s1, new Set(['f1', 'f6']), onDevice)
  assert.deepEqual(sorted(ticked), ['f1', 'f4', 'f6'])
  assert.deepEqual(sorted(toggleSeason(s1, ticked, onDevice)), ['f6'])
  assert.deepEqual(sorted(toggleSeason(s1, new Set(), onDevice)), ['f1', 'f4'])
  const everything = new Set(['f1', 'f3', 'f4'])
  assert.equal(seasonState(s1, new Set(), everything), 'all')
  assert.equal(seasonSelectable(s1, everything), false)
  const fileless = season(3, [['e9', null, 1]])
  assert.equal(seasonState(fileless, new Set(), new Set()), 'none')
  assert.equal(seasonSelectable(fileless, new Set()), false)
})

test('Unwatched ticks exactly the unwatched selectable episodes of that season', () => {
  const watched = (id: string) => id === 'f1' || id === 'f6'
  const onDevice = new Set(['f3'])
  assert.deepEqual(sorted(selectUnwatched(s1, new Set(['f1']), onDevice, watched)), ['f4'])
  assert.deepEqual(sorted(selectUnwatched(s2, new Set(['f6']), onDevice, watched)), ['f7'])
})

test('Unwatched leaves the ticks of every other season alone', () => {
  const watched = (id: string) => id === 'f1' || id === 'f6'
  const onDevice = new Set(['f3'])
  assert.deepEqual(sorted(selectUnwatched(s1, new Set(['f6']), onDevice, watched)), ['f4', 'f6'])
  assert.deepEqual(sorted(selectUnwatched(s1, new Set(), onDevice, watched)), ['f4'])
})

test('Unwatched is offered only on a season with a watched episode left to skip', () => {
  const watched = (id: string) => id === 'f1'
  assert.equal(offersUnwatched(s1, new Set(['f3']), watched), true)
  assert.equal(offersUnwatched(s2, new Set(['f3']), watched), false)
  assert.equal(offersUnwatched(s1, new Set(['f1']), watched), false)
})

test('the count reads selected over total', () => {
  assert.deepEqual(seasonCount(s1, new Set(['f1', 'f6'])), { selected: 1, total: 3 })
  assert.deepEqual(seasonCount(s2, new Set(['f1', 'f6', 'f7'])), { selected: 2, total: 2 })
})

test('the ticked episodes come back in the order the server lists them, also with the newest on top', () => {
  const places = (list: SeriesSeason[]) =>
    selectedEpisodes(list, new Set(['f7', 'f4', 'f1', 'f6'])).map(({ season: from, episode }) => [from.season_number, episode.episode_number])
  assert.deepEqual(places(seasons), [[1, 1], [1, 4], [2, 1], [2, 2]])
  const newestFirst = [s2, s1].map((item) => ({ ...item, episodes: [...item.episodes!].reverse() }))
  assert.deepEqual(places(newestFirst), [[2, 2], [2, 1], [1, 4], [1, 1]])
})

test('an episode tap on a series without a stored variant asks for the picker and one with a stored variant does not', () => {
  const request: DownloadRequest = { mediaId: 'tv', mediaType: 'tv_series', title: 'Show', files: [{ mediaFileId: 'f6' }] }
  assert.equal(episodeStart(storedVariant(undefined), request), null)
  assert.equal(episodeStart(storedVariant(item([])), request), null)
  const started = episodeStart(storedVariant(item([{ mediaFileId: 'f1', maxHeight: 720, audioLang: 'de' }])), request)!
  assert.deepEqual([started.maxHeight, started.audioLang, started.files], [720, 'de', request.files])
  const original = episodeStart(storedVariant(item([{ mediaFileId: 'f1' }])), request)!
  assert.deepEqual([original.maxHeight, original.audioLang], [0, undefined])
})

test('the stored variant follows the running request, else the file that landed last', () => {
  const landed = [{ mediaFileId: 'f1', maxHeight: 480 }, { mediaFileId: 'f3', maxHeight: 1080, audioLang: 'en' }]
  assert.deepEqual(storedVariant(item(landed)), { maxHeight: 1080, audioLang: 'en' })
  assert.deepEqual(storedVariant(item(landed, { maxHeight: 720, audioLang: 'fr', files: [{ mediaFileId: 'f4' }] })), { maxHeight: 720, audioLang: 'fr' })
  assert.deepEqual(storedVariant(item(landed, { maxHeight: 720, files: [] })), { maxHeight: 1080, audioLang: 'en' })
  assert.equal(storedVariant(item([], { files: [] })), null)
})

test('the picker opens on the quality and language the series was downloaded in', () => {
  assert.equal(openingQuality(null), 0)
  assert.equal(openingQuality({ maxHeight: 720 }), 720)
  assert.equal(openingQuality({ maxHeight: 540 }), 0)
  assert.equal(storedLanguage(['eng', 'ger'], { audioLang: 'de' }), 'ger')
  assert.equal(storedLanguage(['en', 'de'], { audioLang: 'fr' }), null)
  assert.equal(storedLanguage(null, { audioLang: 'de' }), null)
  assert.equal(storedLanguage(['en'], { maxHeight: 0 }), null)
})

test('the audio languages come from the tapped episode, else the active season', () => {
  assert.equal(languageProbe(seasons, 2, 'f4'), 'f4')
  assert.equal(languageProbe(seasons, 2), 'f6')
  assert.equal(languageProbe(seasons, null), 'f1')
})

test('a held episode names where its own download stands', () => {
  const t = (key: string) => key
  assert.equal(heldLabel(t, { kind: 'done' }, ''), 'offline.downloaded')
  assert.equal(heldLabel(t, { kind: 'waiting' }, ''), 'downloads.fileQueued')
  assert.equal(heldLabel(t, { kind: 'waiting', reason: 'metered' }, 'Waiting for Wi-Fi'), 'Waiting for Wi-Fi')
  assert.equal(heldLabel(t, { kind: 'preparing' }, ''), 'offline.preparing 0%')
  assert.equal(heldLabel(t, { kind: 'downloading', percent: 42 }, ''), 'offline.downloading 42%')
  assert.equal(heldLabel(t, { kind: 'failed', reason: 'server' }, ''), 'downloads.failed')
  assert.equal(heldLabel(t, { kind: 'none' }, ''), '')
})
