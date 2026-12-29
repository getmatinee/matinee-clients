// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the lengths a remote steps the autoplay countdown through

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stepCountdown } from './countdownSteps.ts'

test('the countdown steps to the next length and stops at the ends', () => {
  const cases: Array<{ name: string; from: number; direction: -1 | 1; want: number }> = [
    { name: 'up from the default', from: 10, direction: 1, want: 15 },
    { name: 'down from the default', from: 10, direction: -1, want: 5 },
    { name: 'up from a length the web app stored between two steps', from: 12, direction: 1, want: 15 },
    { name: 'down from a length between two steps', from: 12, direction: -1, want: 10 },
    { name: 'up at the longest', from: 60, direction: 1, want: 60 },
    { name: 'down at the shortest', from: 3, direction: -1, want: 3 },
  ]
  for (const c of cases) {
    assert.equal(stepCountdown(c.from, c.direction), c.want, c.name)
  }
})
