// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the address of a profile picture

import assert from 'node:assert/strict'
import test from 'node:test'
import { profilePicture } from './profilePicture.ts'

test('a profile picture address joins the server of the account and nothing else', () => {
  const cases: [string, { baseUrl: string; avatarUrl?: string }, string | undefined][] = [
    ['a picture of the account', { baseUrl: 'https://media.test', avatarUrl: '/api/avatars/0123456789abcdef0123456789abcdef.jpg' }, 'https://media.test/api/avatars/0123456789abcdef0123456789abcdef.jpg'],
    ['an account without a picture', { baseUrl: 'https://media.test' }, undefined],
    ['a stored address of another host', { baseUrl: 'https://media.test', avatarUrl: 'https://elsewhere.test/a.jpg' }, undefined],
    ['a stored path of another route', { baseUrl: 'https://media.test', avatarUrl: '/api/assets?path=x' }, undefined],
    ['a host given as a path', { baseUrl: 'https://media.test', avatarUrl: '@elsewhere.test/api/avatars/a.jpg' }, undefined],
    ['no server', { baseUrl: '', avatarUrl: '/api/avatars/0123456789abcdef0123456789abcdef.jpg' }, undefined],
  ]
  for (const [name, profile, address] of cases) assert.equal(profilePicture(profile), address, name)
})
