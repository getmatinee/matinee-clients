// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps plain http to hosts on a local network and the API level check to the range a server announces

import assert from 'node:assert/strict'
import test from 'node:test'
import { baseUrlCandidates, ipAddressMayHelp, isLocalHost, versionVerdict } from './serverCheck'

test('only a host on a local network may answer over plain http', () => {
  const cases: [string, boolean][] = [
    ['192.168.1.5', true],
    ['10.0.0.2', true],
    ['172.16.0.1', true],
    ['172.31.255.254', true],
    ['127.0.0.1', true],
    ['169.254.10.20', true],
    ['[::1]', true],
    ['[fd00::5]', true],
    ['[FC00::1]', true],
    ['[fe80::1%25en0]', true],
    ['[::ffff:192.168.0.9]', true],
    ['nas', true],
    ['localhost', true],
    ['NAS.Local', true],
    ['media.lan', true],
    ['box.home.arpa', true],
    ['server.internal', true],
    ['nas.local.', true],
    ['172.32.0.1', false],
    ['172.15.0.1', false],
    ['8.8.8.8', false],
    ['100.64.0.1', false],
    ['192.168.1.300', false],
    ['[2001:db8::1]', false],
    ['[::ffff:8.8.8.8]', false],
    ['media.example', false],
    ['local.example.com', false],
    ['evil-lan.com', false],
  ]
  for (const [host, local] of cases) assert.equal(isLocalHost(host), local, host)
})

test('a public bare host stays on https, so a failed certificate check never sends the password in the clear', () => {
  assert.deepEqual(baseUrlCandidates('media.example'), ['https://media.example'])
  assert.deepEqual(baseUrlCandidates('media.example:8443/api/'), ['https://media.example:8443'])
  assert.deepEqual(baseUrlCandidates('8.8.8.8:8080'), ['https://8.8.8.8:8080'])
  assert.deepEqual(baseUrlCandidates(' tv.local:8080/api/ '), ['https://tv.local:8080', 'http://tv.local:8080'])
  assert.deepEqual(baseUrlCandidates('192.168.1.5:8080'), ['https://192.168.1.5:8080', 'http://192.168.1.5:8080'])
  assert.deepEqual(baseUrlCandidates('[fd00::5]:8080'), ['https://[fd00::5]:8080', 'http://[fd00::5]:8080'])
  assert.deepEqual(baseUrlCandidates('http://media.example'), ['http://media.example'], 'an address typed with http stays the viewer\'s choice')
})

test('the IP address is suggested only where plain http was never tried or iOS blocks it', () => {
  const cases: [string, boolean, boolean][] = [
    ['nas.fritz.box:8080', true, true],
    ['media.example.com', true, true],
    ['matinee.lan:8080', false, true],
    ['tv.home.arpa', false, true],
    ['http://nas.fritz.box:8080', false, true],
    ['nas.local:8080', false, false],
    ['nas:8080', false, false],
    ['192.168.1.20:8080', false, false],
    ['85.10.20.30', false, false],
    ['[fd00::5]:8080', false, false],
    ['https://media.example.com', false, false],
    ['HTTPS://matinee.lan', false, false],
    ['  ', false, false],
  ]
  for (const [address, android, ios] of cases) {
    assert.equal(ipAddressMayHelp(address, false), android, `${address} on Android`)
    assert.equal(ipAddressMayHelp(address, true), ios, `${address} on iOS`)
  }
})

test('the web interface port is replaced by the API port, which the web client uses as well', () => {
  assert.deepEqual(baseUrlCandidates('tv.local:3000'), ['https://tv.local:8080', 'http://tv.local:8080'])
  assert.deepEqual(baseUrlCandidates('http://192.168.1.5:3000/'), ['http://192.168.1.5:8080'])
  assert.deepEqual(baseUrlCandidates('http://[fd00::5]:3000'), ['http://[fd00::5]:8080'])
  assert.deepEqual(baseUrlCandidates('https://media.example:30001'), ['https://media.example:30001'])
  assert.deepEqual(baseUrlCandidates('https://media.example/app:3000'), ['https://media.example/app:3000'])
})

test('a server is accepted while its announced range covers the app level', () => {
  const cases: [string, boolean, unknown, string][] = [
    ['the current level', true, { api_version: 3 }, 'ok'],
    ['a newer server that still serves this level', true, { api_version: 5, min_api_version: 3 }, 'ok'],
    ['a newer server that serves older levels too', true, { api_version: 4, min_api_version: 2 }, 'ok'],
    ['a newer server without a floor serves its own level only', true, { api_version: 4 }, 'outdated'],
    ['a server that dropped this level', true, { api_version: 6, min_api_version: 4 }, 'outdated'],
    ['a server too old for this app', true, { api_version: 2 }, 'incompatible'],
    ['a server too old even with a floor', true, { api_version: 2, min_api_version: 1 }, 'incompatible'],
    ['a proxy page', false, null, 'unreachable'],
    ['a JSON answer without a level', true, { status: 'ok' }, 'unreachable'],
    ['a refused answer that carries a level', false, { api_version: 3 }, 'unreachable'],
  ]
  for (const [name, ok, body, verdict] of cases) assert.equal(versionVerdict(ok, body), verdict, name)
})
