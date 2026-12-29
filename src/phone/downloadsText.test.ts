// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The Downloads tab order, details and taps and the download button states, above all when a partly downloaded series still offers its download

import assert from 'node:assert/strict'
import test from 'node:test'
import { t as translate } from '../i18n.ts'
import type { DownloadedItem, FileDownloadState, ItemTransfer } from '../offline/index.ts'
import { downloadProgressLabel } from '../offline/progressLabel.ts'
import { hasLocalFile } from './components/browse/model.ts'
import {
  audioQualityNote,
  cancelConfirmKey,
  downloadDetails,
  downloadEpisodesLabel,
  downloadsOrder,
  fileControl,
  fileControlLabel,
  hasAllFiles,
  hasSquareArt,
  isWaiting,
  itemActions,
  preferredAudioLanguage,
  retryRequest,
  singlePendingFile,
  tileTap,
  transferLook,
  uniqueLanguages,
  type ItemAction,
  type TileTap,
} from './components/downloads/downloadText.ts'

function item(mediaId: string, mediaType: string, extra: Partial<DownloadedItem> = {}): DownloadedItem {
  return {
    owner: 'scope',
    storageId: mediaId,
    mediaId,
    mediaType,
    title: mediaId,
    files: [],
    artwork: {},
    status: 'ready',
    progress: 100,
    ...extra,
  }
}

const file = (mediaFileId: string, audioKbps?: number) => ({ mediaFileId, localPath: `/m/${mediaFileId}`, sizeBytes: 1, container: 'mp4', audioKbps })

const missing = (mediaFileId: string) => ({ ...file(mediaFileId), localPath: '' })

