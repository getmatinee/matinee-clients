// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for font files and text sizes

import assert from 'node:assert/strict'
import test from 'node:test'

import { fonts, textStyles } from './theme.ts'

test('every role uses a font file the apps load', () => {
  const loaded = new Set(Object.values(fonts))
  for (const [role, style] of Object.entries(textStyles)) assert.ok(loaded.has(style.fontFamily), `${role} uses ${style.fontFamily}`)
})

test('the weights are four distinct font files', () => {
  assert.equal(new Set(Object.values(fonts)).size, 4)
})

test('roles stay readable from the couch', () => {
  for (const [role, style] of Object.entries(textStyles)) {
    assert.ok(style.fontSize >= 15, `${role} is ${style.fontSize}px`)
    assert.ok(style.lineHeight > style.fontSize, `${role} has no leading`)
  }
  assert.ok(textStyles.body.fontSize >= 17)
  assert.ok(textStyles.secondary.fontSize >= 17)
})
