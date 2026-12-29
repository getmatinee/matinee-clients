// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Plays a film split into parts as one title, from the Play button through the seek bar to the part handover, and lays out the detail page around Play

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
mock('../src/connectivity.ts', { onServerRecovered: () => () => {}, isServerOnline: () => true })
const savedOffsets = []

const film = {
  id: 'film', title: 'Film', media_type: 'movie', backdrop_url: 'film.jpg', library_id: 'movies', genres: [{ id: 'g', name: 'Drama' }],
  overview: 'A long story.',
  files: [{ id: 'part1', duration_seconds: 3000 }, { id: 'part2', duration_seconds: 2000 }],
}
const parts = [{ id: 'part1', durationSeconds: 3000, title: undefined }, { id: 'part2', durationSeconds: 2000, title: undefined }]
// What the server answers for the next file of a film, which carries the part and no episode
const partAnswer = {
  media_file_id: 'part2', media_id: 'film', episode_id: '', series_media_id: '',
  season_number: 0, episode_number: 0, part_number: 2, part_count: 2, title: null,
}
const stored = { part2: { media_file_id: 'part2', current_time_seconds: 1200, watched: false } }
let calls, seeks, reports, exits, states, autoplayNext
let chaptersOf = {}
let publishTrickplay = null

test.mock.module('react-native', { exports: {
  View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', Image: 'Image', ActivityIndicator: 'Loading', TVFocusGuideView: 'Guide',
  StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  useWindowDimensions: () => ({ width: 960, height: 540 }),
  BackHandler: { addEventListener: () => ({ remove() {} }) },
  Platform: { OS: 'android' }, TVEventControl: {},
  TVEventHandler: { addListener: () => ({ remove() {} }) },
} })
test.mock.module('react-native-video', { exports: { default: ({ ref, ...props }) => {
  React.useImperativeHandle(ref, () => ({ seek: (seconds) => seeks.push(seconds) }))
  return React.createElement('Video', props)
} } })
test.mock.module('expo-linear-gradient', { exports: { LinearGradient: 'Gradient' } })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/api.ts', {
  assetUrl: (path) => path,
  getMediaDetail: async (id) => { calls.push(['detail', id]); return film },
  getMediaPlaybackState: async () => states,
  setWatched: async () => {}, getUserListsFor: async () => [],
  getUserPreferences: async () => ({ autoplay_next: autoplayNext, autoplay_countdown_seconds: 10, auto_skip_intro: false }),
  getAccount: async () => ({ kids_mode_active: false }),
  getMediaFileTracks: async (id) => ({ audioTracks: [], subtitleTracks: [], defaults: {}, chapters: chaptersOf[id] ?? [] }),
  getResume: async (id) => { calls.push(['resume', id]); return stored[id] ?? null },
  getPrevEpisode: async (id) => { calls.push(['prev', id]); return null },
  getNextEpisode: async (id) => { calls.push(['next', id]); return id === 'part1' ? partAnswer : null },
  getPlaybackMarkers: async (id) => { calls.push(['markers', id]); return null },
  getTrickplayManifest: async () => null, currentConnection: () => ({ baseUrl: 'https://server.example' }),
  saveSubtitleOffset: async (id, offset) => { savedOffsets.push([id, offset]); return offset },
  setSeriesTrackPrefs: async () => {}, setUserPreferences: async () => {},
  startStream: async (id) => {
    calls.push(['stream', id])
    return { sessionId: id, url: `http://fixture/${id}?token=stream-${id}`, hls: true, subtitles: [] }
  },
  stopStream() {},
})
mock('../src/usePlaybackReporting.ts', { usePlaybackReporting: ({ fileId }) => ({
  report: (seconds, opts) => reports.push([fileId, seconds, Boolean(opts?.ended)]),
}) })
mock('../src/trickplayPolling.ts', { pollTrickplay: (_fetch, onReady) => {
  publishTrickplay = onReady
  return () => {}
} })
mock('../src/i18n.ts', {
  t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
  getLanguageTag: () => 'en-US', timeFormatOptions: () => ({}), formatEndsAt: () => 'later',
})
mock('../src/layout.ts', { pagePadding: 24, safeMarginY: 27, textColumnShare: 0.55 })
mock('../src/components/MetaRow.tsx', {
  MetaRow: 'Meta', MetaText: 'MetaText', MetaPair: 'MetaPair', GenreLinks: 'Genres', RatingBadge: 'Rating', CertificationBadge: 'Certification',
})
mock('../src/components/Skeleton.tsx', { SkeletonDetail: 'Skeleton' })
mock('../src/components/ExtrasRail.tsx', { default: 'Extras', useTrailerDialog: () => ({ open() {}, dialog: null, refocus: false }) })
mockMotion(test)
for (const [component, host] of [
  ['FocusButton', 'Button'], ['FocusRow', 'Row'], ['ErrorView', 'Error'], ['Txt', 'Text'], ['OverviewBlock', 'Overview'],
  ['CastRail', 'Cast'], ['RelatedRail', 'Related'], ['player/SeekBar', 'SeekBar'], ['player/TransportBar', 'Transport'],
  ['player/TrackMenu', 'TrackMenu'], ['player/SkipButton', 'Skip'], ['player/UpNextCard', 'UpNext'], ['NowPlayingChip', 'NowPlaying'],
  ['player/ChapterMenu', 'Chapters'], ['Notice', 'Notice'], ['ListMenu', 'ListMenu'],
]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}