const words = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}:${Object.values(vars).join()}` : key)

test('the Downloads tab lists running and waiting downloads first, failed ones next, then the rest newest first with the title breaking a tie', () => {
  const dated = (mediaId: string, status: DownloadedItem['status'], downloadedAt?: string, title = mediaId) => item(mediaId, 'movie', { status, downloadedAt, title })
  const order = downloadsOrder([
    dated('old', 'ready', '2026-11-01T10:00:00.000Z'),
    dated('failed', 'error', '2026-11-25T10:00:00.000Z'),
    dated('undated', 'ready'),
    dated('new', 'ready', '2026-12-01T10:00:00.000Z'),
    dated('running', 'downloading', '2026-11-03T10:00:00.000Z'),
    dated('b', 'ready', '2026-11-15T10:00:00.000Z', 'Beta'),
    dated('a', 'ready', '2026-11-15T10:00:00.000Z', 'Alpha'),
    dated('waiting', 'queued', '2026-11-20T10:00:00.000Z'),
    dated('older failure', 'error', '2026-10-02T10:00:00.000Z'),
  ])
  assert.deepEqual(order.map((entry) => entry.mediaId), ['waiting', 'running', 'failed', 'older failure', 'new', 'a', 'b', 'old', 'undated'])
})

test('the details line names the type, the files on the device of a series or playlist, the size and the audio quality', () => {
  const cases: Array<[string, DownloadedItem, string, string]> = [
    ['a film', item('m', 'movie', { files: [file('m1')] }), '2.1 GB', 'mediaType.movie, 2.1 GB'],
    ['a documentary', item('d', 'documentary', { files: [file('d1')] }), '1.4 GB', 'mediaType.documentary, 1.4 GB'],
    ['a series counts only the episodes on the device', item('s', 'tv_series', { files: [file('e1'), file('e2'), missing('e3')] }), '3.0 GB', 'mediaType.series, seriesDetail.episodesCount:2, 3.0 GB'],
    ['a documentary series counts like a series', item('ds', 'documentary_series', { files: [file('e1'), file('e2')] }), '2.0 GB', 'mediaType.documentarySeries, seriesDetail.episodesCount:2, 2.0 GB'],
    ['a single episode is counted in the singular', item('s', 'tv_series', { files: [file('e1'), missing('e2')] }), '1.0 GB', 'mediaType.series, seriesDetail.episodesCountOne, 1.0 GB'],
    ['a series with nothing on the device carries no count', item('s', 'tv_series', { files: [missing('e1')] }), '', 'mediaType.series'],
    ['a playlist counts its tracks', item('p', 'playlist', { files: [file('t1', 320), file('t2', 320), file('t3', 320)] }), '24 MB', 'downloads.typePlaylist, playlists.trackCount:3, 24 MB'],
    ['an album adds its bitrate', item('a', 'music', { files: [file('t1', 192), file('t2', 192)] }), '80 MB', 'mediaType.album, 80 MB, downloads.qualityKbps:192'],
    ['an audiobook in original quality', item('b', 'audiobook', { files: [file('c1')] }), '300 MB', 'mediaType.audiobook, 300 MB, quality.original'],
    ['nothing landed yet shows no size', item('m', 'movie'), '', 'mediaType.movie'],
    ['a type without a name keeps the rest', item('x', 'home_video', { files: [file('x1')] }), '1.0 GB', '1.0 GB'],
  ]
  for (const [name, entry, size, expected] of cases) assert.equal(downloadDetails(words, entry, size), expected, name)
})

test('only a parked download words what it waits for, and anything else leaves its figures to the live transfer', () => {
  assert.equal(downloadProgressLabel({ status: 'queued', reason: 'metered' }), translate('downloads.waitingWifi'))
  assert.equal(downloadProgressLabel({ status: 'queued', reason: 'network' }), translate('downloads.waitingNetwork'))
  assert.notEqual(translate('downloads.waitingWifi'), 'downloads.waitingWifi')
  assert.equal(downloadProgressLabel({ status: 'queued' }), '')
  assert.equal(downloadProgressLabel({ status: 'downloading' }), '')
  assert.equal(downloadProgressLabel({ status: 'error', reason: 'server' }), '')
})

test('a download row opens once one of its files is on the device, whatever its status', () => {
  const cases: Array<[string, Partial<DownloadedItem>, boolean]> = [
    ['a finished film', { files: [file('m1')] }, true],
    ['a series whose next season still downloads', { status: 'downloading', files: [file('e1'), missing('e2')] }, true],
    ['a failed season beside a finished one', { status: 'error', files: [file('e1'), missing('e2')] }, true],
    ['a ready entry whose files are gone', { status: 'ready', files: [missing('m1')] }, false],
    ['a download that has not landed a file yet', { status: 'downloading', files: [] }, false],
  ]
  for (const [name, extra, opens] of cases) assert.equal(hasLocalFile(item('x', 'movie', extra)), opens, name)
})

test('only a one-file download hands its file to the preparation figure of the server', () => {
  assert.equal(singlePendingFile({ pendingRequest: { mediaId: 'm', files: [{ mediaFileId: 'f1' }] } }), 'f1')
  assert.equal(singlePendingFile({ pendingRequest: { mediaId: 's', files: [{ mediaFileId: 'e1' }, { mediaFileId: 'e2' }] } }), undefined)
  assert.equal(singlePendingFile({}), undefined)
})

test('albums, audiobooks and playlists show square covers and video shows posters', () => {
  for (const mediaType of ['music', 'audiobook', 'playlist']) assert.equal(hasSquareArt({ mediaType }), true, mediaType)
  for (const mediaType of ['movie', 'tv_series', 'documentary', 'documentary_series']) assert.equal(hasSquareArt({ mediaType }), false, mediaType)
  assert.equal(hasSquareArt({ mediaType: 'tv_series', detail: { square_poster: true } }), true)
})

test('a series counts as downloaded only when every requested file is on the device', () => {
  const stored = item('show', 'tv_series', { files: [file('e1'), file('e2')] })
  assert.equal(hasAllFiles({ files: [{ mediaFileId: 'e1' }, { mediaFileId: 'e2' }] }, stored), true)
  assert.equal(hasAllFiles({ files: [{ mediaFileId: 'e1' }, { mediaFileId: 'e3' }] }, stored), false)
})

test('an empty request or a missing item is never downloaded', () => {
  assert.equal(hasAllFiles({ files: [] }, item('show', 'tv_series', { files: [file('e1')] })), false)
  assert.equal(hasAllFiles({ files: [{ mediaFileId: 'e1' }] }, undefined), false)
})

test('cancelling says what happens to the finished parts of each kind', () => {
  assert.equal(cancelConfirmKey('music'), 'offline.cancelConfirmMusic')
  assert.equal(cancelConfirmKey('audiobook'), 'offline.cancelConfirmAudiobook')
  assert.equal(cancelConfirmKey('tv_series'), 'offline.cancelConfirm')
  assert.equal(cancelConfirmKey('documentary_series'), 'offline.cancelConfirm')
  assert.equal(cancelConfirmKey('movie'), 'offline.cancelConfirmVideo')
})

test('only a queued item with a reason is waiting', () => {
  assert.equal(isWaiting({ status: 'queued', reason: 'network' }), true)
  assert.equal(isWaiting({ status: 'queued' }), false)
  assert.equal(isWaiting({ status: 'error', reason: 'network' }), false)
})

test('audio downloads name their bitrate and video downloads name nothing', () => {
  const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}:${vars.kbps}` : key)
  assert.equal(audioQualityNote(t, item('a', 'music', { files: [file('t1'), file('t2', 192)] })), 'downloads.qualityKbps:192')
  assert.equal(audioQualityNote(t, item('a', 'audiobook', { files: [file('t1')] })), 'quality.original')
  assert.equal(audioQualityNote(t, item('m', 'movie', { files: [file('f1', 192)] })), '')
})

