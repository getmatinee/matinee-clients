// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Chapter names without the number the row shows already

import assert from 'node:assert/strict'
import test from 'node:test'
import { chapterName } from './chapterName.ts'

test('a chapter loses only its own number in front, with a separator behind it', () => {
  const cases: [string, number, string][] = [
    ['03-Jonathan Harker\'s Journal', 3, 'Jonathan Harker\'s Journal'],
    ['3. The Coach', 3, 'The Coach'],
    ['03-Jonathan Harker\'s Journal', 4, '03-Jonathan Harker\'s Journal'],
    ['1984', 1984, '1984'],
    ['1.5 Metres', 1, '1.5 Metres'],
    ['99 Balloons', 99, '99 Balloons'],
    ['3.', 3, '3.'],
  ]
  for (const [title, number, shown] of cases) assert.equal(chapterName(title, number), shown, title)
})
