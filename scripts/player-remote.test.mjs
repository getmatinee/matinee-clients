// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Exercises remote gestures through the real player controls with a simulated native focus target

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, marked, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let serverOnline = true
mock('../src/connectivity.ts', { onServerRecovered: () => () => {}, isServerOnline: () => serverOnline })
const savedOffsets = []
const remoteHandlers = new Set()
let back, seeks, exits, markers, polls, publishPreviews, resume, focusRequest
let streamsStopped = []
let streamsStarted = 0
let refuseStart = null
let startedBefore = 0
let autoplayNext = true, kidsMode = false, autoSkipIntro = false, preferenceReads = 0, savePreferences = async () => {}
test.mock.module('react-native', { exports: {
  View: 'View', Text: 'Text', ScrollView: 'ScrollView',
  Pressable: ({ ref, ...props }) => {
    const handle = React.useId()
    React.useImperativeHandle(ref, () => ({ requestTVFocus() { focusRequest = handle } }), [handle])
    return React.createElement('Pressable', { ...props, focusHandle: handle })
  },
  TVFocusGuideView: 'FocusGuide', ActivityIndicator: 'Loading', Image: Object.assign((props) => React.createElement('Image', props), { prefetch: async () => {} }),
  StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  Animated: {
    View: 'AnimatedView', Value: class { interpolate() { return this } },
    spring: () => ({ start() {} }), timing: () => ({ start() {} }),
  },
  Easing: { out: (easing) => easing, quad: () => 0 },
  useWindowDimensions: () => ({ width: 1920, height: 1080 }),
  BackHandler: { addEventListener: (_, handler) => {
    back = handler
    return { remove() { back = null } }
  } },
  Platform: { OS: 'android' }, TVEventControl: {},
  TVEventHandler: { addListener(listener) {
    remoteHandlers.add(listener)
    return { remove() { remoteHandlers.delete(listener) } }
  } },
} })
test.mock.module('react-native-video', { exports: { default: ({ ref, ...props }) => {
  React.useImperativeHandle(ref, () => ({ seek: (seconds) => seeks.push(seconds) }))
  return React.createElement('Video', props)
} } })
test.mock.module('expo-linear-gradient', { exports: { LinearGradient: 'Gradient' } })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/api.ts', {
  getUserPreferences: async () => {
    preferenceReads++
    return { autoplay_next: autoplayNext, autoplay_countdown_seconds: 10, auto_skip_intro: autoSkipIntro }
  },
  getAccount: async () => ({ kids_mode_active: kidsMode }),
  getMediaFileTracks: async () => ({ audioTracks: [], subtitleTracks: [], defaults: {} }),
  getResume: async () => resume, getPrevEpisode: async () => null, getMediaDetail: async () => null,
  getNextEpisode: async () => ({ media_file_id: 'second', title: 'Second' }),
  getPlaybackMarkers: async () => markers,
  getTrickplayManifest: async () => null, currentConnection: () => ({ baseUrl: 'https://server.example' }),
  saveSubtitleOffset: async (id, offset) => { savedOffsets.push([id, offset]); return offset },
  setSeriesTrackPrefs: async () => {}, setUserPreferences: (patch) => savePreferences(patch),
  startStream: async () => {
    if (refuseStart) throw refuseStart
    streamsStarted++
    return { sessionId: `session-${streamsStarted}`, url: `http://fixture/video-${streamsStarted}?token=stream-token`, hls: true, subtitles: [] }
  },
  stopStream(id) { if (id) streamsStopped.push(id) },
  assetUrl: () => undefined, getFavoriteTrackIds: async () => [], addFavoriteTrack: async () => {}, removeFavoriteTrack: async () => {},
})
mock('../src/appSettings.ts', { getCachedTVSettings: () => ({ audiobookRate: 1, volumeLeveling: false, repeatMode: 'off' }), PLAYBACK_RATES: [1], updateTVSettings: async () => {} })
mock('../src/hooks/useLyrics.ts', { useLyrics: () => ({ lyrics: '', loading: false }) })
mock('../src/components/player/PlaylistMenu.tsx', { default: 'PlaylistMenu' })
mock('../src/components/music/LyricsPanel.tsx', { default: 'LyricsPanel' })
mock('../src/components/music/QueuePanel.tsx', { default: 'QueuePanel' })
mock('../src/components/CoverPlaceholder.tsx', { default: 'CoverPlaceholder' })
mock('../src/usePlaybackReporting.ts', { usePlaybackReporting: () => ({ report() {} }) })
mock('../src/trickplayPolling.ts', { pollTrickplay: (_fetch, onReady) => {
  polls++
  publishPreviews = onReady
  return () => {}
} })
mock('../src/i18n.ts', { t: (key, params) => (key === 'player.sleepTimerMinutes' ? `${key}:${params.minutes}` : key), getLanguageTag: () => 'en-US', timeFormatOptions: () => ({}) })
mock('../src/layout.ts', { pagePadding: 24, safeMarginY: 27 })
mock('../src/lib/uiSound.ts', { playUiSound() {} })
mockMotion(test)