test('audio languages are listed once each, without blanks', () => {
  assert.deepEqual(uniqueLanguages(['ger', 'GER', null, '', 'eng']), ['ger', 'eng'])
})

test('the preferred audio language matches across ISO spellings and keeps the track spelling', () => {
  assert.equal(preferredAudioLanguage(['eng', 'ger'], ['de']), 'ger')
  assert.equal(preferredAudioLanguage(['eng', 'deu'], ['ger']), 'deu')
})

test('the first wanted language the file carries wins, else the first track', () => {
  assert.equal(preferredAudioLanguage(['eng', 'fre'], ['ita', 'fr', 'en']), 'fre')
  assert.equal(preferredAudioLanguage(['eng', 'fre'], ['', null, 'jpn']), 'eng')
  assert.equal(preferredAudioLanguage([], ['en']), '')
})

const keys = (key: string) => key

test('each episode state gets its own icon and tap, and only a finished episode offers removal', () => {
  const cases: Array<[FileDownloadState, string, string]> = [
    [{ kind: 'none' }, 'download', 'start'],
    [{ kind: 'waiting' }, 'clock', 'cancel'],
    [{ kind: 'preparing', percent: 10 }, 'x', 'cancel'],
    [{ kind: 'downloading', percent: 40 }, 'x', 'cancel'],
    [{ kind: 'done' }, 'check-circle', 'remove'],
    [{ kind: 'failed', reason: 'server' }, 'refresh-cw', 'start'],
  ]
  for (const [state, icon, action] of cases) {
    const control = fileControl(state)
    assert.equal(control.icon, icon, state.kind)
    assert.equal(control.action, action, state.kind)
  }
})

test('the bar under an episode icon shows only while its file moves, as a share of one', () => {
  assert.equal(fileControl({ kind: 'downloading', percent: 40 }).bar, 0.4)
  assert.equal(fileControl({ kind: 'preparing', percent: 25 }).bar, 0.25)
  assert.equal(fileControl({ kind: 'waiting' }).bar, null)
  assert.equal(fileControl({ kind: 'done' }).bar, null)
  assert.equal(fileControl({ kind: 'none' }).bar, null)
})

