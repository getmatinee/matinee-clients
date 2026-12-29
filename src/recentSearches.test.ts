// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Order, limit and storage of the last searches a profile keeps on the device

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const here = (path: string) => new URL(path, import.meta.url).href
const device = new Map<string, string>()
let account = 'server|anna'
test.mock.module(here('./api.ts'), { exports: { connectionScope: () => account } })
test.mock.module(here('./durableStorage.ts'), {
  exports: {
    default: {
      get: async (key: string) => device.get(key) ?? null,
      set: async (key: string, value: string | null) => { value === null ? device.delete(key) : device.set(key, value) },
    },
  },
})

const { parseSearches, useRecentSearches, withSearch } = await import('./recentSearches.ts')

test('the newest search leads, a repeated one moves up and the list stays short', () => {
  assert.deepEqual(withSearch(['Bach', 'Dune'], ' dune '), ['dune', 'Bach'])
  assert.deepEqual(withSearch(['Bach'], '  '), ['Bach'])
  assert.equal(withSearch(Array.from({ length: 8 }, (_, index) => `q${index}`), 'new').length, 8)
})

test('a damaged entry on the device reads as no searches', () => {
  assert.deepEqual(parseSearches('{"a":1}'), [])
  assert.deepEqual(parseSearches('broken'), [])
  assert.deepEqual(parseSearches('["Bach", 4]'), ['Bach'])
})

test('a profile never sees the searches of another one on the same device, and kids mode none of its own account', async (t) => {
  let recent = {} as ReturnType<typeof useRecentSearches>
  let kidsMode = false
  const Page = () => {
    recent = useRecentSearches(kidsMode)
    return null
  }
  const root = createRoot()
  t.after(async () => { await act(async () => root.unmount()) })
  const show = () => act(async () => root.render(React.createElement(Page)))
  await show()
  await act(async () => recent.remember('Bach'))
  await act(async () => recent.remember('Dune'))
  account = 'server|ben'
  await show()
  assert.deepEqual(recent.searches, [])
  account = 'server|anna'
  await show()
  assert.deepEqual(recent.searches, ['Dune', 'Bach'])
  kidsMode = true
  await show()
  assert.deepEqual(recent.searches, [], 'a child does not read what the adult searched')
  kidsMode = false
  await show()
  await act(async () => recent.forget('Dune'))
  assert.deepEqual(recent.searches, ['Bach'])
  await act(async () => recent.forget())
  assert.deepEqual(recent.searches, [])
  assert.equal(device.size, 0)
})