const { default: DetailScreen } = await import('../src/screens/DetailScreen.tsx')
const { default: PlayerScreen } = await import('../src/screens/PlayerScreen.tsx')
const { clearScreenCaches } = await import('../src/screenCache.ts')

const textOf = (node) => [].concat(node.props.children).join('')
const streams = () => calls.filter(([kind]) => kind === 'stream').map(([, id]) => id)

async function play(t, props, { autoplay = true } = {}) {
  calls = []; seeks = []; reports = []; exits = 0; autoplayNext = autoplay
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 })
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(PlayerScreen, { title: 'Film', onExit() { exits++ }, ...props })))
  t.after(async () => { await act(async () => tree.unmount()) })
  const video = () => one(tree.container, 'Video')
  return {
    tree,
    load: (duration) => act(async () => video().props.onLoad({ duration, currentTime: 0, audioTracks: [], textTracks: [] })),
    progress: (seconds) => act(async () => video().props.onProgress({ currentTime: seconds })),
    end: () => act(async () => video().props.onEnd()),
    commit: (seconds) => act(async () => one(tree.container, 'SeekBar').props.onCommit(seconds)),
    seekBar: () => one(tree.container, 'SeekBar').props,
    title: () => textOf(one(tree.container, (node) => node.type === 'Text' && node.props.variant === 'title')),
    upNext: () => all(tree.container, 'UpNext').length > 0,
  }
}

for (const autoplay of [true, false]) {
  test(`the end of a part starts the next at zero without a countdown, with autoplay ${autoplay ? 'on' : 'off'}`, async (t) => {
    const player = await play(t, { mediaFileId: 'part1', filmMediaId: 'film', parts }, { autoplay })
    await player.load(3000)
    await player.progress(2995)
    assert.equal(player.upNext(), false)
    await player.end()
    assert.deepEqual(streams(), ['part1', 'part2'])
    assert.ok(reports.some((entry) => entry.join() === ['part1', 3000, true].join()), 'the finished part is reported as ended')
    await player.load(2000)
    assert.deepEqual(seeks, [], 'the stored position of the next part is not where the handover lands')
    assert.equal(player.upNext(), false)
    assert.equal(player.title(), 'Film')
    assert.equal(exits, 0)
    await player.progress(30)
    assert.deepEqual(reports.at(-1), ['part2', 30, false])
    assert.deepEqual(calls.filter(([kind]) => kind === 'next' || kind === 'prev'), [])
  })
}

