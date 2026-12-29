// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for track languages on Hermes, which has no Intl.DisplayNames

import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAudioOptions, buildSubtitleOptions, languageKey, languageName, optionForLanguage } from './trackLanguage.ts'

const CODES = ['eng', 'ger', 'deu', 'de', 'fre', 'fra', 'ita', 'spa', 'por', 'pt-BR', 'dut', 'swe', 'nor', 'dan', 'fin', 'pol', 'cze', 'hun', 'gre', 'tur', 'rus', 'ukr', 'ara', 'heb', 'iw', 'hin', 'tha', 'jpn', 'kor', 'chi', 'zho', 'yue', 'fil', 'tl', 'und', 'zxx', 'qaa']

function withoutIntl<T>(run: () => T): T {
  const saved = ['DisplayNames', 'Locale'].map((name) => [name, Object.getOwnPropertyDescriptor(Intl, name)] as const)
  for (const [name] of saved) Reflect.deleteProperty(Intl, name)
  try {
    return run()
  } finally {
    for (const [name, descriptor] of saved) if (descriptor) Object.defineProperty(Intl, name, descriptor)
  }
}

test('without Intl, ger, deu and de share one key and every one reads "Deutsch"', () => {
  withoutIntl(() => {
    assert.equal(typeof (Intl as { DisplayNames?: unknown }).DisplayNames, 'undefined', 'the engine is simulated')
    assert.deepEqual(['ger', 'deu', 'de', 'DE'].map(languageKey), ['de', 'de', 'de', 'de'])
    assert.deepEqual(['ger', 'deu', 'de'].map(languageName), ['Deutsch', 'Deutsch', 'Deutsch'])
    assert.equal(languageName('eng'), 'English')
    assert.equal(languageName('und'), '')
  })
})

test('the table names a track the way Intl does in a browser', () => {
  const browser = CODES.map((code) => [code, languageName(code), languageKey(code)])
  const hermes = withoutIntl(() => CODES.map((code) => [code, languageName(code), languageKey(code)]))
  const regional = (code: string) => code.includes('-')
  assert.deepEqual(hermes.filter(([code]) => !regional(code)), browser.filter(([code]) => !regional(code)))
  assert.deepEqual(withoutIntl(() => languageName('pt-BR')), 'português', 'a region tag gets the language name without the region')
})

test('a stored de preference picks the ger or deu track on the phone and the TV, which share this choice', () => {
  withoutIntl(() => {
    const subtitles = buildSubtitleOptions({ renditions: [
      { index: 0, language: 'eng', title: 'English' },
      { index: 1, language: 'ger', title: 'Deutsch' },
    ] })
    assert.equal(optionForLanguage(subtitles, 'de'), 'sub-1')
    assert.deepEqual(subtitles.map((option) => option.label), ['English', 'Deutsch'])
    const audio = buildAudioOptions([{ index: 0, language: 'eng', selected: true }, { index: 1, language: 'deu' }])
    assert.equal(optionForLanguage(audio, 'de'), 'audio-1')
    assert.equal(optionForLanguage(audio, 'ger'), 'audio-1')
    assert.equal(optionForLanguage(audio, 'fr'), '')
  })
})
