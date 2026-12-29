// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The rules behind the player's track menus, what a viewer is offered and which track a choice enables

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAudioOptions,
  buildSubtitleOptions,
  channelLabel,
  languageKey,
  languageName,
  fallbackAudioOption,
  optionForLanguage,
  languageOfKey,
  type PlayerTrack,
} from './trackLanguage.ts'
import type { MediaFileAudioTrack } from './api.ts'

test('every ISO 639 spelling of one language shares a key', () => {
  assert.equal(languageKey('ger'), languageKey('deu'))
  assert.equal(languageKey('fre'), languageKey('fra'))
  assert.equal(languageKey('fr'), languageKey('fre'))
  assert.notEqual(languageKey('ger'), languageKey('eng'))
  assert.equal(languageKey('und'), '')
})

test('a track is named in its own language', () => {
  assert.equal(languageName('ger'), 'Deutsch')
  assert.equal(languageName('deu'), 'Deutsch')
  assert.equal(languageName('und'), '')
})

test('channel layouts read as a viewer expects', () => {
  assert.equal(channelLabel('5.1(side)'), '5.1')
  assert.equal(channelLabel('stereo'), '')
  assert.equal(channelLabel('mono'), 'Mono')
  assert.equal(channelLabel(null), '')
})

// The player reports no channel count, so the file's rows, in the same container order, supply it
test('an audio option carries the language and the layout', () => {
  const options = buildAudioOptions(
    [
      { index: 0, language: 'ger', selected: true },
      { index: 1, language: 'eng' },
    ],
    [
      { language: 'ger', channels: '5.1(side)' },
      { language: 'eng', channels: '5.1(side)' },
    ],
  )
  assert.deepEqual(
    options.map((o) => o.label),
    ['Deutsch 5.1', 'English 5.1'],
  )
  assert.deepEqual(options[0].selection, { type: 'language', value: 'ger' })
})

// Two tracks of one language, like German AC-3 next to German DTS, so the position decides
test('a shared language falls back to the index', () => {
  const options = buildAudioOptions([
    { index: 0, language: 'ger', selected: true },
    { index: 1, language: 'ger' },
    { index: 2, language: 'eng' },
  ])
  assert.deepEqual(options[0].selection, { type: 'index', value: 0 })
  assert.deepEqual(options[1].selection, { type: 'index', value: 1 })
  assert.deepEqual(options[2].selection, { type: 'language', value: 'eng' })
})

test('a track without a language falls back to the index', () => {
  const options = buildAudioOptions([{ index: 0 }, { index: 1, language: 'eng' }])
  assert.deepEqual(options[0].selection, { type: 'index', value: 0 })
})

test('a nameless track is numbered, and a layout title gets no layout suffix', () => {
  const options = buildAudioOptions(
    [
      { index: 0 },
      { index: 1, title: 'Stereo' },
      { index: 2, title: 'Commentary' },
    ],
    [{ channels: 'stereo' }, { channels: '5.1' }, { channels: '5.1' }],
  )
  assert.deepEqual(
    options.map((o) => o.label),
    ['Audio 1', 'Stereo', 'Commentary 5.1'],
  )
  const subs = buildSubtitleOptions({ renditions: [{ index: 0, language: '', title: '' }, { index: 1, language: '', title: 'Signs' }] })
  assert.deepEqual(
    subs.map((o) => o.label),
    ['Subtitle 1', 'Signs'],
  )
})

test('an unnamed language tag falls back to what the file said', () => {
  assert.equal(languageName('xx'), 'XX')
  assert.equal(languageName('Klingon'), 'Klingon')
})

