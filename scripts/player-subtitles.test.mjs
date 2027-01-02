// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Exercises subtitle selection and episode transitions through the TV player

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/connectivity.ts', { isServerOnline: () => true })
const savedOffsets = []
let starts, stops, seeks, preferences, reporting, pendingStart, pendingTracks, pendingNext, markers, exits, damagedAt
let sendKey = () => {}
const tracks = (fileId) => ({
  audioTracks: [{ track_index: 1, language: 'eng', default_track: true }, { track_index: 2, language: 'ger' }],
  subtitleTracks: [
    { track_index: fileId === 'first' ? 3 : 7, language: 'ger', forced_track: true, playable: true, burn_in: true },
    { track_index: 4, language: 'eng', title: 'English', playable: true },
    { track_index: 5, language: 'eng', title: 'English', forced_track: true, playable: true },
    { track_index: 9, language: 'ger', playable: false, burn_in: true },
  ],
  defaults: { audioLanguage: 'eng', subtitleLanguage: 'ger', subtitleForced: true }, seriesMediaId: 'series',
  subtitleOffsetMs: fileId === 'first' ? 1500 : 0,
})
const started = (fileId, options, id) => ({
  sessionId: id, damagedAtSeconds: damagedAt, attemptId: options.previousAttemptId ?? id, url: `http://fixture/${fileId}/${id}`, hls: true, sourceHeight: 1080,
  subtitles: [
    { index: 1, language: 'eng', title: 'English', forced: false, cueUri: `http://fixture/${id}/s1/track.vtt` },
    { index: 2, language: 'eng', title: 'English', forced: true, cueUri: `http://fixture/${id}/s2/track.vtt` },
  ],
})
const fetched = []
globalThis.fetch = async (uri) => {
  fetched.push(uri)
  return { status: 200, headers: { get: () => null }, text: async () => 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello\n' }
}
test.mock.module('react-native', { exports: {
  View: 'View', ActivityIndicator: 'Loading', Image: { prefetch: async () => {} },
  StyleSheet: { create: (styles) => styles }, TVEventHandler: { addListener: (listener) => { sendKey = listener; return { remove() {} } } },
  useWindowDimensions: () => ({ width: 960, height: 540 }),
} })
test.mock.module('react-native-video', { exports: { default: ({ ref, ...props }) => {
  React.useImperativeHandle(ref, () => ({ seek: (time) => seeks.push(time) }))
  return React.createElement('Video', props)
} } })
test.mock.module('expo-linear-gradient', { exports: { LinearGradient: 'Gradient' } })
mock('../src/api.ts', {
  assetUrl: () => undefined,
  getUserPreferences: async () => ({
    autoplay_next: true, autoplay_countdown_seconds: 10, auto_skip_intro: false,
    subtitle_size: 'large', subtitle_color: 'yellow', subtitle_background: 'from_a_newer_server',
  }),
  getAccount: async () => ({}),
  getMediaFileTracks: (fileId) => pendingTracks ? pendingTracks(fileId) : Promise.resolve(tracks(fileId)),
  getResume: async () => ({ current_time_seconds: 2 }), getMediaDetail: async () => null,
  getPrevEpisode: async (fileId) => fileId === 'first' ? { media_file_id: 'previous', title: 'Previous' } : null,
  getNextEpisode: async (fileId) => pendingNext ? pendingNext(fileId) : fileId === 'first' ? { media_file_id: 'second', series_media_id: 'series', title: 'Second' } : null,
  getPlaybackMarkers: async () => markers,
  getTrickplayManifest: async () => null, currentConnection: () => ({ baseUrl: 'https://server.example' }),
  saveSubtitleOffset: async (id, offset) => { savedOffsets.push([id, offset]); return offset },
  setSeriesTrackPrefs: async (id, patch) => { preferences.push({ id, ...patch }) },
  setUserPreferences: async () => {},
  startStream: async (fileId, options) => {
    const stream = started(fileId, options, `s${starts.length + 1}`)
    starts.push({ fileId, options, stream })
    if (pendingStart) return pendingStart(stream)
    return stream
  },
  stopStream: (id) => { if (id) stops.push(id) },
})
mock('../src/usePlaybackReporting.ts', { usePlaybackReporting: (options) => {
  reporting = options
  return { report() {} }
} })
mock('../src/trickplayPolling.ts', { pollTrickplay: () => () => {} })
mock('../src/i18n.ts', { t: (key, values) => (key === 'player.fileDamaged' ? `${key} ${values.time}` : key), getLanguageTag: () => 'en-US', timeFormatOptions: () => ({}) })
mock('../src/theme.ts', { colors: {}, gradients: {}, motion: {}, radius: {}, space: { sm: 8, lg: 16 }, textStyles: { caption: { lineHeight: 20 } } })
mock('../src/layout.ts', { pagePadding: 24, safeMarginY: 27 })
mockMotion(test)
mock('../src/hooks/useBackHandler.ts', { useBackHandler() {} })
mock('../src/hooks/useScrubFocus.ts', { useScrubFocus: ({ onActivity }) => ({
  preferSeekBar: false, scrubbingRef: { current: false }, requestSeekBar() {},
  onGhostChange() { onActivity() },
}) })
for (const [component, host] of [['FocusButton', 'Button'], ['Txt', 'Text'], ['player/SeekBar', 'SeekBar'], ['player/TransportBar', 'Transport'], ['player/TrackMenu', 'Menu'], ['player/SkipButton', 'Skip'], ['player/UpNextCard', 'UpNext'], ['player/ChapterMenu', 'Chapters'], ['Notice', 'Notice'], ['player/SubtitleOverlay', 'Overlay']]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
const { default: PlayerScreen } = await import('../src/screens/PlayerScreen.tsx')

async function mount(t, configure = () => {}) {
  starts = []; stops = []; seeks = []; preferences = []; pendingStart = null; pendingTracks = null; pendingNext = null; markers = null; exits = 0; damagedAt = null
  configure()
  const root = createRoot()
  await act(async () => root.render(React.createElement(PlayerScreen, { mediaFileId: 'first', title: 'First', onExit() { exits++ } })))
  t.after(async () => { await act(async () => root.unmount()) })
  return root
}
async function loaded(root) {
  await act(async () => one(root.container, 'Video').props.onLoad({ duration: 100, currentTime: 0,
    audioTracks: [{ index: 0, language: 'eng', selected: true }, { index: 1, language: 'ger' }],
    textTracks: [{ index: 0, language: 'eng', title: 'English' }, { index: 1, language: 'eng', title: 'English' }],
  }))
}
async function menu(root) {
  await act(async () => one(root.container, 'Transport').props.onOpenSettings())
  return one(root.container, 'Menu').props
}

test('bitmap defaults, text, Off, audio and quality survive paused restarts and recovery', async (t) => {
  const root = await mount(t)
  assert.equal(starts[0].options.subtitleTrackIndex, 3)
  assert.equal(starts[0].options.previousAttemptId, undefined)
  await loaded(root)
  assert.equal(one(root.container, 'Video').props.selectedTextTrack.type, 'disabled')
  let options = await menu(root)
  assert.equal(options.selectedTextKey, 'burn:3')
  assert.deepEqual(options.textOptions.map((option) => option.key), ['sub-1', 'sub-2', 'burn:3'])
  await act(async () => options.onSelectAudio('audio-1'))
  await act(async () => one(root.container, 'Video').props.onProgress({ currentTime: 42 }))
  await act(async () => one(root.container, 'Transport').props.onPlayPause())
  options = await menu(root)
  await act(async () => options.onSelectText('sub-2'))
  assert.equal(starts.at(-1).options.subtitleTrackIndex, undefined)
  assert.equal(starts.at(-1).options.audioTrackIndex, 2)
  assert.equal(starts.at(-1).options.previousAttemptId, starts[0].stream.attemptId)
  await loaded(root)
  assert.equal(seeks.at(-1), 42)
  assert.equal(one(root.container, 'Video').props.paused, true)
  assert.equal(one(root.container, 'Video').props.selectedTextTrack.type, 'disabled', 'the player draws text subtitles itself')
  assert.equal(fetched.at(-1), starts.at(-1).stream.subtitles[1].cueUri)
  assert.deepEqual(preferences.at(-1), { id: 'series', subtitle_language: 'eng', subtitle_forced: true })
  options = await menu(root)
  await act(async () => options.onSelectQuality('720p'))
  await loaded(root)
  assert.equal(starts.at(-1).options.quality, '720p')
  assert.equal(starts.at(-1).options.previousAttemptId, starts[0].stream.attemptId)
  assert.equal(fetched.at(-1), starts.at(-1).stream.subtitles[1].cueUri, 'a new session reads the same track from its own URL')
  options = await menu(root)
  await act(async () => options.onSelectText('burn:3'))
  await loaded(root)
  const beforeRecovery = starts.length
  await act(async () => reporting.restoreStream())
  assert.equal(starts.length, beforeRecovery + 1)
  assert.equal(starts.at(-1).options.subtitleTrackIndex, 3)
  assert.equal(starts.at(-1).options.audioTrackIndex, 2)
  assert.equal(starts.at(-1).options.previousAttemptId, starts[0].stream.attemptId)
  await loaded(root)
  options = await menu(root)
  await act(async () => options.onSelectAudio('audio-0'))
  options = await menu(root)
  await act(async () => options.onSelectText(''))
  assert.equal(starts.at(-1).options.audioTrackIndex, undefined)
  assert.equal(starts.at(-1).options.subtitleTrackIndex, undefined)
  await loaded(root)
  assert.equal(one(root.container, 'Video').props.selectedTextTrack.type, 'disabled')
  await act(async () => one(root.container, 'Transport').props.onNext())
  assert.equal(starts.at(-1).options.subtitleTrackIndex, undefined)
  assert.equal(starts.at(-1).options.previousAttemptId, undefined)
})

test('the next file resolves the language and forced choice to its own bitmap index', async (t) => {
  const root = await mount(t)
  await loaded(root)
  await act(async () => one(root.container, 'Transport').props.onNext())
  assert.equal(starts.at(-1).fileId, 'second')
  assert.equal(starts.at(-1).options.subtitleTrackIndex, 7)
  await loaded(root)
  assert.equal((await menu(root)).selectedTextKey, 'burn:7')
})

test('late sessions are released without replacing another episode', async (t) => {
  const root = await mount(t)
  await loaded(root)
  const next = one(root.container, 'Transport').props.onNext
  let finish
  pendingStart = (stream) => new Promise((resolve) => { finish = () => resolve(stream) })
  const options = await menu(root)
  await act(async () => options.onSelectQuality('720p'))
  const staleId = starts.at(-1).stream.sessionId
  pendingStart = null
  await act(async () => next())
  await act(async () => finish())
  assert.match(one(root.container, 'Video').props.source.uri, /\/second\//)
  assert.ok(stops.includes(staleId))
})

test('retry loads missing track metadata before opening the default burn-in session', async (t) => {
  const root = await mount(t, () => { pendingTracks = async () => { throw new Error('offline') } })
  assert.equal(starts.length, 0)
  pendingTracks = null
  await act(async () => one(root.container, { label: 'common.retry' }).props.onPress())
  assert.equal(starts[0].options.subtitleTrackIndex, 3)
})

test('an administratively disabled bitmap is neither requested nor offered', async (t) => {
  const root = await mount(t, () => { pendingTracks = async (fileId) => {
    const result = tracks(fileId)
    for (const track of result.subtitleTracks) if (track.burn_in) track.playable = false
    return result
  } })
  assert.equal(starts[0].options.subtitleTrackIndex, undefined)
  await loaded(root)
  const options = await menu(root)
  assert.equal(options.selectedTextKey, '')
  assert.ok(options.textOptions.every((option) => option.burnSubtitleIndex == null))
})

test('autoplay uses the resolved next episode through a temporary lookup outage', async (t) => {
  const root = await mount(t)
  await loaded(root)
  pendingNext = async () => { throw new Error('offline') }
  await act(async () => one(root.container, 'Video').props.onEnd())
  assert.equal(starts.at(-1).fileId, 'second')
  assert.equal(exits, 0)
})

// Finishing an episode opens the next from its start, while asking for one resumes it like the series screen
for (const tc of [
  { action: 'onEnd', file: 'second', seeks: [2] },
  { action: 'onNext', file: 'second', seeks: [2, 2] },
  { action: 'onPrev', file: 'previous', seeks: [2, 2] },
]) {
  test(`${tc.action} opens ${tc.file} with seeks ${JSON.stringify(tc.seeks)}`, async (t) => {
    const root = await mount(t)
    await loaded(root)
    assert.deepEqual(seeks, [2])
    const component = tc.action === 'onEnd' ? 'Video' : 'Transport'
    await act(async () => one(root.container, component).props[tc.action]())
    assert.equal(starts.at(-1).fileId, tc.file)
    await loaded(root)
    assert.deepEqual(seeks, tc.seeks)
    assert.equal(one(root.container, 'Video').props.paused, false)
  })
}

test('a pending autoplay lookup cannot replace a manually selected episode', async (t) => {
  const root = await mount(t, () => { pendingNext = async () => null })
  await loaded(root)
  let finish
  pendingNext = (fileId) => fileId === 'first' ? new Promise((resolve) => { finish = resolve }) : null
  let ending
  await act(async () => { ending = one(root.container, 'Video').props.onEnd() })
  await act(async () => one(root.container, 'Transport').props.onPrev())
  assert.equal(starts.at(-1).fileId, 'previous')
  await act(async () => {
    finish({ media_file_id: 'second', title: 'Second' })
    await ending
  })
  assert.equal(starts.at(-1).fileId, 'previous')
  assert.equal(exits, 0)
})

test('late native end events cannot advance the episode selected by the viewer', async (t) => {
  const root = await mount(t)
  await loaded(root)
  const ended = one(root.container, 'Video').props.onEnd
  await act(async () => one(root.container, 'Transport').props.onPrev())
  await act(async () => ended())
  assert.equal(starts.at(-1).fileId, 'previous')
  assert.equal(exits, 0)
})

test('a restarted stream cancels pending autoplay and can advance on its own end', async (t) => {
  const root = await mount(t, () => { pendingNext = async () => null })
  await loaded(root)
  let finish
  pendingNext = () => new Promise((resolve) => { finish = resolve })
  let ending
  await act(async () => { ending = one(root.container, 'Video').props.onEnd() })
  const options = await menu(root)
  await act(async () => options.onSelectQuality('720p'))
  await loaded(root)
  await act(async () => { finish(null); await ending })
  assert.equal(exits, 0)
  pendingNext = async (fileId) => fileId === 'first' ? { media_file_id: 'second', title: 'Second' } : null
  await act(async () => one(root.container, 'Video').props.onEnd())
  assert.equal(starts.at(-1).fileId, 'second')
})

test('episode buttons wait for the new file adjacency instead of keeping stale targets', async (t) => {
  const root = await mount(t)
  await loaded(root)
  let finish
  pendingNext = () => new Promise((resolve) => { finish = resolve })
  await act(async () => one(root.container, 'Transport').props.onNext())
  assert.equal(one(root.container, 'Transport').props.hasNext, false)
  await act(async () => finish({ media_file_id: 'third', title: 'Third' }))
  assert.equal(one(root.container, 'Transport').props.hasNext, true)
  await act(async () => one(root.container, 'Transport').props.onNext())
  assert.equal(starts.at(-1).fileId, 'third')
})

async function onText(root, key) {
  await loaded(root)
  const options = await menu(root)
  await act(async () => options.onSelectText(key))
  await loaded(root)
  await act(async () => one(root.container, 'Video').props.onReadyForDisplay())
}

test('the overlay draws the session track in the account look and starts with the offset stored for the file', async (t) => {
  const root = await mount(t)
  await onText(root, 'sub-1')
  const overlay = one(root.container, 'Overlay').props
  assert.equal(fetched.at(-1), starts.at(-1).stream.subtitles[0].cueUri)
  assert.deepEqual(overlay.cues.map((cue) => [cue.startTime, cue.lines[0][0].text]), [[1, 'Hello']])
  assert.equal(overlay.offsetMs, 1500)
  assert.equal(overlay.look.color, '#FFE45C')
  assert.ok(overlay.look.box, 'a background value the app does not know reads as the default box')
  assert.equal(overlay.look.size, Math.round(26 * 1.25 * 10) / 10, 'large on the TV normal size')
})

test('timing steps move the cues at once, and a run of presses is saved once with its last value for its own file', async (t) => {
  savedOffsets.length = 0
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await onText(root, 'sub-1')
  let options = await menu(root)
  assert.equal(options.timing, 'text')
  await act(async () => options.onStepOffset(1))
  options = one(root.container, 'Menu').props
  await act(async () => options.onStepOffset(1))
  assert.equal(one(root.container, 'Overlay').props.offsetMs, 2000)
  assert.equal(one(root.container, 'Menu').props.subtitleOffsetMs, 2000, 'the menu stays open and shows the new value')
  assert.deepEqual(savedOffsets, [])
  await act(async () => t.mock.timers.tick(600))
  assert.deepEqual(savedOffsets, [['first', 2000]])
  await act(async () => one(root.container, 'Menu').props.onResetOffset())
  await act(async () => one(root.container, 'Menu').props.onStepOffset(-1))
  await act(async () => one(root.container, 'Transport').props.onNext())
  assert.deepEqual(savedOffsets, [['first', 2000], ['first', -250]], 'leaving the file saves what is still waiting for it')
  await act(async () => t.mock.timers.tick(600))
  assert.deepEqual(savedOffsets.length, 2)
})

test('burned-in subtitles keep their timing, so the menu says so instead of offering steps', async (t) => {
  const root = await mount(t)
  await loaded(root)
  const options = await menu(root)
  assert.equal(options.selectedTextKey, 'burn:3')
  assert.equal(options.timing, 'bitmap')
  assert.equal(all(root.container, 'Overlay').length, 0)
  await act(async () => options.onSelectText(''))
  await loaded(root)
  assert.equal((await menu(root)).timing, null)
})

test('a track the server still extracts is asked for again after Retry-After, and a refused one draws nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const answers = [{ status: 503, retryAfter: '2' }, { status: 200 }]
  const original = globalThis.fetch
  const asked = []
  globalThis.fetch = async (uri) => {
    asked.push(uri)
    const answer = answers.shift() ?? { status: 422 }
    return { status: answer.status, headers: { get: () => answer.retryAfter ?? null }, text: async () => 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nLate\n' }
  }
  t.after(() => { globalThis.fetch = original })
  const root = await mount(t)
  await onText(root, 'sub-2')
  assert.equal(asked.length, 1)
  assert.equal(all(root.container, 'Overlay').length, 0)
  await act(async () => t.mock.timers.tick(1999))
  assert.equal(asked.length, 1)
  await act(async () => t.mock.timers.tick(1))
  await act(async () => {})
  assert.equal(asked.length, 2)
  assert.equal(one(root.container, 'Overlay').props.cues[0].lines[0][0].text, 'Late')
  const options = await menu(root)
  await act(async () => options.onSelectText('sub-1'))
  await act(async () => {})
  assert.equal(asked.length, 3)
  assert.equal(all(root.container, 'Overlay').length, 0, 'a 422 is final and leaves the screen clean')
})

const controlsShown = (root) => all(root.container, (node) => node.type === 'View' && [].concat(node.props.style).some((style) => style?.opacity === 1)).length > 0
const elsewhereNotice = (root) => one(root.container, 'Notice').props.message

test('another player of the account taking the file leaves the TV paused at its place, with the controls up and the reason, until Play', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await loaded(root)
  await act(async () => one(root.container, 'Video').props.onProgress({ currentTime: 42 }))
  await act(async () => t.mock.timers.tick(5000))
  assert.equal(controlsShown(root), false)
  await act(async () => { reporting.releaseStream(); reporting.pause() })
  assert.equal(one(root.container, 'Video').props.paused, true)
  assert.equal(elsewhereNotice(root), 'tv.playbackElsewhere')
  await act(async () => t.mock.timers.tick(10000))
  assert.equal(controlsShown(root), true, 'the controls stay up while the TV waits for Play')
  await act(async () => one(root.container, 'Transport').props.onPlayPause())
  assert.equal(elsewhereNotice(root), '')
  assert.equal(one(root.container, 'Video').props.paused, true, 'held until the new session arrives')
})

test('a session that ran out during a pause says nothing about another device', async (t) => {
  const root = await mount(t)
  await loaded(root)
  await act(async () => one(root.container, 'Transport').props.onPlayPause())
  await act(async () => reporting.pause())
  assert.equal(elsewhereNotice(root), '')
})

test('skipping the credits of the last episode stops at the scene behind them', async (t) => {
  const skip = async (end) => {
    const root = await mount(t, () => { pendingNext = async () => null; markers = { recap: null, intro: null, outro: { start: 60, end } } })
    await loaded(root)
    await act(async () => one(root.container, 'Video').props.onProgress({ currentTime: 65 }))
    await act(async () => one(root.container, 'Skip').props.onPress())
    return seeks.at(-1)
  }
  assert.equal(await skip(80), 80)
  assert.equal(await skip(95), 100)
})

test('the subtitles make room for the small seek bar a jump shows', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = await mount(t)
  await onText(root, 'sub-1')
  await act(async () => t.mock.timers.tick(5000))
  assert.equal(controlsShown(root), false)
  const inset = () => one(root.container, 'Overlay').props.bottomInset
  const resting = inset()
  await act(async () => sendKey({ eventType: 'right', eventKeyAction: 1 }))
  const bar = all(root.container, (node) => node.type === 'View' && node.props.style?.flexDirection === 'row' && node.props.style?.position === 'absolute')[0].props.style
  assert.ok(resting < bar.bottom + 20, 'the cue would sit on the bar')
  assert.ok(inset() > bar.bottom + 20, 'the cue stands above the line of times')
  await act(async () => t.mock.timers.tick(5000))
  assert.equal(inset(), resting)
})

test('a stream that fails at the damaged spot ends with the time the file reaches, not with another dozen attempts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const root = await mount(t)
  await loaded(root)
  damagedAt = 50
  await act(async () => one(root.container, 'Video').props.onProgress({ currentTime: 49 }))
  await act(async () => one(root.container, 'Video').props.onError())
  await act(async () => t.mock.timers.tick(1000))
  await act(async () => one(root.container, 'Video').props.onError())
  await act(async () => t.mock.timers.tick(1000))
  await act(async () => {})
  assert.equal(starts.length, 2)
  assert.ok(stops.includes(starts[1].stream.sessionId))
  const shown = all(root.container, 'Text').map((node) => node.children.join(''))
  assert.ok(shown.includes('player.fileDamaged 0:50'), shown.join(' | '))
})

test('storage that does not answer is asked again before the error page shows', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const root = await mount(t, () => { pendingStart = () => Promise.reject(Object.assign(new Error('offline'), { code: 'player.storageOffline' })) })
  assert.equal(all(root.container, { label: 'common.retry' }).length, 0)
  pendingStart = null
  await act(async () => t.mock.timers.tick(1000))
  await act(async () => {})
  assert.equal(all(root.container, 'Video').length, 1)
})