test('the spoken label of an episode names what a tap does and why the file waits or failed', () => {
  assert.equal(fileControlLabel(keys, { kind: 'none' }, ''), 'common.download')
  assert.equal(fileControlLabel(keys, { kind: 'waiting' }, ''), 'offline.cancelDownload, downloads.fileQueued')
  assert.equal(fileControlLabel(keys, { kind: 'waiting', reason: 'metered' }, 'Waiting for Wi-Fi'), 'offline.cancelDownload, Waiting for Wi-Fi')
  assert.equal(fileControlLabel(keys, { kind: 'downloading', percent: 40 }, ''), 'offline.cancelDownload, offline.downloading 40%')
  assert.equal(fileControlLabel(keys, { kind: 'done' }, ''), 'offline.downloaded, common.remove')
  assert.equal(fileControlLabel(keys, { kind: 'failed' }, ''), 'offline.retry')
  assert.equal(fileControlLabel(keys, { kind: 'failed', reason: 'server' }, 'Server error'), 'offline.retry, Server error')
})

const moving = (extra: Partial<ItemTransfer>): ItemTransfer => ({ done: 0, total: 1, percent: 0, phase: 'transferring', ...extra })

test('the page tile counts the finished files of the download and shows the transfer percent', () => {
  assert.deepEqual(transferLook(keys, 'downloading', moving({ done: 2, total: 5, percent: 47 })), { label: 'offline.downloading (2/5) 47%', bar: 0.47 })
})

test('a one-file download shows no count', () => {
  assert.deepEqual(transferLook(keys, 'downloading', moving({ percent: 30 })), { label: 'offline.downloading 30%', bar: 0.3 })
})

test('a queued download no worker has reached yet waits without a bar and keeps its count', () => {
  assert.deepEqual(transferLook(keys, 'queued', moving({ phase: null })), { label: 'downloads.fileQueued', bar: null })
  assert.deepEqual(transferLook(keys, 'queued', moving({ phase: null, done: 4, total: 10, percent: 40 })), { label: 'downloads.fileQueued (4/10)', bar: null })
})

test('a running download between two files still reads as downloading', () => {
  assert.deepEqual(transferLook(keys, 'downloading', moving({ phase: null, done: 3, total: 5, percent: 60 })), { label: 'offline.downloading (3/5) 60%', bar: 0.6 })
})

test('a one-file download in preparation shows the server figure, a longer one keeps the transfer percent', () => {
  const preparing: FileDownloadState = { kind: 'preparing', percent: 37 }
  assert.deepEqual(transferLook(keys, 'downloading', moving({ phase: 'preparing' }), preparing), { label: 'offline.preparing 37%', bar: 0.37 })
  assert.deepEqual(transferLook(keys, 'downloading', moving({ phase: 'preparing', done: 1, total: 4, percent: 25 }), preparing), { label: 'offline.preparing (1/4) 25%', bar: 0.25 })
})

const plainEpisode = { mediaId: 'show', mediaType: 'tv_series', title: 'Show', files: [{ mediaFileId: 'e2' }] }

test('retrying a failed episode keeps the chosen quality and audio and the episodes that failed beside it', () => {
  const stored = { ...plainEpisode, maxHeight: 720, audioLang: 'ger', audioKbps: 192, files: [{ mediaFileId: 'e2' }, { mediaFileId: 'e3' }], owner: 'scope', storageId: 'show' }
  assert.deepEqual(retryRequest(stored, plainEpisode, 'e2'), stored)
})

test('an episode no stored request lists starts from its own plain request', () => {
  assert.equal(retryRequest(undefined, plainEpisode, 'e2'), plainEpisode)
  assert.equal(retryRequest({ ...plainEpisode, files: [{ mediaFileId: 'e3' }] }, plainEpisode, 'e2'), plainEpisode)
  assert.equal(retryRequest({ mediaId: 'show' }, plainEpisode, 'e2'), plainEpisode)
})

const tileCases: Array<[DownloadedItem['status'] | undefined, boolean, TileTap, TileTap]> = [
  [undefined, false, 'start', 'options'],
  ['queued', false, 'cancel', 'cancel'],
  ['downloading', false, 'cancel', 'cancel'],
  ['error', false, 'start', 'options'],
  ['ready', false, 'start', 'options'],
  ['ready', true, 'remove', 'remove'],
]

const actionsOf = (status: DownloadedItem['status'] | undefined) => itemActions(status ? { status } : undefined, false)

