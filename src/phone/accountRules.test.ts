// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The checks the account settings make before they call the server, from the kids PIN to the failure text shown

import assert from 'node:assert/strict'
import test from 'node:test'
import { apiResponseError } from '../apiError.ts'
import {
  clampAge,
  failureText,
  kidsPinProblem,
  pinComplete,
  pinDigits,
  profilePinFailureKey,
  selectedLibraryCount,
  serverLabel,
  showsAdultRows,
  toggleId,
} from './components/account/accountRules.ts'

test('a new PIN needs four to six digits and a matching confirmation', () => {
  assert.equal(kidsPinProblem('123', '123', false), 'kids.pinInvalid')
  assert.equal(kidsPinProblem('1234567', '1234567', false), 'kids.pinInvalid')
  assert.equal(kidsPinProblem('1234', '1243', false), 'kids.pinMismatch')
  assert.equal(kidsPinProblem('1234', '1234', false), null)
  assert.equal(kidsPinProblem('123456', '123456', true), null)
})

test('an empty PIN keeps a stored one and is refused when none is stored', () => {
  assert.equal(kidsPinProblem('', '', true), null)
  assert.equal(kidsPinProblem('', '', false), 'kids.pinRequired')
})

test('PIN input keeps digits only and stops at six', () => {
  assert.equal(pinDigits('12a3 4-5'), '12345')
  assert.equal(pinDigits('12345678'), '123456')
})

test('a PIN sends itself only at six digits, since four or five may still grow', () => {
  assert.equal(pinComplete('1234'), false)
  assert.equal(pinComplete('12345'), false)
  assert.equal(pinComplete('123456'), true)
})

test('each refusal of a profile PIN change gets its own words, never the English server text', () => {
  const translate = (key: string) => key
  const cases: [string, number, unknown, string][] = [
    ['a wrong password', 401, { error: 'Incorrect password' }, 'phone.accountWrongPassword'],
    ['a missing or wrong code', 401, { code: 'errors.invalidAuthCode', two_factor_required: true }, 'errors.invalidAuthCode'],
    ['too many tries', 429, { code: 'errors.tooManyAttempts' }, 'errors.tooManyAttempts'],
    ['a PIN of the wrong length', 400, { error: 'Pin must be 4-6 digits' }, 'profilePin.newPinHint'],
    ['a directory that refuses', 403, { code: 'errors.directoryAccount' }, 'errors.directoryAccount'],
    ['a directory out of reach', 503, { code: 'errors.directoryUnavailable' }, 'errors.directoryUnavailable'],
    ['anything else', 500, null, 'profilePin.saveFailed'],
  ]
  for (const [name, status, body, key] of cases) assert.equal(profilePinFailureKey(apiResponseError(status, body, translate), 'profilePin.saveFailed'), key, name)
  assert.equal(profilePinFailureKey(new TypeError('Network request failed'), 'profilePin.saveFailed'), 'profilePin.saveFailed')
})

test('the maximum age stays between 0 and 18', () => {
  assert.equal(clampAge(-1), 0)
  assert.equal(clampAge(19), 18)
  assert.equal(clampAge(12), 12)
  assert.equal(clampAge(Number.NaN), 0)
})

test('ids of deleted libraries do not count as selected', () => {
  assert.equal(selectedLibraryCount(['a', 'gone'], [{ id: 'a' }, { id: 'b' }]), 1)
})

test('toggling a library adds it once and removes it again', () => {
  assert.deepEqual(toggleId(['a'], 'b'), ['a', 'b'])
  assert.deepEqual(toggleId(['a', 'b'], 'a'), ['b'])
})

test('a refusal worded by the server is shown, anything else takes the fallback', () => {
  const translate = (key: string) => key
  assert.equal(failureText(apiResponseError(401, { error: 'Current password is incorrect' }, translate), 'fallback'), 'Current password is incorrect')
  assert.equal(failureText(apiResponseError(502, '<html>bad gateway</html>', translate), 'fallback'), 'fallback')
  assert.equal(failureText(new TypeError('Network request failed'), 'fallback'), 'fallback')
})

test('the server is named by host and port without the scheme', () => {
  assert.equal(serverLabel('https://media.example.com:8443/'), 'media.example.com:8443')
  assert.equal(serverLabel(undefined), '')
})

test('a child never sees the adult rows, and nobody does while the account is still loading online', () => {
  const cases: [string, boolean, boolean, boolean, boolean][] = [
    ['kids mode hides them online', true, true, true, false],
    ['kids mode hides them offline', true, true, false, false],
    ['a loading account hides them online', false, false, true, false],
    ['a loaded account shows them', false, true, true, true],
    ['offline they show, since no answer comes', false, false, false, true],
  ]
  for (const [name, kidsActive, settled, online, shown] of cases) assert.equal(showsAdultRows(kidsActive, settled, online), shown, name)
})