for (const component of ['SeekBar', 'TrackMenu', 'SkipButton']) {
  const path = `../src/components/player/${component}.tsx`
  const { default: real } = await import(path)
  mock(path, { default: marked(component, real) })
}
const { default: PlayerScreen } = await import('../src/screens/PlayerScreen.tsx')
const { default: MusicPlayerScreen } = await import('../src/screens/MusicPlayerScreen.tsx')
const { MusicSessionProvider } = await import('../src/components/MusicSession.tsx')
const { default: NowPlayingChip } = await import('../src/components/NowPlayingChip.tsx')
const label = (node) => node && one(node, 'Text').children.join('')

async function mount(t, initialMarkers = null, { autoplay = true, kids = false, autoSkip = false, save = async () => {}, resumeAt = 0, start = 40 } = {}) {
  startedBefore = streamsStarted
  seeks = []; exits = 0; polls = 0; markers = initialMarkers; preferenceReads = 0; focusRequest = null
  autoplayNext = autoplay; kidsMode = kids; autoSkipIntro = autoSkip; savePreferences = save
  resume = resumeAt > 0 ? { media_file_id: 'first', current_time_seconds: resumeAt, watched: false } : null
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 })
  let focused = null, blur, preferred = new Set(), skipShown = false
  const tree = createRoot()
  const noteSkip = () => { skipShown ||= all(tree.container, 'SkipButton').length > 0 }
  await act(async () => tree.render(React.createElement(PlayerScreen, { mediaFileId: 'first', title: 'First', onExit() { exits++ } })))
  noteSkip()
  t.after(async () => { await act(async () => tree.unmount()) })

  const targets = () => all(tree.container, (node) =>
    (node.type === 'View' && node.props.focusable === true) ||
    (node.type === 'Pressable' && node.props.focusable !== false && !node.props.disabled))

  async function focus(node) {
    assert.ok(targets().includes(node), 'the focus target must be mounted and focusable')
    const previousBlur = blur
    focused = node
    blur = node.props.onBlur
    await act(async () => { previousBlur?.(); node.props.onFocus?.() })
  }

  async function reconcileFocus() {
    for (let pass = 0; pass < 10; pass++) {
      const available = targets()
      const requests = new Set(available.filter((node) => node.props.hasTVPreferredFocus))
      const asked = focusRequest && available.find((node) => node.props.focusHandle === focusRequest)
      focusRequest = null
      const requested = [...requests].find((node) => !preferred.has(node))
      preferred = requests
      const next = asked ?? requested ?? (available.includes(focused) ? focused : [...requests][0] ?? available[0] ?? null)
      if (next === focused) return
      if (next) await focus(next)
      else {
        focused = null
        const previousBlur = blur
        blur = null
        await act(async () => previousBlur?.())
      }
    }
    assert.fail('focus did not settle')
  }

  async function change(action) {
    await act(async () => action())
    noteSkip()
    await reconcileFocus()
  }

  async function event(eventType, eventKeyAction = 1) {
    await reconcileFocus()
    assert.ok(focused, 'remote events need a mounted native focus target')
    const pressed = focused
    await change(() => {
      if (eventType === 'select' && eventKeyAction === 1 && pressed.type === 'Pressable') pressed.props.onPress?.()
      for (const handler of [...remoteHandlers]) handler({ eventType, eventKeyAction })
    })
  }

  const video = () => one(tree.container, 'Video')
  await change(() => video().props.onLoad({ duration: 1200, currentTime: 0, audioTracks: [], textTracks: [] }))
  await change(() => video().props.onProgress({ currentTime: start }))

  return {
    tree, video, targets, focus, event,
    focused: () => focused,
    skipShown: () => skipShown,
    seekRow: () => one(one(tree.container, 'SeekBar'), 'Pressable'),
    idle: () => assert.equal(focused?.type, 'View', 'the hidden player surface receives the remote'),
    // The button says what a press does
    pauseFocused: () => assert.equal(focused?.props.accessibilityLabel, video().props.paused ? 'common.play' : 'common.pause'),
    settingsFocused: () => assert.equal(focused?.props.accessibilityLabel, 'topbar.settings'),
    tick: (milliseconds) => change(() => t.mock.timers.tick(milliseconds)),
    progress: (seconds) => change(() => video().props.onProgress({ currentTime: seconds })),
    back: () => change(() => assert.equal(back(), true)),
    press: (type) => event(type, 1),
    async hold(type) { await event(type, 0); await event(type, 1) },
    previews: (manifest) => change(() => publishPreviews(manifest)),
    preview() {
      const texts = all(one(tree.container, 'SeekBar'), 'Text')
      return texts.length === 3 ? texts[1].children.join('') : null
    },
  }
}

