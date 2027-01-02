// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Subtitles placed at the top of the picture stay clear of both rows of controls in portrait

import assert from 'node:assert/strict'
import test from 'node:test'
import { CHROME_BUTTON, topChromeHeight } from './chromeLayout.ts'

test('the top controls are one button high in landscape and two in portrait', () => {
  assert.equal(topChromeHeight(false), 8 + CHROME_BUTTON)
  assert.equal(topChromeHeight(true), 8 + CHROME_BUTTON + 4 + CHROME_BUTTON)
  assert.ok(topChromeHeight(true) > 72)
})
