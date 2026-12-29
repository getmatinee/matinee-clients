// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Pages of the library grid, where a page that did not load leaves a retry row instead of a list that silently ends

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act, type ReactElement, type ReactNode } from 'react'
import { createRoot } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const here = (path: string) => new URL(path, import.meta.url).href
const component = (path: string, exports: Record<string, unknown>) => test.mock.module(here(path), { exports })
const asked: number[] = []
let broken = false

component('../api.ts', {
  getAudiobooks: async () => ({ media: [], total: 0 }),
  getLibraryArtists: async () => [],
  getLibraryMedia: async (_library: string, page: number) => {
    asked.push(page)
    if (broken) throw new TypeError('Network request failed')
    return { media: [{ id: `film ${page}`, title: 'Film', media_type: 'movie' }], total: 3 }
  },
})
test.mock.module('react-native', { exports: { ScrollView: 'ScrollView', StyleSheet: { create: (styles: object) => styles }, View: 'View' } })
component('../durableStorage.ts', { default: { get: async () => null, set: async () => {} } })
component('../hooks/usePlaybackSummaries.ts', { usePlaybackSummaries: () => ({ progressFor: () => 0, watchedFor: () => false }) })
component('../i18n.ts', { t: (key: string) => key })
component('../countText.ts', { countText: () => '' })
component('./api/browse.ts', { getLibrary: async () => ({}), getLibraryGenres: async () => [] })
component('./openMedia.ts', { openMedia: () => {} })
component('./components/StateView.tsx', { EmptyState: 'EmptyState', ErrorState: 'ErrorState' })
component('./components/Skeleton.tsx', { GridSkeleton: 'GridSkeleton' })
component('./components/Screen.tsx', { default: ({ children }: { children: ReactNode }) => React.createElement('Screen', null, children) })
for (const file of ['browse/Banner', 'browse/ChoiceSheet', 'browse/PosterGrid', 'browse/Segments', 'Button', 'ListRow', 'MediaCard', 'Txt']) {
  component(`./components/${file}.tsx`, { default: file })
}

const { default: LibraryScreen } = await import('./screens/LibraryScreen.tsx')

type Footer = ReactElement<{ title: string; trailing: ReactElement<{ onPress: () => void }> }>

test('a next page that did not load asks for a retry and is not asked for again by scrolling', async (t) => {
  const root = createRoot()
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => root.render(React.createElement(LibraryScreen, { navigation: {}, route: { params: { libraryId: 'films', name: 'Films', libraryType: 'movies' } } } as never)))
  const grid = () => root.container.queryAll((node) => node.type === 'browse/PosterGrid')[0].props
  const shown = () => grid().items.map((entry: { item: { id: string } }) => entry.item.id)
  assert.deepEqual(shown(), ['film 1'])
  broken = true
  await act(async () => grid().onEndReached())
  await act(async () => grid().onEndReached?.())
  assert.deepEqual(asked, [1, 2])
  assert.deepEqual(shown(), ['film 1'])
  assert.equal((grid().footer as Footer).props.title, 'grid.loadFailed')
  broken = false
  await act(async () => (grid().footer as Footer).props.trailing.props.onPress())
  assert.deepEqual(shown(), ['film 1', 'film 2'])
  assert.equal(grid().footer, null)
  await act(async () => grid().onEndReached())
  assert.deepEqual(asked, [1, 2, 2, 3])
})