test('idle playback retains remote focus and center reveals pause before activating it', async (t) => {
  const player = await mount(t)
  player.pauseFocused()
  assert.equal(player.video().props.focusable, false, 'the native surface never competes for the remote')
  await player.tick(4000)
  player.idle()
  await player.press('select')
  player.pauseFocused()
  assert.equal(player.video().props.paused, false)
  await player.press('select')
  assert.equal(player.video().props.paused, true)
  await player.event('select')
  assert.equal(player.video().props.paused, false)
})

test('hidden directional taps seek once and up or down reveal controls before Down hides them', async (t) => {
  const player = await mount(t)
  await player.tick(4000)
  await player.press('right')
  await player.event('left')
  assert.deepEqual(seeks, [50, 40])
  player.idle()
  for (const direction of ['up', 'down']) {
    await player.press(direction)
    player.pauseFocused()
    await player.tick(200)
    await player.press('down')
    player.idle()
  }
})

test('a centre, up or down press held past the long-press threshold still reveals the controls', async (t) => {
  const player = await mount(t)
  for (const key of ['longSelect', 'longUp', 'longDown']) {
    await player.tick(4000)
    player.idle()
    await player.event(key, 0)
    player.idle()
    await player.event(key, 1)
    player.pauseFocused()
    assert.equal(player.video().props.paused, false)
  }
})

test('the dedicated media keys act while the controls are hidden', async (t) => {
  const player = await mount(t)
  await player.tick(4000)
  await player.press('pause')
  assert.equal(player.video().props.paused, true)
  await player.press('pause')
  assert.equal(player.video().props.paused, true)
  await player.press('play')
  assert.equal(player.video().props.paused, false)
  await player.press('playPause')
  assert.equal(player.video().props.paused, true)
  await player.press('playPause')
  await player.tick(4000)
  player.idle()
  await player.press('fastForward')
  await player.press('rewind')
  assert.deepEqual(seeks, [50, 40])
  player.idle()
})

test('a preview sheet that stops loading earns one fresh manifest and no more', async (t) => {
  const player = await mount(t)
  const manifest = { interval: 10, count: 120, width: 320, height: 180, columns: 5, rows: 5, url_template: '/api/trickplay/first/{index}.jpg?v=1' }
  await player.previews(manifest)
  assert.equal(polls, 1)
  await player.tick(4000)
  await player.event('longRight', 0)
  await player.event('longRight', 1)
  const sheet = () => one(one(player.tree.container, 'SeekBar'), 'Image')
  const broken = sheet().props.source.uri
  await act(async () => sheet().props.onError())
  assert.equal(polls, 2)
  assert.equal(all(one(player.tree.container, 'SeekBar'), 'Image').length, 0)
  await player.previews(manifest)
  assert.equal(sheet().props.source.uri, broken)
  await act(async () => sheet().props.onError())
  assert.equal(polls, 2)
})

test('a focused seek bar advances once per press and commits only on center', async (t) => {
  const player = await mount(t)
  await player.focus(one(one(player.tree.container, 'SeekBar'), 'Pressable'))
  await player.press('right')
  assert.equal(player.preview(), '0:50')
  await player.press('left')
  assert.equal(player.preview(), '0:40')
  assert.deepEqual(seeks, [])
  await player.press('select')
  assert.deepEqual(seeks, [40])
  assert.equal(player.preview(), null)
})