test('the seek bar runs over the whole film while the part reports its own position', async (t) => {
  const player = await play(t, { mediaFileId: 'part2', filmMediaId: 'film', parts })
  await player.load(2000)
  await player.progress(600)
  assert.equal(player.seekBar().position, 3600)
  assert.equal(player.seekBar().duration, 5000)
  assert.deepEqual(reports.at(-1), ['part2', 600, false])
})

test('a seek across the end of a part opens the other part at the matching position', async (t) => {
  const player = await play(t, { mediaFileId: 'part1', filmMediaId: 'film', parts })
  await player.load(3000)
  await player.progress(2900)
  await player.commit(3100)
  assert.deepEqual(streams(), ['part1', 'part2'])
  await player.load(2000)
  assert.deepEqual(seeks, [100])
  await player.progress(100)
  await player.commit(1000)
  assert.deepEqual(streams(), ['part1', 'part2', 'part1'])
  await player.load(3000)
  assert.deepEqual(seeks, [100, 1000])
})

test('until the first frame the player covers the screen with the blurred backdrop and a spinner, names the title once in the top bar, then fades to the picture', async (t) => {
  const player = await play(t, { mediaFileId: 'part1', filmMediaId: 'film', parts, artwork: 'film.jpg' })
  const cover = () => all(player.tree.container, 'Fade')
  const titles = () => all(player.tree.container, 'Text').filter((node) => textOf(node) === 'Film')
  assert.equal(cover().length, 1)
  assert.deepEqual([one(cover()[0], 'Image').props.source.uri, one(cover()[0], 'Image').props.blurRadius > 0], ['film.jpg', true])
  assert.equal(all(cover()[0], 'Loading').length, 1)
  assert.ok(all(cover()[0], 'Text').some((node) => textOf(node) === 'tv.playerPreparing'))
  assert.deepEqual(titles().map((node) => node.props.variant), ['title'], 'the title stands in the top bar and nowhere on the cover')
  assert.equal(all(player.tree.container, 'Loading').length, 1, 'the buffering spinner waits for the picture')
  await act(async () => one(player.tree.container, 'Video').props.onReadyForDisplay())
  assert.equal(cover().length, 0)
  assert.equal(titles().length, 1)
  await player.end()
  assert.equal(cover().length, 0, 'the next part of the same film keeps the picture uncovered')
})

test('a film opened without its parts looks them up and still hands over', async (t) => {
  const player = await play(t, { mediaFileId: 'part1', filmMediaId: 'film' })
  assert.deepEqual(calls.filter(([kind]) => kind === 'detail'), [['detail', 'film']])
  await player.load(3000)
  assert.equal(player.seekBar().duration, 5000)
  await player.end()
  assert.deepEqual(streams(), ['part1', 'part2'])
})

async function detail(t, playbackStates) {
  states = playbackStates; calls = []
  const played = []
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(DetailScreen, {
    mediaId: 'film', onBack() {}, onOpenPerson() {}, onOpenMedia() {}, onOpenGenre: async () => {}, onPlay: (...args) => played.push(args),
  })))
  await act(async () => {})
  t.after(async () => { await act(async () => tree.unmount()); clearScreenCaches() })
  return {
    played,
    tree,
    button: (label) => all(tree.container, (node) => node.type === 'Button' && node.props.label === label),
    texts: () => all(tree.container, (node) => node.type === 'MetaText' || node.type === 'Text').map(textOf),
  }
}

