// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Every app reports itself in the shape every other client uses, so the admin panel needs no rule of its own and a phone never shows up as a TV

import assert from 'node:assert/strict'
import test from 'node:test'
import { deviceIdentityFrom, handheldForm, systemVersion } from './deviceIdentity.ts'

test('an Android TV is named by its model and carries its system and app version', () => {
  assert.deepEqual(deviceIdentityFrom('tv', 'android', 'SHIELD Android TV', '14', '2.2.1'), {
    name: 'Android TV (SHIELD Android TV)',
    form_factor: 'tv',
    platform: 'Android TV',
    model: 'SHIELD Android TV',
    os_version: '14',
    app_version: '2.2.1',
  })
})

test('an Apple TV without a model is named by its platform alone', () => {
  assert.deepEqual(deviceIdentityFrom('tv', 'ios', '', '18.2', '2.2.1'), {
    name: 'Apple TV',
    form_factor: 'tv',
    platform: 'tvOS',
    model: '',
    os_version: '18.2',
    app_version: '2.2.1',
  })
})

test('phones and tablets report the platform and form factor the server reads from their user agent', () => {
  const cases: [string, Parameters<typeof deviceIdentityFrom>, string, string, string][] = [
    ['Android phone', ['phone', 'android', 'Pixel 8', '15', '2.3.0'], 'Android phone (Pixel 8)', 'Android', 'phone'],
    ['Android tablet', ['tablet', 'android', 'SM-X710', '14', '2.3.0'], 'Android tablet (SM-X710)', 'Android', 'tablet'],
    ['iPhone', ['phone', 'ios', '', '18.1', '2.3.0'], 'iPhone', 'iOS', 'phone'],
    ['iPad', ['tablet', 'ios', '', '18.1', '2.3.0'], 'iPad', 'iPadOS', 'tablet'],
  ]
  for (const [label, args, name, platform, form] of cases) {
    const identity = deviceIdentityFrom(...args)
    assert.equal(identity.name, name, label)
    assert.equal(identity.platform, platform, label)
    assert.equal(identity.form_factor, form, label)
    assert.doesNotMatch(identity.name, /TV/, `${label} never calls itself a TV`)
  }
})

test('a handheld is a tablet from 600 dp on its shorter side, or when iOS says iPad', () => {
  assert.equal(handheldForm('android', false, 411), 'phone')
  assert.equal(handheldForm('android', false, 599), 'phone')
  assert.equal(handheldForm('android', false, 600), 'tablet')
  assert.equal(handheldForm('ios', false, 1024), 'phone', 'iOS goes by the idiom, not the size')
  assert.equal(handheldForm('ios', true, 744), 'tablet')
})

test('an Android device reports its release rather than its API level, and Apple its version', () => {
  assert.equal(systemVersion('android', '14', 34), '14')
  assert.equal(systemVersion('android', undefined, 34), '34')
  assert.equal(systemVersion('ios', undefined, '18.2'), '18.2')
})