for (const direction of ['longLeft', 'longRight']) {
  test(`${direction} transfers focus to the seek bar and release stops the preview`, async (t) => {
    const player = await mount(t)
    await player.progress(600)
    await player.tick(4000)
    await player.event(direction, 0)
    const seekRow = one(one(player.tree.container, 'SeekBar'), 'Pressable')
    assert.equal(player.focused(), seekRow)
    const initial = player.preview()
    assert.ok(initial)
    await player.tick(300)
    assert.notEqual(player.preview(), initial)
    await player.event(direction, 1)
    const released = player.preview()
    await player.tick(4500)
    assert.equal(player.preview(), released)
    assert.deepEqual(seeks, [])
    await player.press('select')
    assert.equal(seeks.length, 1)
    assert.equal(player.preview(), null)
    await player.tick(4000)
    player.idle()
  })
}

test('Back cancels a real seek cursor and then exits without reviving controls', async (t) => {
  const player = await mount(t)
  await player.tick(4000)
  await player.event('longRight', 0)
  await player.event('longRight', 1)
  assert.ok(player.preview())
  await player.back()
  assert.equal(player.preview(), null)
  player.idle()
  assert.equal(exits, 0)
  await player.back()
  assert.equal(exits, 1)
  assert.deepEqual(seeks, [])
})

test('skip and Up Next prompts own focus and return it after they disappear', async (t) => {
  const player = await mount(t, { intro: { start: 50, end: 80 } })
  await player.tick(4000)
  await player.progress(55)
  assert.equal(one(player.focused(), 'Text').children.join(''), 'player.skipIntro')
  assert.equal(player.targets().filter((node) => node.type === 'View').length, 0)
  await player.press('select')
  assert.equal(seeks.at(-1), 80)
  await player.progress(80)
  player.pauseFocused()
  await player.tick(4000)
  player.idle()
  await player.progress(1195)
  assert.equal(one(player.focused(), 'Text').children.join(''), 'player.playNow')
  assert.equal(player.targets().filter((node) => node.type === 'View').length, 0)
  await player.back()
  player.idle()
  await player.event('select')
  player.pauseFocused()
})

test('a resumed episode never flashes the skip prompt of a recap it starts past', async (t) => {
  const player = await mount(t, { recap: { start: 0, end: 195 } }, { resumeAt: 600, start: 600 })
  assert.deepEqual(seeks, [600])
  assert.equal(player.skipShown(), false)
})

test('a skip prompt the viewer left for the seek bar does not take focus back while they scrub', async (t) => {
  const player = await mount(t, { intro: { start: 50, end: 80 } })
  await player.tick(4000)
  await player.progress(55)
  assert.equal(label(player.focused()), 'player.skipIntro')
  await player.press('down')
  assert.equal(label(player.focused()), 'player.skipIntro')
  await player.focus(player.seekRow())
  await player.press('right')
  assert.ok(player.focused() === player.seekRow(), 'focus stays on the seek bar')
  assert.equal(player.preview(), '1:05')
  await player.press('right')
  assert.ok(player.focused() === player.seekRow(), 'focus stays on the seek bar')
  assert.ok(player.preview())
})

test('a prompt that ends while the viewer is on the seek bar leaves focus where it is', async (t) => {
  const player = await mount(t, { intro: { start: 50, end: 80 } })
  await player.progress(55)
  assert.equal(label(player.focused()), 'player.skipIntro')
  await player.focus(player.seekRow())
  await player.progress(80)
  assert.equal(all(player.tree.container, 'SkipButton').length, 0)
  assert.ok(player.focused() === player.seekRow(), 'focus stays on the seek bar')
})

test('a prompt the viewer left takes focus again once the controls hide and come back', async (t) => {
  const player = await mount(t, { intro: { start: 50, end: 80 } })
  await player.progress(55)
  await player.focus(player.seekRow())
  await player.tick(4000)
  assert.equal(label(player.focused()), 'player.skipIntro')
  await player.press('up')
  assert.equal(player.seekRow().props.focusable, true)
  assert.equal(label(player.focused()), 'player.skipIntro')
})

test('the recap prompt skips to the end of the recap and the intro prompt follows', async (t) => {
  const player = await mount(t, { recap: { start: 0, end: 30 }, intro: { start: 50, end: 80 } })
  await player.tick(4000)
  await player.progress(10)
  assert.equal(one(player.focused(), 'Text').children.join(''), 'player.skipRecap')
  await player.press('select')
  assert.equal(seeks.at(-1), 30)
  await player.progress(55)
  assert.equal(one(player.focused(), 'Text').children.join(''), 'player.skipIntro')
})

