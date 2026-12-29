// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for Continue watching, chapters, subtitles and extras on the phone

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const store = new Map<string, string>()
Object.assign(globalThis, { featureStore: store })

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../../durableStorage') {
      const source = 'export default {get:async(k)=>globalThis.featureStore.get(k)??null,set:async(k,v)=>{globalThis.featureStore.set(k,v)}}'
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})

const { afterLoad, hiddenBy, withoutHidden } = await import('./continueRemoval.ts')
const { playerChapters } = await import('./player/playerChapters.ts')
const { buildPartTimeline } = await import('../partTimeline.ts')
const { chapterIndexAt, nextChapterStart, previousChapterStart } = await import('../chapters.ts')
const { cueSourceFor, readCueText, renditionIndexOf, retryDelayMs } = await import('./player/subtitleSource.ts')
const { flushOffsets, keepOffset, pendingOffset } = await import('./player/subtitleOffsets.ts')
const { extraPlayerParams, extraTiles } = await import('./components/video/extraTiles.ts')
const { parseTitleExtras, trailerLink } = await import('../extras.ts')

test('a removed title stays out of every load that may have read the row before the server agreed', () => {
  const items = [{ media_id: 'film' }, { media_id: 'series' }]
  const removal = { mediaId: 'film', settledAt: null as number | null }
  assert.deepEqual(withoutHidden(items, hiddenBy([removal], 3)), [{ media_id: 'series' }], 'a load running while the call runs')
  removal.settledAt = 4
  assert.deepEqual(withoutHidden(items, hiddenBy([removal], 4)).map((item) => item.media_id), ['series'], 'a load issued before the confirmation')
  assert.equal(afterLoad([removal], 4).length, 1)
  assert.deepEqual(withoutHidden(items, hiddenBy([removal], 5)), items, 'a later load is the server word, played again elsewhere shows again')
  assert.equal(afterLoad([removal], 5).length, 0)
})

test('chapters of a film in parts run over one timeline, and the part boundary belongs to the second part', () => {
  const timeline = buildPartTimeline([{ id: 'p1', durationSeconds: 100 }, { id: 'p2', durationSeconds: 80 }])
  const chapters = playerChapters(timeline, 'p2', {
    p1: [{ start: 0, end: 60, title: 'Opening' }, { start: 60, end: 100, title: 'Middle' }],
    p2: [{ start: 0, end: 30, title: 'Return' }, { start: 30, end: 80, title: 'End' }],
  })
  assert.deepEqual(chapters.map((chapter) => [chapter.start, chapter.fileId, chapter.localStart]), [[0, 'p1', 0], [60, 'p1', 60], [100, 'p2', 0], [130, 'p2', 30]])
  assert.equal(chapterIndexAt(chapters, 99.9), 1)
  assert.equal(chapterIndexAt(chapters, 100), 2)
  assert.equal(nextChapterStart(chapters, 90), 100)
  assert.equal(nextChapterStart(chapters, 99.6), 130, 'half a second before a start counts as being there')
  assert.equal(previousChapterStart(chapters, 101), 60, 'within three seconds of a start, previous goes to the chapter before')
  assert.equal(previousChapterStart(chapters, 110), 100)
})

test('a single file, and a part whose chapters have not arrived, keep a usable list', () => {
  const single = buildPartTimeline([])
  assert.deepEqual(playerChapters(single, 'f', { f: [{ start: 0, end: 90, title: '' }] }), [], 'one chapter over the whole file is no chapter')
  const parts = buildPartTimeline([{ id: 'p1', durationSeconds: 100 }, { id: 'p2', durationSeconds: 80 }])
  assert.deepEqual(playerChapters(parts, 'p1', { p1: [{ start: 0, end: 50, title: 'A' }, { start: 50, end: 100, title: 'B' }] }).map((c) => c.start), [0, 50])
})

