// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Screens and components write a length as a token or as a design size inside dp, which is what doubles it on Apple TV

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const app = new URL('../', import.meta.url)
// The token modules build lengths from design sizes themselves, qualityRungs holds video pixel heights, and setupPage is CSS for a phone browser
const NOT_LAYOUT = /^(theme|layout|scale|qualityRungs|setupPage)\.ts$|\.test\.ts$/
const files = ['App.tsx', ...readdirSync(new URL('src/', app), { recursive: true }).filter((path) => /\.tsx?$/.test(path) && !NOT_LAYOUT.test(path) && !path.startsWith('phone/')).map((path) => `src/${path}`)]
const lines = files.flatMap((path) =>
  readFileSync(new URL(path, app), 'utf8')
    .split('\n')
    .map((text, index) => ({ at: `${path}:${index + 1}`, text })),
)

const SCALED = /\bdp\(-?[\d.]+\)/g
const LENGTH = String.raw`\b(?:width|height|minWidth|minHeight|maxWidth|maxHeight|top|left|right|bottom|start|end|inset\w*|margin\w*|padding\w*|gap|rowGap|columnGap|flexBasis|border\w*Radius|border\w*Width|shadowRadius|fontSize|lineHeight|letterSpacing|translate[XY]|hitSlop|size|diameter|itemWidth|const \w*(?:Width|Height|Size))\s*[:=](?!=)`
const RAW_LENGTH = new RegExp(String.raw`${LENGTH}\s*\{?-?[1-9]`)
// Reads on to the next comma before any parenthesis and finds a number that is added, chosen by a ternary or clamped, which a ratio or a count never is
const RAW_IN_EXPRESSION = new RegExp(String.raw`${LENGTH}(?:[^,;(]|\(.*?)*?(?:[?:+-]\s*|Math\.(?:min|max)\(\s*)[1-9]\d*\b(?!\s*[*/%.])`)
const RAW_CONSTANT = /\bconst \w*(WIDTH|HEIGHT|PAD)\b.*\d/

const raw = (text) => RAW_LENGTH.test(text) || RAW_IN_EXPRESSION.test(text) || RAW_CONSTANT.test(text)

function offenders(rule) {
  return lines.filter(({ text }) => rule(text.replace(SCALED, ''))).map(({ at }) => at)
}

test('no screen, component or hook writes a length outside dp', () => {
  assert.deepEqual(offenders(raw), [])
})

test('dp wraps a written number, never a token or a measured value', () => {
  assert.deepEqual(offenders((text) => /\bdp\(/.test(text)), [])
})

test('the scan sees a raw length in every place one has been written', () => {
  const missed = [
    'fontSize: 20,',
    'lineHeight: 28,',
    'borderTopLeftRadius: 8,',
    'rowGap: 4,',
    'transform: [{ translateY: -12 }]',
    'hitSlop={12}',
    'width: wide ? 300 : 200,',
    'style={{ left: x - 7 }}',
    'const coverSize = Math.min(300, height - 290)',
    'const coverSize = Math.max(dp(180), Math.min(dp(300), height - 340))',
    'const ROW_HEIGHT = 56',
  ].filter((text) => !raw(text.replace(SCALED, '')))
  const refused = [
    'flex: 1,',
    'top: 0,',
    'aspectRatio: 2 / 3,',
    'width: width * 1.5,',
    'height: Math.round(height * 0.45),',
    'borderRadius: diameter / 2,',
    'width: `${100 / columns}%`,',
    'end={{ x: 0, y: 1 }}',
    'const moduleSize = size / (matrix.length + QUIET_MODULES * 2)',
    'const queueWidth = Math.min(dp(300), Math.round(width * 0.24))',
    'width == null ? { aspectRatio: square ? 1 : 2 / 3 } : { width, height: square ? width : Math.round(width * 1.5) }',
    '{ width, opacity: visible ? 1 : 0 }',
  ].filter((text) => raw(text.replace(SCALED, '')))
  assert.deepEqual({ missed, refused }, { missed: [], refused: [] })
})