test('automatic intro skipping follows the one preferences read of the playback', async (t) => {
  const player = await mount(t, { intro: { start: 50, end: 80 } }, { autoSkip: true })
  await player.progress(55)
  assert.equal(seeks.at(-1), 80)
  assert.equal(preferenceReads, 1)
})

test('the settings sheet takes focus and returns it to the settings button when Back closes it', async (t) => {
  const player = await mount(t)
  await player.focus(one(one(player.tree.container, { accessibilityLabel: 'topbar.settings' }), 'Pressable'))
  await player.event('select')
  const menu = one(player.tree.container, 'TrackMenu')
  assert.ok(all(menu, 'Pressable').includes(player.focused()))
  assert.equal(player.targets().filter((node) => node.type === 'View').length, 0)
  await player.tick(5000)
  assert.ok(all(menu, 'Pressable').includes(player.focused()))
  await player.back()
  assert.equal(all(player.tree.container, 'TrackMenu').length, 0)
  player.settingsFocused()
  await player.tick(4000)
  player.idle()
  await player.event('select')
  player.pauseFocused()
})

test('a file that raises the controls by itself does not cost a Back press', async (t) => {
  const player = await mount(t)
  player.pauseFocused()
  await player.back()
  assert.equal(exits, 1)
})

const refusal = (code) => Object.assign(new Error(`reason of ${code}`), { code })
const says = (player, words) => all(player.tree.container, (node) => node.type === 'Text' && node.children.join('') === words).length > 0

// Every retry fails until the player gives up, which a decoder that refuses the file does as well
async function failForGood(t, player, error = null) {
  refuseStart = error
  t.after(() => { refuseStart = null; serverOnline = true })
  for (let i = 0; i < 40 && all(player.tree.container, 'Video').length > 0; i++) {
    await act(async () => { one(player.tree.container, 'Video').props.onError() })
    await act(async () => { t.mock.timers.tick(8000) })
  }
  assert.equal(all(player.tree.container, 'Video').length, 0, 'the error took the place of the video')
}

test('one Back leaves the error page, whatever was open when playback failed, and Retry brings no sheet back', async (t) => {
  const player = await mount(t)
  await player.focus(one(one(player.tree.container, { accessibilityLabel: 'topbar.settings' }), 'Pressable'))
  await player.event('select')
  assert.equal(all(player.tree.container, 'TrackMenu').length, 1)
  await failForGood(t, player)
  assert.ok(says(player, 'player.transcodeFailed'))
  const retry = one(player.tree.container, (node) => node.type === 'Pressable' && label(node) === 'common.retry')
  await act(async () => retry.props.onPress())
  assert.equal(all(player.tree.container, 'TrackMenu').length, 0)
  await failForGood(t, player)
  await player.back()
  assert.equal(exits, 1)
})

test('giving up ends the session on the server and names its reason, or the missing server', async (t) => {
  const player = await mount(t)
  streamsStopped = []
  await failForGood(t, player, refusal('player.fileUnreadable'))
  assert.ok(says(player, 'reason of player.fileUnreadable'))
  assert.ok(streamsStopped.length > 0)
})

test('without the server the player does not blame the conversion', async (t) => {
  const player = await mount(t)
  serverOnline = false
  await failForGood(t, player)
  assert.ok(says(player, 'player.startFailed'))
})

test('a server that is busy at the first start is asked again before an error shows', async (t) => {
  refuseStart = refusal('player.serverBusy')
  t.after(() => { refuseStart = null })
  exits = 0
  markers = null
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 })
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(PlayerScreen, { mediaFileId: 'first', title: 'First', onExit() { exits++ } })))
  t.after(async () => { await act(async () => tree.unmount()) })
  assert.ok(says({ tree }, 'tv.playerPreparing'))
  assert.equal(all(tree.container, 'Pressable').length, 0, 'no error page with Retry yet')
  refuseStart = null
  await act(async () => t.mock.timers.tick(1000))
  await act(async () => {})
  assert.equal(all(tree.container, 'Video').length, 1)
})

