// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the watchlist button

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let answer = async () => []
const asked = []
test.mock.module(new URL('../src/api.ts', import.meta.url).href, { exports: { getUserListsFor: (id) => { asked.push(id); return answer(id) } } })
const { useInWatchlists } = await import('../src/hooks/useInWatchlists.ts')

let shown
function Probe({ id, open }) {
  shown = useInWatchlists(id, open)
  return null
}

async function mount(t) {
  asked.length = 0
  const root = createRoot()
  t.after(async () => { await act(async () => root.unmount()) })
  return (id, open = false) => act(async () => root.render(React.createElement(Probe, { id, open })))
}

test('the button follows the lists of the title and is asked again once the sheet closes', async (t) => {
  let contains = false
  answer = async () => [{ contains: false }, { contains }]
  const render = await mount(t)
  await render('film')
  assert.equal(shown, false)
  await render('film', true)
  contains = true
  assert.deepEqual(asked, ['film'], 'nothing is asked while the sheet is open')
  await render('film', false)
  assert.equal(shown, true)
  assert.deepEqual(asked, ['film', 'film'])
})

test('a late answer for the title before does not reach the next one', async (t) => {
  const waiting = {}
  answer = (id) => new Promise((resolve) => { waiting[id] = resolve })
  const render = await mount(t)
  await render('first')
  await render('second')
  await act(async () => waiting.second([{ contains: false }]))
  await act(async () => waiting.first([{ contains: true }]))
  assert.equal(shown, false)
})

test('a title whose lists cannot be read does not keep the answer of the one before', async (t) => {
  answer = async (id) => { if (id === 'broken') throw new Error('offline'); return [{ contains: true }] }
  const render = await mount(t)
  await render('film')
  assert.equal(shown, true)
  await render('broken')
  assert.equal(shown, false)
})
