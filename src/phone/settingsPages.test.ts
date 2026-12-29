// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Rows of the settings on the More tab and the state each one shows

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { catalogs } from '../i18n.catalogs.ts'
import type { AccountDetails } from './api/account.ts'

const here = (path: string) => new URL(path, import.meta.url).href
test.mock.module(here('../i18n.ts'), { exports: { t: (key: string) => key, getLanguageTag: () => 'en-US', timeFormatOptions: () => ({}) } })
test.mock.module(here('../trackLanguage.ts'), { exports: { languageName: (code: string) => `name of ${code}` } })

const { SETTINGS_PAGES, settingsStates } = await import('./components/account/settingsPages.ts')

const t = (key: string) => key
const account = (over: Partial<AccountDetails>) => ({ preferred_audio_language: null, kids_profile_enabled: false, ...over }) as AccountDetails

test('every settings page has one row, and its name reads differently from the others', () => {
  const type = readFileSync(new URL('./navigation.ts', import.meta.url), 'utf8').match(/type SettingsPage = (.+)/)?.[1] ?? ''
  const pages = [...type.matchAll(/'(\w+)'/g)].map((match) => match[1])
  assert.deepEqual(SETTINGS_PAGES.map((entry) => entry.page).sort(), pages.sort())
  for (const [locale, texts] of Object.entries(catalogs)) {
    assert.equal(new Set(SETTINGS_PAGES.map((entry) => texts[entry.labelKey] ?? '')).size, SETTINGS_PAGES.length, locale)
  }
})

test('a row stays blank until its value is known and never guesses one', () => {
  const blank = settingsStates(t, { account: null, devices: null, wifiOnly: null, version: '2.3.0' })
  assert.deepEqual(blank, { languages: undefined, downloads: undefined, devices: undefined, kids: undefined, about: '2.3.0' })
})

test('the rows say what is set', () => {
  const known = { devices: 2, wifiOnly: true, version: '2.3.0' }
  const states = settingsStates(t, { ...known, account: account({ preferred_audio_language: 'de', kids_profile_enabled: true }) })
  assert.deepEqual(states, { languages: 'name of de', downloads: 'downloads.wifiOnlyState', devices: '2', kids: 'kids.allowedState', about: '2.3.0' })
  assert.equal(settingsStates(t, { ...known, wifiOnly: false, account: account({}) }).downloads, undefined)
  assert.equal(settingsStates(t, { ...known, account: account({}) }).kids, 'common.off')
  assert.equal(settingsStates(t, { ...known, account: account({ preferred_audio_language: 'original' }) }).languages, 'common.originalLanguage')
})