test('a stream the server converts says so after ten seconds, and sound without a picture lifts the cover', async (t) => {
  const player = await mount(t, null, { start: 0 })
  assert.ok(says(player, 'tv.playerPreparing'))
  await act(async () => { one(player.tree.container, 'Video').props.onLoadStart() })
  await act(async () => t.mock.timers.tick(12_000))
  assert.ok(says(player, 'player.converting'))
  for (const seconds of [600, 601, 602]) await player.progress(seconds)
  await act(async () => { one(player.tree.container, 'Video').props.onBuffer({ isBuffering: true }) })
  assert.ok(says(player, 'tv.playerBuffering'), 'the cover is gone, so a stall shows as buffering')
})

test('a dismissed Up next card keeps the next episode from starting', async (t) => {
  const player = await mount(t)
  await player.progress(1195)
  await player.back()
  await act(async () => { await player.video().props.onEnd() })
  assert.equal(exits, 1)
  assert.equal(streamsStarted, 1 + startedBefore, 'no stream of another episode was opened')
})

test('controls the viewer raised are hidden first and the next Back leaves', async (t) => {
  const player = await mount(t)
  await player.tick(4000)
  await player.press('select')
  player.pauseFocused()
  await player.back()
  assert.equal(exits, 0)
  player.idle()
  await player.back()
  assert.equal(exits, 1)
})

test('the settings sheet and the up-next card each take one Back before the player leaves', async (t) => {
  const player = await mount(t)
  await player.focus(one(one(player.tree.container, { accessibilityLabel: 'topbar.settings' }), 'Pressable'))
  await player.event('select')
  await player.back()
  assert.equal(all(player.tree.container, 'TrackMenu').length, 0)
  assert.equal(exits, 0)
  await player.tick(4000)
  await player.progress(1195)
  assert.equal(one(player.focused(), 'Text').children.join(''), 'player.playNow')
  await player.back()
  assert.equal(exits, 0)
  await player.back()
  assert.equal(exits, 1)
})

for (const [prompt, at, label] of [['skip', 55, 'player.skipIntro'], ['up-next', 1195, 'player.playNow']]) {
  test(`the settings sheet owns focus while the ${prompt} prompt is active and the prompt waits for the controls to hide`, async (t) => {
    const player = await mount(t, { intro: { start: 50, end: 80 } })
    await player.progress(at)
    assert.equal(one(player.focused(), 'Text').children.join(''), label)
    await player.focus(one(one(player.tree.container, { accessibilityLabel: 'topbar.settings' }), 'Pressable'))
    await player.event('select')
    const menu = one(player.tree.container, 'TrackMenu')
    assert.ok(all(menu, 'Pressable').includes(player.focused()))
    assert.equal(all(player.tree.container, (node) => node.type === 'Text' && node.children.join('') === label).length, 0)
    await player.back()
    assert.equal(all(player.tree.container, (node) => node.type === 'Text' && node.children.join('') === label).length, 1)
    player.settingsFocused()
    await player.tick(3000)
    player.settingsFocused()
    await player.tick(1000)
    assert.equal(one(player.focused(), 'Text').children.join(''), label)
  })
}

test('a prompt that appears behind the settings sheet leaves focus on the settings button', async (t) => {
  const player = await mount(t, { intro: { start: 50, end: 80 } })
  await player.focus(one(one(player.tree.container, { accessibilityLabel: 'topbar.settings' }), 'Pressable'))
  await player.event('select')
  await player.progress(55)
  await player.back()
  assert.equal(all(player.tree.container, 'SkipButton').length, 1)
  player.settingsFocused()
})

test('with autoplay off the end of an episode shows no countdown and takes no focus', async (t) => {
  const player = await mount(t, null, { autoplay: false })
  await player.tick(4000)
  await player.progress(1195)
  assert.equal(all(player.tree.container, (node) => node.type === 'Text' && node.children.join('') === 'player.playNow').length, 0)
  player.idle()
})

async function openSettings(player) {
  await player.focus(one(one(player.tree.container, { accessibilityLabel: 'topbar.settings' }), 'Pressable'))
  await player.event('select')
  return one(player.tree.container, 'TrackMenu')
}

test('the autoplay toggle is hidden in kids mode, where the server refuses the change', async (t) => {
  const player = await mount(t, null, { kids: true })
  assert.equal((await openSettings(player)).props.onToggleAutoplay, undefined)
})

