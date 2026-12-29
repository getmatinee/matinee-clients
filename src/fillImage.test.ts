// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for pictures that cover their parent

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))

function components(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return components(path)
    return entry.name.endsWith('.tsx') ? [path] : []
  })
}

// Finds the pictures with a bundled source whose style is the four edges, written inline or spread into a named style
export function edgeOnlyPictures(text: string): string[] {
  const bundled = [...text.matchAll(/const (\w+) = require\('[^']+\.(?:jpg|png)'\)/g)].map((match) => match[1])
  const source = new RegExp(`source=\\{(?:require\\(|loginPhoto\\(\\)|(?:${bundled.join('|') || '-'})\\})`)
  const found: string[] = []
  for (const [element] of text.matchAll(/<(?:Image|FadeImage)\b[^>]*>/g)) {
    if (!source.test(element)) continue
    if (/style=\{StyleSheet\.absoluteFill\}/.test(element)) found.push(element)
    for (const [, name] of element.matchAll(/styles\.(\w+)/g)) {
      const rule = new RegExp(`\\b${name}: \\{[^}]*\\.\\.\\.StyleSheet\\.absoluteFill`)
      if (rule.test(text)) found.push(element)
    }
  }
  return found
}

test('a bundled picture is never laid out with the four edges alone', () => {
  const offenders = components(root).flatMap((path) => edgeOnlyPictures(readFileSync(path, 'utf8')).map((element) => `${path}: ${element}`))
  assert.deepEqual(offenders, [])
})

test('the check sees an inline fill, a named style and a picture held in a constant', () => {
  assert.equal(edgeOnlyPictures(`<FadeImage source={require('a.jpg')} style={StyleSheet.absoluteFill} />`).length, 1)
  assert.equal(edgeOnlyPictures(`const PHOTO = require('../a.jpg')\n<Image source={PHOTO} style={StyleSheet.absoluteFill} />`).length, 1)
  assert.equal(edgeOnlyPictures(`<FadeImage source={loginPhoto()} style={styles.photo} />\nphoto: { ...StyleSheet.absoluteFill, transform: [] },`).length, 1)
  assert.equal(edgeOnlyPictures(`<FadeImage source={require('a.jpg')} style={fillImage} />`).length, 0)
  assert.equal(edgeOnlyPictures(`<Image source={{ uri }} style={StyleSheet.absoluteFill} />`).length, 0)
})
