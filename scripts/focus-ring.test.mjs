// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Focusables build on FocusPressable, which owns the focus ring, so no component draws the ring or a raw Pressable itself

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const root = new URL('../src/', import.meta.url)
// The phone app under src/phone is touch-only and keeps none of the focus rules
const sources = readdirSync(root, { recursive: true })
  .filter((path) => path.endsWith('.tsx') && !path.startsWith('phone/'))
  .map((path) => ({ path, source: readFileSync(new URL(path, root), 'utf8') }))

// SeekBar blurs itself when the controls hide under it
const OWN_PRESSABLE = new Set(['components/FocusPressable.tsx', 'components/player/SeekBar.tsx'])
const OWN_RING = new Set(['components/FocusPressable.tsx'])

test('only FocusPressable and the listed exceptions render a raw Pressable', () => {
  const raw = sources.filter(({ path, source }) => !OWN_PRESSABLE.has(path) && /<Pressable\b/.test(source)).map(({ path }) => path)
  assert.deepEqual(raw, [])
})

test('no component writes the focused ring colour into its own styles', () => {
  const rings = sources
    .filter(({ path, source }) => !OWN_RING.has(path) && /\w*[fF]ocused\s*:\s*\{[^}]*borderColor:\s*colors\.primaryLight/.test(source))
    .map(({ path }) => path)
  assert.deepEqual(rings, [])
})