test('a film whose first part is watched resumes the second part', async (t) => {
  const screen = await detail(t, [{ media_file_id: 'part1', watched: true, progress_percent: 100, current_time_seconds: 3000 }])
  const [resume] = screen.button('detailCommon.resume')
  assert.ok(resume, 'the film is half watched, so it reads Resume')
  await act(async () => resume.props.onPress())
  assert.deepEqual(screen.played, [['part2', 'Film', parts, 'film.jpg']])
  assert.equal(screen.button('watched.markWatched').length, 1, 'one watched part leaves the film unwatched')
  assert.ok(screen.texts().includes('detailCommon.minutes {"count":83}'))
  assert.ok(screen.texts().includes('detailCommon.remaining {"minutes":33}'))
})

test('Play comes first with the watched toggle and the watchlist button beside it, no Back, the overview above them and the genres on the facts line', async (t) => {
  const screen = await detail(t, [])
  const row = one(screen.tree.container, (node) => node.type === 'Row' && all(node, 'Button').length > 0)
  assert.deepEqual(all(row, 'Button').map((button) => button.props.label), ['common.play', 'watched.markWatched', 'addToList.add'])
  assert.equal(all(screen.tree.container, (node) => node.type === 'Button' && node.props.label === 'common.back').length, 0)
  const block = row.parent.children
  assert.ok(block.indexOf(one(screen.tree.container, 'Overview')) < block.indexOf(row))
  assert.equal(all(one(screen.tree.container, 'Meta'), 'Genres').length, 1)
  assert.equal(one(screen.tree.container, 'Overview').props.lines, 3)
  assert.equal(all(row, 'Cast').length + all(row, 'Related').length, 0)
})

test('the first screen fills the window short of the peeking rails, and the backdrop dims while a rail holds the focus', async (t) => {
  const screen = await detail(t, [])
  const first = one(screen.tree.container, (node) => node.type === 'Row' && all(node, 'NowPlaying').length === 1).parent
  assert.equal(first.props.style[1].minHeight, 540 - 236)
  const column = one(screen.tree.container, (node) => node.type === 'Text' && node.props.variant === 'hero').parent
  assert.equal(column.props.style.maxWidth, Math.round(960 * 0.55), 'the text column stops where the side scrim still darkens the art')
  const backdrop = () => one(screen.tree.container, 'Fade')
  assert.deepEqual([backdrop().props.visible, backdrop().props.floor], [true, 0.35])
  assert.deepEqual([one(screen.tree.container, 'Cast').parent.props.scrollSnapAlign, one(screen.tree.container, 'Related').parent.props.scrollSnapAlign], ['end', 'end'])
  const page = one(screen.tree.container, 'ScrollView')
  assert.deepEqual([page.props.snapToAlignment, page.props.snapToItemPadding], ['item', 27], 'a focused rail ends inside the bottom safe margin, captions included')
  await act(async () => one(screen.tree.container, 'Related').props.onItemFocus())
  assert.equal(backdrop().props.visible, false)
  await act(async () => screen.button('common.play')[0].props.onFocus())
  assert.equal(backdrop().props.visible, true)
})

const chapter = (start, end, title = '') => ({ start, end, title })

test('the chapters of every part sit on the one seek bar, moved by the runtime of the parts before them', async (t) => {
  chaptersOf = { part1: [chapter(0, 1500, 'Opening'), chapter(1500, 3000)], part2: [chapter(0, 500, 'Chase'), chapter(500, 2000, 'Finale')] }
  t.after(() => { chaptersOf = {} })
  const player = await play(t, { mediaFileId: 'part1', filmMediaId: 'film', parts })
  await player.load(3000)
  await act(async () => {})
  assert.deepEqual(player.seekBar().chapterStarts, [0, 1500, 3000, 3500])
  assert.equal(player.seekBar().chapterAt(1600), 'player.chapterNumber {"number":2}', 'an unnamed chapter is numbered')
  assert.equal(player.seekBar().chapterAt(3600), 'Finale')
  assert.equal(typeof one(player.tree.container, 'Transport').props.onOpenChapters, 'function')
})