test('the series tile hands every tap in every state to its picker and never cancels or removes the series itself', () => {
  for (const [status, done] of tileCases) assert.equal(tileTap('series', actionsOf(status), done), 'picker', `${status} ${done}`)
})

test('the film and album tiles cancel a running download, remove a finished one and start everything else', () => {
  for (const [status, done, plain, video] of tileCases) {
    assert.equal(tileTap('none', actionsOf(status), done), plain, `none ${status} ${done}`)
    assert.equal(tileTap('video', actionsOf(status), done), video, `video ${status} ${done}`)
  }
})

test('the Downloads tab row and the series picker cancel a running download, remove any other and retry one the engine can resume', () => {
  assert.deepEqual(itemActions(undefined, false), [])
  assert.deepEqual(itemActions({ status: 'downloading' }, false), ['cancel'])
  assert.deepEqual(itemActions({ status: 'queued' }, true), ['cancel', 'retry'])
  assert.deepEqual(itemActions({ status: 'ready' }, false), ['remove'])
  assert.deepEqual(itemActions({ status: 'error' }, true), ['retry', 'remove'])
})

const states: Array<[string, Pick<DownloadedItem, 'status' | 'reason'>, boolean, boolean, ItemAction[], TileTap]> = [
  ['queued', { status: 'queued' }, false, false, ['cancel'], 'cancel'],
  ['downloading', { status: 'downloading' }, false, false, ['cancel'], 'cancel'],
  ['waiting for a reason', { status: 'queued', reason: 'storage_full' }, true, false, ['cancel', 'retry'], 'cancel'],
  ['failed and retryable', { status: 'error', reason: 'server' }, true, false, ['retry', 'remove'], 'start'],
  ['failed and not retryable', { status: 'error', reason: 'server' }, false, false, ['remove'], 'start'],
  ['ready', { status: 'ready' }, false, true, ['remove'], 'remove'],
  ['partly ready', { status: 'ready' }, false, false, ['remove'], 'start'],
]

test('every download state has one answer, which the Downloads tab row and the series picker list and the page tile taps', () => {
  for (const [name, state, canRetry, done, actions, tap] of states) {
    const offered = itemActions(state, canRetry)
    assert.deepEqual(offered, actions, name)
    assert.equal(tileTap('none', offered, done), tap, name)
    assert.equal(tileTap('series', offered, done), 'picker', name)
  }
})

test('the page tile never cancels or removes where the Downloads tab row and the series picker would not', () => {
  for (const status of [undefined, 'queued', 'downloading', 'error', 'ready'] as const) {
    for (const canRetry of [false, true]) {
      for (const done of [false, true]) {
        const offered = itemActions(status ? { status } : undefined, canRetry)
        for (const picker of ['none', 'video'] as const) {
          const tap = tileTap(picker, offered, done)
          const label = `${picker} ${status} ${canRetry} ${done}`
          assert.equal(tap === 'cancel', offered.includes('cancel'), label)
          if (tap === 'remove') assert.ok(offered.includes('remove'), label)
        }
      }
    }
  }
})

test('the picker footer and the details line word one episode or track in the singular', () => {
  assert.equal(downloadEpisodesLabel(words, 1), 'offline.startDownloadCountOne')
  assert.equal(downloadEpisodesLabel(words, 4), 'offline.startDownloadCount:4')
  assert.equal(downloadEpisodesLabel(words, 0), 'offline.startDownloadCount:0')
  assert.equal(downloadDetails(words, item('p', 'playlist', { files: [file('t1'), missing('t2')] }), '8 MB'), 'downloads.typePlaylist, playlists.trackCountOne, 8 MB')
  assert.equal(downloadDetails(words, item('ds', 'documentary_series', { files: [file('e1')] }), '1.0 GB'), 'mediaType.documentarySeries, seriesDetail.episodesCountOne, 1.0 GB')
  for (const key of ['offline.startDownloadCountOne', 'seriesDetail.episodesCountOne', 'playlists.trackCountOne']) assert.notEqual(translate(key), key)
})
