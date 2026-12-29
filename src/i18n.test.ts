// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the start language

import assert from 'node:assert/strict'
import test from 'node:test'

const stored = new Map<string, string>()
test.mock.module('@react-native-async-storage/async-storage', { exports: { default: {
  getItem: async (key: string) => stored.get(key) ?? null,
  setItem: async (key: string, value: string) => { stored.set(key, value) },
} } })
const { getLocale, loadStoredLocale, localeOfDevice, setLocale } = await import('./i18n.ts')

const systemFormat = Intl.DateTimeFormat
function deviceSpeaks(tag: string) {
  Intl.DateTimeFormat = function () { return { resolvedOptions: () => ({ locale: tag }) } } as unknown as typeof Intl.DateTimeFormat
}
test.after(() => { Intl.DateTimeFormat = systemFormat })

test('a device language starts in its own catalog, and German for Switzerland in German rather than Bernese German', () => {
  const cases: [string, string][] = [
    ['de-CH', 'de_DE'], ['de_CH', 'de_DE'], ['de-DE', 'de_DE'], ['de-AT', 'de_DE'], ['de', 'de_DE'],
    ['fr-CH', 'fr_FR'], ['it-CH', 'it_IT'], ['es-MX', 'es_ES'], ['en-GB', 'en_US'], ['pt-BR', 'en_US'], ['', 'en_US'],
  ]
  for (const [tag, locale] of cases) assert.equal(localeOfDevice(tag), locale, tag)
})

test('a fresh install on a Swiss German device shows German and stores nothing', async () => {
  stored.clear()
  deviceSpeaks('de-CH')
  assert.equal(await loadStoredLocale(), null)
  assert.equal(getLocale(), 'de_DE')
  assert.equal(stored.size, 0)
})

test('Bernese German that was chosen stays, whatever the device speaks', async () => {
  stored.clear()
  setLocale('de_CH')
  deviceSpeaks('fr-FR')
  assert.equal(await loadStoredLocale(), 'de_CH')
  assert.equal(getLocale(), 'de_CH')
})