test('the overlay reads the whole track the session names for direct play and HLS, and a download from beside the file', () => {
  const subtitles = [
    { index: 0, language: 'en', title: 'English', forced: false, uri: 'https://s/api/stream/sid/s0/index.m3u8?token=t', cueUri: 'https://s/api/stream/sid/s0/track.vtt?token=t' },
    { index: 2, language: 'de', title: 'Deutsch', forced: false, uri: 'https://s/api/stream/subtitle?token=t&idx=2', cueUri: 'https://s/api/stream/subtitle?token=t&idx=2' },
    { index: 3, language: 'fr', title: 'Francais', forced: false, uri: 'https://s/api/stream/sid/s3/index.m3u8?token=t', cueUri: null },
  ]
  assert.equal(renditionIndexOf('burn:4'), null)
  assert.deepEqual(cueSourceFor({ local: false, subtitles, subtitlePaths: [] }, 'sub-0'), { kind: 'url', uri: subtitles[0].cueUri }, 'an HLS track never reads the segmented playlist')
  assert.deepEqual(cueSourceFor({ local: false, subtitles, subtitlePaths: [] }, 'sub-2'), { kind: 'url', uri: subtitles[1].cueUri })
  assert.equal(cueSourceFor({ local: false, subtitles, subtitlePaths: [] }, 'sub-3'), null, 'a track without a cue URL shows no cues')
  const local = [{ ...subtitles[0], index: 0, cueUri: null }, { ...subtitles[1], index: 1, cueUri: null }]
  assert.deepEqual(cueSourceFor({ local: true, subtitles: local, subtitlePaths: ['matinee/media/f.en.vtt', 'matinee/media/f.de.vtt'] }, 'sub-1'), { kind: 'document', path: 'matinee/media/f.de.vtt' })
  assert.equal(cueSourceFor({ local: false, subtitles, subtitlePaths: [] }, 'sub-7'), null)
})

test('only a 200 reaches the parser, a 503 is asked again after Retry-After, and every other answer is final', async () => {
  const run = async (answers: { status: number; retryAfter?: string | null; text?: string }[], signal = new AbortController().signal) => {
    const asked: string[] = []
    const waited: number[] = []
    const text = await readCueText({ kind: 'url', uri: 'https://s/track.vtt?token=t' }, {
      url: async (uri) => {
        asked.push(uri)
        const answer = answers[Math.min(asked.length - 1, answers.length - 1)]
        return { status: answer.status, retryAfter: answer.retryAfter ?? null, text: answer.text ?? '' }
      },
      document: async () => null,
      wait: async (ms) => { waited.push(ms) },
    }, signal)
    return { text, asked: asked.length, waited }
  }
  assert.deepEqual(await run([{ status: 503, retryAfter: '3' }, { status: 503, retryAfter: '5' }, { status: 200, text: 'WEBVTT' }]), { text: 'WEBVTT', asked: 3, waited: [3000, 5000] })
  assert.deepEqual(await run([{ status: 422, text: '{"error":"subtitle_conversion_failed"}' }]), { text: '', asked: 1, waited: [] }, 'a failed conversion is not retried and its body is no track')
  for (const status of [403, 404, 500]) assert.equal((await run([{ status, text: '{"error":"x"}' }])).text, '', `${status} shows no cues`)
  const busy = await run([{ status: 503, retryAfter: '3' }])
  assert.equal(busy.asked, 10, 'about ten tries, then no cues')
  assert.equal(busy.waited.length, 9)
  const closed = new AbortController()
  closed.abort()
  assert.equal((await run([{ status: 200, text: 'WEBVTT' }], closed.signal)).asked, 0, 'a closed player asks nothing')
  assert.equal(await readCueText({ kind: 'document', path: 'x' }, { url: async () => ({ status: 200, retryAfter: null, text: '' }), document: async () => null, wait: async () => {} }, closed.signal), '', 'a missing file reads as no cues')
})

test('Retry-After counts whole seconds, and a date or a missing header waits three seconds', () => {
  assert.equal(retryDelayMs('3'), 3000)
  assert.equal(retryDelayMs(' 7 '), 7000)
  assert.equal(retryDelayMs(null), 3000)
  assert.equal(retryDelayMs('Wed, 21 Oct 2026 07:28:00 GMT'), 3000)
  assert.equal(retryDelayMs('0'), 3000)
  assert.equal(retryDelayMs('600'), 30_000, 'one long answer does not freeze the overlay for ten minutes')
})