test('an autoplay change the server refuses is taken back', async (t) => {
  const saved = []
  const player = await mount(t, null, { save: async (patch) => { saved.push(patch); throw new Error('refused') } })
  const menu = await openSettings(player)
  assert.equal(menu.props.autoplay, true)
  await act(async () => menu.props.onToggleAutoplay())
  assert.deepEqual(saved, [{ autoplay_next: false }])
  assert.equal(one(player.tree.container, 'TrackMenu').props.autoplay, true)
})

async function mountMusic(t, trackCount = 1) {
  seeks = []
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 })
  const queue = Array.from({ length: trackCount }, (_, index) => ({ mediaFileId: `song-${index}`, title: 'Song', album: 'Album', mediaType: 'music', durationSeconds: 300 }))
  const tree = createRoot()
  const session = React.createRef()
  await act(async () => tree.render(React.createElement(MusicSessionProvider, { ref: session, onOpenPlayer() {} },
    React.createElement(MusicPlayerScreen, { onExit() {} }))))
  await act(async () => session.current.play(queue, 0))
  t.after(async () => { await act(async () => tree.unmount()) })
  const audio = () => one(tree.container, 'Video')
  await act(async () => audio().props.onLoad({ duration: 300 }))
  await act(async () => audio().props.onProgress({ currentTime: 40 }))
  return {
    audio,
    event: (eventType, eventKeyAction = 1) => act(async () => { for (const handler of [...remoteHandlers]) handler({ eventType, eventKeyAction }) }),
    tick: (milliseconds) => act(async () => t.mock.timers.tick(milliseconds)),
    awake: () => one(tree.container, (node) => node.type === 'Pressable' && all(node, (icon) => icon.type === 'Icon' && icon.props.name === 'skip-next').length === 1).props.focusable,
  }
}

test('the music player answers the same media keys as the video player', async (t) => {
  const music = await mountMusic(t)
  await music.event('pause')
  assert.equal(music.audio().props.paused, true)
  await music.event('pause')
  assert.equal(music.audio().props.paused, true)
  await music.event('play')
  assert.equal(music.audio().props.paused, false)
  await music.event('playPause')
  assert.equal(music.audio().props.paused, true)
  await music.event('playPause')
  await music.event('fastForward')
  await music.event('rewind')
  assert.deepEqual(seeks, [50, 40])
})

test('the music player wakes on the release of a press, held or not, and never on its start', async (t) => {
  const music = await mountMusic(t)
  for (const key of ['select', 'longSelect', 'longUp', 'down']) {
    await music.tick(15000)
    assert.equal(music.awake(), false)
    await music.event(key, 0)
    assert.equal(music.awake(), false, `the start of ${key} leaves the screen asleep`)
    await music.event(key, 1)
    assert.equal(music.awake(), true, `the release of ${key} wakes the screen`)
  }
})

test('the music player fades by itself after the first track starts and again after the next one', async (t) => {
  const music = await mountMusic(t, 2)
  assert.equal(music.awake(), true)
  await music.tick(15000)
  assert.equal(music.awake(), false, 'the first track fades without a key press')
  await music.event('select')
  assert.equal(music.awake(), true)
  await act(async () => music.audio().props.onEnd())
  await act(async () => {})
  await music.tick(15000)
  assert.equal(music.awake(), false, 'the next track keeps fading')
})

async function mountSession(t) {
  seeks = []
  streamsStopped = []
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 })
  const queue = (prefix, mediaType) => Array.from({ length: 2 }, (_, index) => ({ mediaFileId: `${prefix}-${index}`, title: `${prefix} ${index}`, album: 'Album', mediaType, durationSeconds: 300 }))
  const session = React.createRef()
  const opened = []
  let showPlayer
  function Shell() {
    const [player, setPlayer] = React.useState(false)
    showPlayer = setPlayer
    return player ? React.createElement(MusicPlayerScreen, { onExit: () => setPlayer(false) }) : React.createElement('Browse', null, React.createElement(NowPlayingChip))
  }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(MusicSessionProvider, { ref: session, onOpenPlayer: () => { opened.push('player'); showPlayer(true) } }, React.createElement(Shell))))
  await act(async () => {
    session.current.play(queue('song', 'music'), 0)
    showPlayer(true)
  })
  t.after(async () => { await act(async () => tree.unmount()) })
  const audio = () => one(tree.container, 'Video')
  await act(async () => audio().props.onLoad({ duration: 300 }))
  await act(async () => audio().props.onProgress({ currentTime: 40 }))
  return {
    tree, session, opened, queue, audio,
    videos: () => all(tree.container, 'Video'),
    chip: () => all(tree.container, (node) => node.type === 'Pressable' && String(node.props.accessibilityLabel).startsWith('player.nowPlaying')),
    event: (eventType) => act(async () => { for (const handler of [...remoteHandlers]) handler({ eventType, eventKeyAction: 1 }) }),
  }
}

