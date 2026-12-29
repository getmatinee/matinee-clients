// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Album and audiobook pages with a file that is gone, the rest still plays and the book resumes at a chapter that is there

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import React, { act, type ReactNode } from 'react'
import { createRoot, type TestInstance } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const here = (path: string) => new URL(path, import.meta.url).href
const played: [string[], string | undefined, number | undefined][] = []
const files = ['c1', 'c2', 'c3'].map((id, index) => ({ id, title: id, track_number: index + 1 }))
let gone: string[] = []

const audio = "export const AUDIO_QUALITY_KBPS={},setAudioPreferences=()=>{},useAudioPreferences=()=>({audiobookRate:1}),useMusicPlayer=()=>({currentTrack:null})"
registerHooks({
  resolve: (specifier, context, next) => (specifier === '../../audio' ? { url: `data:text/javascript,${encodeURIComponent(audio)}`, shortCircuit: true } : next(specifier, context)),
})

const box = (name: string) => ({ children, ...props }: { children?: ReactNode }) => React.createElement(name, props, children)
const component = (path: string, exports: Record<string, unknown>) => test.mock.module(here(path), { exports })

test.mock.module('react-native', {
  exports: { StyleSheet: { create: (styles: object) => styles }, View: 'View', Pressable: 'Pressable', useWindowDimensions: () => ({ width: 400, height: 800 }) },
})
component('../i18n.ts', { t: (key: string) => key })
component('../api.ts', { setWatched: async () => {} })
component('../format.ts', { formatDuration: String, releaseYear: () => null })
component('../countText.ts', { countText: () => '' })
component('./feedback.tsx', { showToast: () => {} })
component('./haptics.ts', { toggleHaptic: () => {} })
component('./components/ActionRow.tsx', { default: box('ActionRow'), actionTile: {} })
component('./components/HeroScreen.tsx', { default: box('HeroScreen'), useHeroBar: () => 0 })
component('./components/StateView.tsx', { EmptyState: 'EmptyState', ErrorState: 'ErrorState' })
component('./components/Skeleton.tsx', { AlbumSkeleton: 'Skeleton' })
component('./components/audio/AudioHero.tsx', {
  default: box('AudioHero'), ExpandableText: 'ExpandableText', HeroActions: box('HeroActions'), HeroFacts: 'HeroFacts', HeroLine: 'HeroLine', audioHeroHeight: () => 0,
})
component('./components/audio/TrackRow.tsx', { default: 'TrackRow', DiscHeader: 'DiscHeader' })
component('./components/audio/ChoiceSheet.tsx', { rateLabel: String, SpeedSheet: 'SpeedSheet' })
component('./components/audio/useAlbumDetail.ts', {
  useAlbumDetail: () => ({
    status: 'ready',
    online: true,
    album: { id: 'a', title: 'Title', media_type: 'music' },
    files,
    fileStates: { c1: { watched: true }, c2: { current_time_seconds: 40 } },
    playable: (id: string) => !gone.includes(id),
    unavailable: (id: string) => gone.includes(id),
    allUnavailable: gone.length === files.length,
  }),
})
component('./components/audio/useStartPlayback.ts', {
  useStartPlayback: () => ({
    playAlbum: (source: { files: { id: string }[] }, id?: string, at?: number) => { played.push([source.files.map((file) => file.id), id, at]) },
  }),
})
for (const file of ['Appear', 'Button', 'Divider', 'DownloadButton', 'IconButton', 'Screen', 'Txt', 'audio/FavoriteButton', 'audio/PlaylistSheet']) {
  component(`./components/${file}.tsx`, { default: box(file) })
}

const { default: AlbumScreen } = await import('./screens/AlbumScreen.tsx')
const { default: AudiobookScreen } = await import('./screens/AudiobookScreen.tsx')

const playButton = (root: TestInstance) => root.queryAll((node) => node.type === 'Button' && node.props.icon === 'play')[0]

async function pressPlay(t: { after: (fn: () => Promise<void>) => void }, screen: unknown): Promise<boolean> {
  played.length = 0
  const root = createRoot()
  await act(async () => root.render(React.createElement(screen as never, { route: { params: { mediaId: 'a' } }, navigation: {} } as never)))
  t.after(async () => { await act(async () => root.unmount()) })
  const button = playButton(root.container)
  await act(async () => button?.props.onPress())
  return Boolean(button)
}

test('an album with a missing track still plays, without that track in the queue', async (t) => {
  gone = ['c1']
  assert.ok(await pressPlay(t, AlbumScreen))
  assert.deepEqual(played, [[['c2', 'c3'], undefined, undefined]])
})

test('a book resumes where it stopped, and at the next chapter that is there once that file is missing', async (t) => {
  gone = ['c1']
  assert.ok(await pressPlay(t, AudiobookScreen))
  assert.deepEqual(played, [[['c2', 'c3'], 'c2', 40]])
  gone = ['c2']
  assert.ok(await pressPlay(t, AudiobookScreen))
  assert.deepEqual(played, [[['c1', 'c3'], 'c3', 0]])
})

test('nothing offers to play once every file is missing', async (t) => {
  gone = ['c1', 'c2', 'c3']
  assert.equal(await pressPlay(t, AlbumScreen), false)
  assert.equal(await pressPlay(t, AudiobookScreen), false)
})
