// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps plain http to hosts on a local network and the API level check to the range a server announces

import assert from 'node:assert/strict'
import test from 'node:test'
import { baseUrlCandidates, findServer, ipAddressMayHelp, isLocalHost, versionVerdict, type VersionVerdict } from './serverCheck'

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

test('a local host typed without a port is also asked at the port the server listens on, and a public one never', () => {
  assert.deepEqual(baseUrlCandidates('192.168.1.5'), ['https://192.168.1.5', 'http://192.168.1.5', 'http://192.168.1.5:8080'])
  assert.deepEqual(baseUrlCandidates('nas.local/'), ['https://nas.local', 'http://nas.local', 'http://nas.local:8080'])
  assert.deepEqual(baseUrlCandidates('[fd00::5]'), ['https://[fd00::5]', 'http://[fd00::5]', 'http://[fd00::5]:8080'])
  assert.deepEqual(baseUrlCandidates('nas.local/matinee'), ['https://nas.local/matinee', 'http://nas.local/matinee'], 'a path belongs to a proxy')
  assert.deepEqual(baseUrlCandidates('http://192.168.1.5'), ['http://192.168.1.5'])
  assert.deepEqual(baseUrlCandidates('8.8.8.8'), ['https://8.8.8.8'])
})

test('an IPv6 address typed without brackets gets them, and a public one stays on https', () => {
  assert.deepEqual(baseUrlCandidates('fd00::5'), ['https://[fd00::5]', 'http://[fd00::5]', 'http://[fd00::5]:8080'])
  assert.deepEqual(baseUrlCandidates('http://fd00::5/api/'), ['http://[fd00::5]'])
  assert.deepEqual(baseUrlCandidates('::1'), ['https://[::1]', 'http://[::1]', 'http://[::1]:8080'])
  assert.deepEqual(baseUrlCandidates('2001:db8::1'), ['https://[2001:db8::1]'])
  assert.deepEqual(baseUrlCandidates('abcd::1'), ['https://[abcd::1]'])
  assert.deepEqual(baseUrlCandidates('nas:8080'), ['https://nas:8080', 'http://nas:8080'])
})

test('the http addresses are asked together once https gave no answer, and another page on port 80 does not hide the server', async () => {
  const asked: string[] = []
  const waiting = new Map<string, (verdict: VersionVerdict | null) => void>()
  const probe = (baseUrl: string) => {
    asked.push(baseUrl)
    return new Promise<VersionVerdict | null>((resolve) => { waiting.set(baseUrl, resolve) })
  }
  const answer = async (baseUrl: string, verdict: VersionVerdict | null) => {
    waiting.get(baseUrl)!(verdict)
    await new Promise((resolve) => setImmediate(resolve))
  }
  const found = findServer('192.168.1.5', probe)
  assert.deepEqual(asked, ['https://192.168.1.5'])
  await answer('https://192.168.1.5', null)
  assert.deepEqual(asked.slice(1), ['http://192.168.1.5', 'http://192.168.1.5:8080'])
  await answer('http://192.168.1.5:8080', 'ok')
  assert.deepEqual(await found, { baseUrl: 'http://192.168.1.5:8080', verdict: 'ok' }, 'a silent port 80 costs no wait')

  const answers = (verdicts: (VersionVerdict | null)[]) => findServer('192.168.1.5', async () => verdicts.shift() ?? null)
  assert.deepEqual(await answers([null, 'unreachable', 'ok']), { baseUrl: 'http://192.168.1.5:8080', verdict: 'ok' })
  assert.equal((await answers([null, 'unreachable', 'outdated']))?.verdict, 'outdated', 'a Matinee server says more than a foreign page')
  assert.equal((await answers(['unreachable', 'ok', 'ok']))?.verdict, 'unreachable', 'an https answer decides')
  assert.equal(await answers([null, null, null]), null)
})