test('an offset changed offline waits per account and file, and the server takes it later', async () => {
  await keepOffset('anna', 'f1', -750)
  await keepOffset('ben', 'f1', 500)
  assert.equal(await pendingOffset('anna', 'f1'), -750)
  const saved: string[] = []
  await flushOffsets('anna', async (fileId, ms) => { saved.push(`${fileId}:${ms}`) }, () => false)
  assert.deepEqual(saved, ['f1:-750'])
  assert.equal(await pendingOffset('anna', 'f1'), undefined)
  assert.equal(await pendingOffset('ben', 'f1'), 500, 'another account keeps its own')
  await flushOffsets('ben', async () => { throw new Error('offline') }, () => false)
  assert.equal(await pendingOffset('ben', 'f1'), 500, 'a failed save keeps the value')
  await flushOffsets('ben', async () => { throw Object.assign(new Error('gone'), { status: 404 }) }, () => true)
  assert.equal(await pendingOffset('ben', 'f1'), undefined, 'a file the account cannot see is dropped')
})

test('an extra opens without film, series or parts, and the TMDB trailer is the last tile', () => {
  const extra = { id: 'x1', extraType: 'trailer' as const, title: '' }
  assert.deepEqual(extraPlayerParams(extra, 'Trailer'), { mediaFileId: 'x1', title: 'Trailer', extra: true })
  const tiles = extraTiles({ trailerUrl: 'https://www.youtube.com/watch?v=a', trailerInAppOnly: false, extras: [extra, { id: 'x2', extraType: 'featurette', title: 'Making of' }] })
  assert.deepEqual(tiles.map((tile) => (tile.kind === 'extra' ? tile.extra.id : tile.kind)), ['x1', 'x2', 'trailer'])
  assert.deepEqual(extraTiles({ trailerUrl: null, trailerInAppOnly: false, extras: [] }), [], 'nothing to show hides the rail')
})

test('in Kids mode the phone keeps the trailer tile for its own player and the TV, which could only show a code, drops it', () => {
  const kids = { trailerUrl: 'https://www.youtube.com/watch?v=a', trailerInAppOnly: true, extras: [] }
  assert.deepEqual(extraTiles(kids), [{ kind: 'trailer', url: kids.trailerUrl }])
  assert.deepEqual(extraTiles(kids, false), [])
  assert.equal(extraTiles({ ...kids, trailerInAppOnly: false }, false).length, 1, 'outside Kids mode the TV shows the code')
})

test('only an https link to YouTube or Vimeo becomes the trailer tile, and a still must be a server path', () => {
  assert.equal(trailerLink('https://www.youtube.com/watch?v=a'), 'https://www.youtube.com/watch?v=a')
  assert.equal(trailerLink('http://www.youtube.com/watch?v=a'), null)
  assert.equal(trailerLink('https://youtube.example.com/watch?v=a'), null)
  const parsed = parseTitleExtras({ extras: [{ id: 'x', extra_type: 'blooper', title: '', still_url: '/api/extras/x/still?v=1' }, { id: 'y', extra_type: 'trailer', still_url: 'https://elsewhere/y.jpg' }] })
  assert.deepEqual(parsed.extras.map((extra) => [extra.extraType, extra.stillUrl]), [['other', '/api/extras/x/still?v=1'], ['trailer', undefined]])
})

test('the player asks for no resume, next episode, markers or seek previews for an extra', async () => {
  const { readFileSync } = await import('node:fs')
  const player = readFileSync(new URL('./screens/PlayerScreen.tsx', import.meta.url), 'utf8')
  assert.match(player, /local\?\.fileId === fileId \|\| extra \? Promise\.resolve\(null\)/)
  assert.match(player, /if \(onlineRef\.current && !extra\) \{\n\s+if \(!filmMediaId\)/)
  assert.match(player, /const source = extra \? null : trickplaySource/)
})