test('a file with a single chapter shows no chapter marks and no chapter button', async (t) => {
  chaptersOf = { solo: [chapter(0, 100, 'Everything')] }
  t.after(() => { chaptersOf = {} })
  const player = await play(t, { mediaFileId: 'solo' })
  await player.load(100)
  assert.deepEqual(player.seekBar().chapterStarts, [])
  assert.equal(one(player.tree.container, 'Transport').props.onOpenChapters, undefined)
})

test('picking a chapter of the other part opens that part at the chapter start and names the chapter', async (t) => {
  chaptersOf = { part1: [chapter(0, 1500, 'Opening'), chapter(1500, 3000)], part2: [chapter(0, 500, 'Chase'), chapter(500, 2000, 'Finale')] }
  t.after(() => { chaptersOf = {} })
  const player = await play(t, { mediaFileId: 'part1', filmMediaId: 'film', parts })
  await player.load(3000)
  await player.progress(1600)
  await act(async () => one(player.tree.container, 'Transport').props.onOpenChapters())
  const sheet = one(player.tree.container, 'Chapters').props
  assert.equal(sheet.current, 1, 'the chapter playing now is the one the list starts on')
  assert.equal(sheet.nameOf(3), 'Finale')
  await act(async () => sheet.onSelect(sheet.chapters[3], 3))
  assert.equal(all(player.tree.container, 'Chapters').length, 0)
  assert.deepEqual(streams(), ['part1', 'part2'])
  await player.load(2000)
  assert.deepEqual(seeks, [500])
  assert.equal(one(player.tree.container, 'Notice').props.message, 'Finale')
})

test('a chapter frame is cut from the playing part at the chapter start plus up to ten seconds, and other parts keep a plain frame', async (t) => {
  chaptersOf = { part1: [chapter(0, 1500, 'Opening'), chapter(1500, 1506)], part2: [chapter(0, 500, 'Chase')] }
  t.after(() => { chaptersOf = {} })
  const player = await play(t, { mediaFileId: 'part1', filmMediaId: 'film', parts })
  await player.load(3000)
  await act(async () => publishTrickplay({ interval: 1, count: 4000, width: 160, height: 90, columns: 10, rows: 10, url_template: '/api/trickplay/part1/{index}.jpg' }))
  await act(async () => one(player.tree.container, 'Transport').props.onOpenChapters())
  const sheet = one(player.tree.container, 'Chapters').props
  const frame = (index) => sheet.frameFor(sheet.chapters[index])
  assert.deepEqual([frame(0).column, frame(0).row], [0, 1], 'the opening shows its frame ten seconds in')
  assert.deepEqual([frame(1).column, frame(1).row], [3, 0], 'a six second chapter shows its middle')
  assert.ok(frame(1).src.endsWith('/16.jpg?token=stream-part1'))
  assert.equal(frame(2), null)
})

test('an extra plays from the start with no resume, no markers and no next or previous episode, and its end leaves the player', async (t) => {
  const player = await play(t, { mediaFileId: 'extra-1', extra: true })
  await player.load(142)
  assert.deepEqual(calls, [['stream', 'extra-1']])
  await player.end()
  assert.equal(exits, 1)
  assert.deepEqual(calls.filter(([kind]) => kind !== 'stream'), [])
})

test('the watchlist button opens the sheet for this title, and closing it hands the focus back to the button', async (t) => {
  const screen = await detail(t, [])
  const button = () => screen.button('addToList.add')[0]
  assert.equal(all(screen.tree.container, 'ListMenu').length, 0)
  assert.equal(button().props.hasTVPreferredFocus, false)
  await act(async () => button().props.onPress())
  const sheet = one(screen.tree.container, 'ListMenu')
  assert.equal(sheet.props.mediaId, 'film')
  await act(async () => sheet.props.onClose())
  assert.equal(all(screen.tree.container, 'ListMenu').length, 0)
  assert.equal(button().props.hasTVPreferredFocus, true)
})
