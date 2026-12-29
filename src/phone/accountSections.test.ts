// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Drives the account pieces that ask the server, a failed call must not read like a wrong PIN or an empty list

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act, type ReactElement, type ReactNode } from 'react'
import { createRoot, type TestInstance } from 'test-renderer'
import { apiResponseError } from '../apiError.ts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const here = (path: string) => new URL(path, import.meta.url).href
const offline = new TypeError('Network request failed')
const saved: { library_ids?: string[] }[] = []
let unlock: () => Promise<unknown> = async () => ({})
let signIns: () => Promise<unknown[]> = async () => []
let libraries: () => Promise<unknown[]> = async () => []

test.mock.module('react-native', { exports: { StyleSheet: { create: (styles: object) => styles }, View: 'View' } })
test.mock.module(here('../i18n.ts'), { exports: { t: (key: string) => key, getLanguageTag: () => 'en-US', timeFormatOptions: () => ({}) } })
test.mock.module(here('../api.ts'), { exports: { deactivateKidsMode: () => unlock(), getLibraries: () => libraries() } })
test.mock.module(here('./api/account.ts'), {
  exports: { listSignIns: () => signIns(), saveKids: async (payload: { library_ids?: string[] }) => { saved.push(payload); return payload } },
})
test.mock.module(here('./feedback.tsx'), { exports: { showToast: () => {} } })
for (const file of ['Section', 'Sheet']) {
  test.mock.module(here(`./components/${file}.tsx`), { exports: { default: ({ children }: { children: ReactNode }) => React.createElement(file, null, children) } })
}
test.mock.module(here('./components/ListRow.tsx'), {
  exports: { default: ({ trailing, ...row }: { trailing?: ReactNode }) => React.createElement('Row', row, trailing) },
})
for (const file of ['Button', 'IconButton', 'PinField', 'TextField', 'Txt']) {
  test.mock.module(here(`./components/${file}.tsx`), { exports: { default: file } })
}

const { default: KidsPinSheet } = await import('./components/account/KidsPinSheet.tsx')
const { default: KidsProfileSection } = await import('./components/account/KidsProfileSection.tsx')
const { default: SignInsSection } = await import('./components/account/SignInsSection.tsx')

const all = (root: TestInstance, type: string) => root.queryAll((node) => node.type === type)
const rows = (root: TestInstance) => all(root, 'Row').map((row) => row.props.title)
const press = (root: TestInstance, label: string) => act(async () => all(root, 'Button').find((button) => button.props.label === label)?.props.onPress())

async function mount(t: { after: (fn: () => Promise<void>) => void }, element: ReactElement) {
  const root = createRoot()
  await act(async () => root.render(element))
  t.after(async () => { await act(async () => root.unmount()) })
  return root.container
}

test('only the server calls an exit PIN wrong', async (t) => {
  const translate = (key: string) => `${key} translated`
  const cases: [string, Error, string][] = [
    ['a wrong PIN', apiResponseError(401, { error: 'Wrong PIN', code: 'kids.wrongPin' }, translate), 'kids.wrongPin translated'],
    ['too many tries', apiResponseError(429, { error: 'Too many attempts', code: 'errors.tooManyAttempts' }, translate), 'kids.tooManyAttempts'],
    ['no connection', offline, 'downloads.failedNetwork'],
    ['a proxy for a stopped server', apiResponseError(502, null, translate), 'downloads.failedNetwork'],
  ]
  const root = await mount(t, React.createElement(KidsPinSheet, { visible: true, onClose: () => {}, onUnlocked: () => {} }))
  for (const [name, error, message] of cases) {
    unlock = async () => { throw error }
    await act(async () => all(root, 'PinField')[0].props.onSubmit('123456'))
    assert.equal(all(root, 'PinField')[0].props.error, message, name)
  }
})

test('sign-ins that did not load are no empty history and load on a retry', async (t) => {
  signIns = async () => { throw offline }
  const root = await mount(t, React.createElement(SignInsSection))
  assert.deepEqual(rows(root), ['signIns.loadFailed'])
  signIns = async () => []
  await press(root, 'common.retry')
  assert.deepEqual(rows(root), ['signIns.empty'])
})

test('libraries that did not load are no empty server, and saving keeps the ones that were allowed', async (t) => {
  libraries = async () => { throw offline }
  const settings = { kids_profile_enabled: true, max_age: 12, library_ids: ['films'], pin_set: true }
  const root = await mount(t, React.createElement(KidsProfileSection, { settings, allowed: true, onAllowed: () => {}, onSaved: () => {} } as never))
  assert.ok(rows(root).includes('libraryActions.loadFailed'))
  await press(root, 'common.save')
  assert.deepEqual(saved.map((payload) => payload.library_ids), [['films']])
  libraries = async () => [{ id: 'films', name: 'Films' }]
  await press(root, 'common.retry')
  assert.ok(rows(root).includes('Films'))
  assert.ok(!rows(root).includes('libraryActions.loadFailed'))
})
