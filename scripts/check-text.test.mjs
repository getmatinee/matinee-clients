// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Covers the text rules with a failing and a passing source for each
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scanText } from './check-text.mjs'

const rules = (source, rel = 'src/screens/Example.tsx') => scanText(source, rel).map((f) => f.rule)

test('a raw Text import is reported outside the wrapper', () => {
  const source = "import { Pressable, Text, View } from 'react-native'"
  assert.deepEqual(rules(source), ['raw-text'])
  assert.deepEqual(rules(source, 'src/components/Txt.tsx'), [])
})

test('a multi-line import and an aliased Text are reported too', () => {
  assert.deepEqual(rules("import {\n  Pressable,\n  Text,\n} from 'react-native'"), ['raw-text'])
  assert.deepEqual(rules("import { Text as RNText } from 'react-native'"), ['raw-text'])
})

test('TextInput and the text types pass', () => {
  assert.deepEqual(rules("import { TextInput, type TextProps, type TextStyle } from 'react-native'"), [])
})

test('a font literal is reported outside the theme', () => {
  assert.deepEqual(rules('  label: { color: colors.text, fontSize: 15 },'), ['font-literal'])
  assert.deepEqual(rules("  label: { fontFamily: 'Roboto' },"), ['font-literal'])
  assert.deepEqual(rules('  hero: { fontFamily: fonts.semibold, fontSize: 44 },', 'src/theme.ts'), [])
  assert.deepEqual(rules('        weight ? { fontFamily: fonts[weight] } : null,', 'src/components/Txt.tsx'), [])
})

test('spreading a text role passes', () => {
  assert.deepEqual(rules('  inner: { ...textStyles.body, paddingHorizontal: space.md },'), [])
})

test('findings come back in line order', () => {
  const source = "const a = { fontSize: 12 }\nimport { Text } from 'react-native'"
  assert.deepEqual(scanText(source, 'src/x.tsx').map((f) => f.line), [1, 2])
})

test('a translation key the TV map lacks is reported, a mapped one passes', () => {
  const keys = new Set(['common.cancel'])
  const source = "<FocusButton label={t('common.cancel')} />\n<FocusButton label={t('exit.close')} />"
  assert.deepEqual(scanText(source, 'App.tsx', keys).map((f) => [f.line, f.rule]), [[2, 'unknown-key']])
  assert.deepEqual(scanText(source, 'App.tsx').map((f) => f.rule), [])
})