// Forced tracks show text only over foreign speech and signs, so a viewer must see why one stays blank
test('a forced subtitle says so', () => {
  const options = buildSubtitleOptions({ renditions: [{ index: 0, language: 'ger', title: '', forced: true }] })
  assert.match(options[0].label, /^Deutsch \(/)
  const plain = buildSubtitleOptions({ renditions: [{ index: 0, language: 'ger', title: '' }] })
  assert.equal(plain[0].label, 'Deutsch')
})

// The server picks the track, so these only prove its answer lands on the right option and reports back as a language
test('the server answer is applied to the matching option', () => {
  const options = buildAudioOptions([
    { index: 0, language: 'ger' },
    { index: 1, language: 'eng' },
  ])
  assert.equal(optionForLanguage(options, 'eng'), options[1].key)
  // Either ISO spelling of the answer finds its track
  assert.equal(optionForLanguage(options, 'deu'), options[0].key)
  // Languages this file does not carry select nothing rather than a guess
  assert.equal(optionForLanguage(options, 'jpn'), '')
  assert.equal(optionForLanguage(options, ''), '')
})

test('a chosen option reports its language for the series memory', () => {
  const options = buildSubtitleOptions({ renditions: [{ index: 0, language: 'pol', title: '' }] })
  assert.equal(languageOfKey(options, options[0].key), 'pol')
  // "Off" is a decision, stored as the empty string
  assert.equal(languageOfKey(options, ''), '')
})

// Forced and full tracks can share a language, so the answer's kind decides which one a match means
test('the forced flag picks between two tracks of one language', () => {
  const options = buildSubtitleOptions({ renditions: [
    { index: 0, language: 'ger', title: '', forced: true },
    { index: 1, language: 'ger', title: '' },
  ] })
  assert.equal(optionForLanguage(options, 'ger', true), options[0].key)
  assert.equal(optionForLanguage(options, 'ger', false), options[1].key)
})

// When the answer names no track of this file, the menu still shows a concrete choice rather than nothing
test('audio falls back to the container default, then the first track', () => {
  const withDefault = buildAudioOptions([
    { index: 0, language: 'ger' },
    { index: 1, language: 'eng', selected: true },
  ])
  assert.equal(fallbackAudioOption(withDefault), withDefault[1].key)
  const plain = buildAudioOptions([{ index: 0, language: 'ger' }, { index: 1, language: 'eng' }])
  assert.equal(fallbackAudioOption(plain), plain[0].key)
  assert.equal(fallbackAudioOption([]), '')
})

test('text and bitmap preferences distinguish forced tracks and exclude disabled tracks', () => {
  const options = buildSubtitleOptions({ fileTracks: [
    { track_index: 3, language: 'ger', playable: true, burn_in: true, forced_track: true },
    { track_index: 4, language: 'ger', playable: true, forced_track: true },
    { track_index: 5, language: 'eng', playable: false, burn_in: true },
  ] })
  assert.deepEqual(options.map((option) => option.key), ['sub-4', 'burn:3'])
  assert.equal(optionForLanguage(options, 'ger', true), 'sub-4')
  assert.equal(optionForLanguage(options, 'ger', false), '')
  assert.equal(options[1].burnSubtitleIndex, 3)
})

test('the forced flag follows the session renditions despite bitmap index gaps', () => {
  const options = buildSubtitleOptions({
    renditions: [{ index: 1, language: 'eng', title: 'English', forced: false }, { index: 3, language: 'eng', title: 'English', forced: true }],
  })
  assert.equal(optionForLanguage(options, 'eng', true), 'sub-3')
  assert.equal(optionForLanguage(options, 'eng', false), 'sub-1')
})

test('an audio track is named by the language the file lists first', () => {
  const options = buildAudioOptions([{ index: 0, language: 'eng' }], [{ language: 'ger' }])
  assert.equal(options[0].label, 'Deutsch')
  assert.equal(options[0].language, 'ger')
})

test('a downloaded file names its audio by the language it holds, never by its position in the source', () => {
  const source: MediaFileAudioTrack[] = [
    { track_index: 1, language: 'eng', channels: '5.1(side)', default_track: true },
    { track_index: 2, language: 'ger', channels: '5.1(side)' },
    { track_index: 3, language: 'ger', channels: 'stereo' },
  ]
  const cases: Array<{ name: string; tracks: PlayerTrack[]; rows?: MediaFileAudioTrack[]; download?: { audioLang?: string }; labels: string[]; languages: string[] }> = [
    { name: 'German kept from English and German', tracks: [{ index: 0, language: 'ger' }], rows: source.slice(0, 2), download: { audioLang: 'ger' }, labels: ['Deutsch 5.1'], languages: ['ger'] },
    { name: 'untagged stream named by the language the download asked for', tracks: [{ index: 0 }], rows: source.slice(0, 2), download: { audioLang: 'deu' }, labels: ['Deutsch 5.1'], languages: ['ger'] },
    { name: 'download saved without source rows', tracks: [{ index: 0 }], rows: [], download: { audioLang: 'ger' }, labels: ['Deutsch'], languages: ['ger'] },
    { name: 'two German streams pair with the German rows in order', tracks: [{ index: 0, language: 'ger' }, { index: 1, language: 'ger' }], rows: source, download: {}, labels: ['Deutsch 5.1', 'Deutsch'], languages: ['ger', 'ger'] },
    { name: 'untagged stream without a requested language gets no guess', tracks: [{ index: 0 }], rows: source, download: {}, labels: ['Audio 1'], languages: [''] },
    { name: 'download that kept every stream pairs by position', tracks: [{ index: 0, language: 'eng' }, { index: 1, language: 'ger' }, { index: 2, language: 'ger' }], rows: source, download: { audioLang: 'ger' }, labels: ['English 5.1', 'Deutsch 5.1', 'Deutsch'], languages: ['eng', 'ger', 'ger'] },
    { name: 'episode without the requested language keeps the source default it was rendered with', tracks: [{ index: 0, language: 'eng' }], rows: [{ language: 'eng', channels: 'stereo', default_track: true }], download: { audioLang: 'ger' }, labels: ['English'], languages: ['eng'] },
    { name: 'untagged stream of a source without the requested language is its only row', tracks: [{ index: 0 }], rows: [{ language: 'eng', channels: '5.1(side)', default_track: true }], download: { audioLang: 'ger' }, labels: ['English 5.1'], languages: ['eng'] },
    { name: 'stream tagged in another language than the request pairs with its own row', tracks: [{ index: 0, language: 'eng' }], rows: [{ language: 'eng', channels: '5.1(side)' }, { language: 'ger', channels: 'stereo' }], download: { audioLang: 'ger' }, labels: ['English 5.1'], languages: ['eng'] },
    { name: 'kept language with several rows names the default one the server picked', tracks: [{ index: 0, language: 'ger' }], rows: [source[0], { ...source[1], default_track: false }, { ...source[2], default_track: true }], download: { audioLang: 'ger' }, labels: ['Deutsch'], languages: ['ger'] },
  ]
  for (const { name, tracks, rows, download, labels, languages } of cases) {
    const options = buildAudioOptions(tracks, rows, download)
    assert.deepEqual(options.map((option) => option.label), labels, name)
    assert.deepEqual(options.map((option) => option.language), languages, name)
  }
})

test('a stream pairs its tracks with the file rows by position even when it reports fewer', () => {
  const options = buildAudioOptions([{ index: 0, language: 'ger' }], [{ language: 'eng', channels: '5.1(side)' }, { language: 'ger', channels: 'stereo' }])
  assert.equal(options[0].label, 'English 5.1')
  assert.equal(options[0].language, 'eng')
})

test('a forced subtitle without a language name carries no forced suffix', () => {
  const options = buildSubtitleOptions({ renditions: [{ index: 0, language: '', title: 'Signs', forced: true }] })
  assert.equal(options[0].label, 'Signs')
})
