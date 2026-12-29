// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Counts and pictures on the library tiles, which stay while the server is away and belong to one account

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import type { Library, MediaItem } from '../api.ts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const here = (path: string) => new URL(path, import.meta.url).href
let account = 'server|anna'
let answer: () => Promise<{ media: MediaItem[]; total: number }> = async () => ({ media: [], total: 0 })
test.mock.module(here('../api.ts'), { exports: { connectionScope: () => account, getLibraryMedia: () => answer() } })

const { useLibraryPreviews } = await import('./components/browse/useLibraryPreviews.ts')
const { tilePictures } = await import('./components/browse/model.ts')

const item = (over: Partial<MediaItem>) => over as MediaItem

test('one wide picture wins over covers, and a title without any picture leaves no gap', () => {
  const film = item({ id: 'film', poster_url: '/p1', backdrop_url: '/b1' })
  const album = item({ id: 'album', poster_url: '/p2' })
  const bare = item({ id: 'bare' })
  assert.deepEqual(tilePictures([album, film]), { wide: film, covers: [] })
  assert.deepEqual(tilePictures([bare, album]), { wide: undefined, covers: [album] })
  assert.deepEqual(tilePictures([bare]), { wide: undefined, covers: [] })
})

test('a tile keeps its last count while the server is away and never shows it to another account', async (t) => {
  const films = { id: 'films' } as Library
  let previewOf: ReturnType<typeof useLibraryPreviews> = () => undefined
  const Page = ({ libraries }: { libraries: Library[] }) => {
    previewOf = useLibraryPreviews(libraries)
    return null
  }
  const root = createRoot()
  t.after(async () => { await act(async () => root.unmount()) })
  const show = () => act(async () => root.render(React.createElement(Page, { libraries: [films] })))
  answer = async () => ({ media: [item({ id: 'film' })], total: 23 })
  await show()
  assert.equal(previewOf(films)?.total, 23)
  answer = async () => { throw new TypeError('Network request failed') }
  await show()
  assert.equal(previewOf(films)?.total, 23)
  account = 'server|ben'
  await show()
  assert.equal(previewOf(films), undefined)
})