test('music keeps playing after Back leaves the music player, and the chip on the browse screen leads back in one press', async (t) => {
  const music = await mountSession(t)
  await act(async () => back())
  assert.equal(all(music.tree.container, 'Browse').length, 1)
  assert.equal(music.audio().props.paused, false)
  assert.deepEqual(streamsStopped, [], 'leaving the player keeps the stream')
  const [chip] = music.chip()
  assert.ok(chip, 'the browse screen shows what plays')
  assert.ok(all(chip, 'Text').some((text) => text.props.children === 'song 0'))
  await act(async () => chip.props.onPress())
  assert.deepEqual(music.opened, ['player'])
  assert.equal(all(music.tree.container, 'Browse').length, 0)
})

test('music offers shuffle, repeat and the sleep timer, a book only the sleep timer, and Off is a choice only while a timer runs', async (t) => {
  const music = await mountSession(t)
  const button = (label) => all(music.tree.container, (node) => node.type === 'Pressable' && node.props.accessibilityLabel === label)
  const choices = () => all(music.tree.container, (node) => node.type === 'Pressable' && node.props.accessibilityLabel === undefined && all(node, 'Text').length === 1).map(label)
  assert.deepEqual(['player.shuffleOff', 'player.repeatOff', 'player.sleepTimer'].map((name) => button(name).length), [1, 1, 1])
  await act(async () => button('player.shuffleOff')[0].props.onPress())
  assert.equal(button('player.shuffleAlbum').length, 1)
  await act(async () => button('player.sleepTimer')[0].props.onPress())
  const offered = choices().filter((text) => text.startsWith('player.sleepTimer'))
  assert.deepEqual(offered, ['player.sleepTimerMinutes:15', 'player.sleepTimerMinutes:30', 'player.sleepTimerMinutes:45', 'player.sleepTimerMinutes:60', 'player.sleepTimerEndOfTrack'])
  const endOfTrack = all(music.tree.container, (node) => node.type === 'Pressable' && all(node, 'Text').length === 1 && label(node) === 'player.sleepTimerEndOfTrack')[0]
  await act(async () => endOfTrack.props.onPress())
  assert.equal(choices().includes('player.sleepTimerEndOfTrack'), false, 'a choice closes the menu')
  await act(async () => button('player.sleepTimer')[0].props.onPress())
  assert.equal(choices().filter((text) => text.startsWith('player.sleepTimer'))[0], 'player.sleepTimerOff')
  await act(async () => back())

  await act(async () => music.session.current.play(music.queue('chapter', 'audiobook'), 0))
  assert.deepEqual(['player.shuffleOff', 'player.shuffleAlbum', 'player.repeatOff', 'player.sleepTimer'].map((name) => button(name).length), [0, 0, 0, 1])
})

test('the remote play and pause keys still reach the music while browsing', async (t) => {
  const music = await mountSession(t)
  await act(async () => back())
  await music.event('playPause')
  assert.equal(music.audio().props.paused, true)
  await music.event('play')
  assert.equal(music.audio().props.paused, false)
  await music.event('pause')
  assert.equal(music.audio().props.paused, true)
})

test('an audiobook started over the music replaces it, and stopping for a video ends the stream and the chip', async (t) => {
  const music = await mountSession(t)
  await act(async () => back())
  const before = music.audio().props.source.uri
  await act(async () => music.session.current.play(music.queue('chapter', 'audiobook'), 0))
  await act(async () => {})
  assert.equal(music.videos().length, 1, 'one queue plays at a time')
  assert.notEqual(music.audio().props.source.uri, before)
  assert.ok(streamsStopped.length > 0, 'the music stream was released')
  assert.ok(all(music.chip()[0], 'Text').some((text) => text.props.children === 'chapter 0'))
  const released = streamsStopped.length
  await act(async () => music.session.current.stop())
  assert.equal(music.videos().length, 0)
  assert.equal(music.chip().length, 0)
  assert.ok(streamsStopped.length > released, 'the audiobook stream was released')
})
