// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for servers found in the network

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const native = {
  calls: [] as string[],
  listeners: new Map<string, Set<(payload: unknown) => void>>(),
  addListener(event: string, listener: (payload: unknown) => void) {
    const set = native.listeners.get(event) ?? new Set()
    native.listeners.set(event, set.add(listener))
    return { remove: () => { set.delete(listener) } }
  },
  emit(event: string, payload: unknown) { native.listeners.get(event)?.forEach((listener) => listener(payload)) },
  async startBrowsing() { native.calls.push('start') },
  async stopBrowsing() { native.calls.push('stop') },
}
Object.assign(globalThis, { discoveryNative: native })

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../modules/server-discovery') return { url: 'data:text/javascript,export default globalThis.discoveryNative', shortCircuit: true }
    return next(specifier, context)
  },
})

const { browseServers, lastingAddress, preferredHost, serverFromService } = await import('./discovery.ts')

type Service = Parameters<typeof serverFromService>[0]

const service = (patch: Partial<Service> = {}): Service => ({
  name: 'nas',
  interfaceName: 'en0',
  host: 'nas.local.',
  addresses: ['192.168.1.20'],
  port: 8080,
  txt: { txtvers: '1', name: 'Living room', version: '2.3.0', scheme: 'http', path: '' },
  ...patch,
})

test('a service becomes the base URL from its scheme, address, port and path', () => {
  assert.deepEqual(serverFromService(service()), {
    id: 'nas', name: 'Living room', baseUrl: 'http://192.168.1.20:8080', address: '192.168.1.20:8080', version: '2.3.0', publicUrl: '',
  })
  assert.equal(serverFromService(service({ txt: { txtvers: '1', scheme: 'https', path: 'matinee/' } }))?.baseUrl, 'https://192.168.1.20:8080/matinee')
  assert.equal(serverFromService(service({ txt: { txtvers: '1' } }))?.name, 'nas', 'the instance name stands in for a missing TXT name')
})

test('IPv4 comes first, a link-local IPv6 address is never used, and the .local name is the last resort', () => {
  const cases: [string, Pick<Service, 'host' | 'addresses'>, string | null][] = [
    ['IPv4 among IPv6', { host: 'nas.local.', addresses: ['fe80::1%en0', '2001:db8::5', '10.0.0.4'] }, '10.0.0.4'],
    ['a routable IPv6 address', { host: 'nas.local.', addresses: ['fe80::1%en0', '2001:db8::5'] }, '[2001:db8::5]'],
    ['only link-local', { host: 'nas.local.', addresses: ['fe80::1%en0'] }, 'nas.local'],
    ['an IPv4 address with the interface scope iOS reports', { host: '192.168.1.30%en0', addresses: ['192.168.1.30%en0'] }, '192.168.1.30'],
    ['a scoped host that is no address', { host: 'nas%en0', addresses: [] }, null],
    ['nothing at all', { host: '', addresses: [] }, null],
  ]
  for (const [name, input, expected] of cases) assert.equal(preferredHost(input), expected, name)
  assert.equal(serverFromService(service({ host: '192.168.1.30%en0', addresses: ['192.168.1.30%en0'], port: 18096 }))?.baseUrl, 'http://192.168.1.30:18096', 'no scope ever reaches the URL')
})

test('a record of another version or without a usable address or port is left out', () => {
  assert.equal(serverFromService(service({ txt: { txtvers: '2', name: 'Future' } })), null)
  assert.equal(serverFromService(service({ txt: { name: 'No version' } })), null)
  assert.equal(serverFromService(service({ port: 0 })), null)
  assert.equal(serverFromService(service({ txt: { txtvers: '1', scheme: 'ftp' } })), null)
})

function fakeSource() {
  const handlers: { found?: (s: Service) => void; lost?: (s: { name: string; interfaceName: string }) => void; stopped: boolean } = { stopped: false }
  return {
    handlers,
    source: {
      start(found: (s: Service) => void, lost: (s: { name: string; interfaceName: string }) => void) {
        handlers.found = found
        handlers.lost = lost
        return () => { handlers.stopped = true }
      },
    },
  }
}

test('a server seen on two interfaces lists once and stays until both lose it', () => {
  const { handlers, source } = fakeSource()
  let seen: { name: string; address: string }[] = []
  const stop = browseServers((servers) => { seen = servers.map(({ name, address }) => ({ name, address })) }, source)
  handlers.found!(service({ interfaceName: 'en1', addresses: ['fe80::2%en1', '2001:db8::7'] }))
  handlers.found!(service())
  handlers.found!(service({ name: 'attic', txt: { txtvers: '1', name: 'Attic' }, addresses: ['192.168.1.30'] }))
  assert.deepEqual(seen, [{ name: 'Attic', address: '192.168.1.30:8080' }, { name: 'Living room', address: '192.168.1.20:8080' }])
  handlers.lost!({ name: 'nas', interfaceName: 'en0' })
  assert.deepEqual(seen.map((server) => server.name), ['Attic', 'Living room'])
  handlers.lost!({ name: 'nas', interfaceName: 'en1' })
  assert.deepEqual(seen.map((server) => server.name), ['Attic'])
  handlers.lost!({ name: 'attic', interfaceName: '' })
  assert.deepEqual(seen, [])
  stop()
  assert.equal(handlers.stopped, true)
  handlers.found!(service())
  assert.deepEqual(seen, [], 'nothing arrives after the stop')
})

test('a recreated connect screen that starts before the old one stops keeps the browse and the servers already found', () => {
  native.calls.length = 0
  let first: string[] = []
  let second: string[] = []
  const stopFirst = browseServers((servers) => { first = servers.map((server) => server.name) })
  native.emit('onServiceFound', service())
  assert.deepEqual(first, ['Living room'])
  const stopSecond = browseServers((servers) => { second = servers.map((server) => server.name) })
  assert.deepEqual(second, ['Living room'], 'the system reports a service once, so the new screen gets it replayed')
  stopFirst()
  assert.deepEqual(native.calls, ['start'], 'the old screen leaving does not end the browse of the new one')
  native.emit('onServiceFound', service({ name: 'attic', txt: { txtvers: '1', name: 'Attic' }, addresses: ['192.168.1.30'] }))
  assert.deepEqual(second, ['Attic', 'Living room'])
  assert.deepEqual(first, ['Living room'], 'a stopped screen hears nothing more')
  native.emit('onServiceLost', { name: 'attic', interfaceName: '' })
  assert.deepEqual(second, ['Living room'])
  stopSecond()
  stopSecond()
  assert.deepEqual(native.calls, ['start', 'stop'], 'the last screen leaving ends it, once')
  const third: string[][] = []
  const stopThird = browseServers((servers) => { third.push(servers.map((server) => server.name)) })
  assert.deepEqual(third, [], 'a fresh browse starts empty, since the system reports everything again')
  assert.deepEqual(native.calls, ['start', 'stop', 'start'])
  stopThird()
})

test('a server seen on a LAN, a VPN tunnel and loopback lists the LAN address, whatever order the answers come in', () => {
  const answers = [
    service({ interfaceName: 'lo0', host: 'mac.local.', addresses: ['127.0.0.1'], port: 18096 }),
    service({ interfaceName: 'utun6', host: 'mac.local.', addresses: ['10.8.0.2'], port: 18096 }),
    service({ interfaceName: 'en0', host: 'mac.local.', addresses: ['192.168.1.30'], port: 18096 }),
  ]
  for (const order of [answers, [...answers].reverse(), [answers[2], answers[0], answers[1]]]) {
    const { handlers, source } = fakeSource()
    let seen: string[] = []
    const stop = browseServers((servers) => { seen = servers.map((server) => server.baseUrl) }, source)
    order.forEach((answer) => handlers.found!(answer))
    assert.deepEqual(seen, ['http://192.168.1.30:18096'])
    stop()
  }
  const { handlers, source } = fakeSource()
  let seen: string[] = []
  browseServers((servers) => { seen = servers.map((server) => server.baseUrl) }, source)
  handlers.found!(service({ interfaceName: 'utun6', addresses: ['10.8.0.2'] }))
  handlers.found!(service({ interfaceName: 'en0', addresses: ['2001:db8::5'] }))
  assert.deepEqual(seen, ['http://[2001:db8::5]:8080'], 'the LAN interface wins over a tunnel even with IPv6 only')
})

test('a resolve that found the host name but no address lists the server by its .local name', () => {
  assert.equal(
    serverFromService(service({ host: 'Living-Room-Mac.local.', addresses: [], port: 18096 }))?.baseUrl,
    'http://Living-Room-Mac.local:18096',
  )
})

test('the announced public address is read as a typed one would be, and anything else is no address', () => {
  const announced = (url: string) => serverFromService(service({ txt: { txtvers: '1', url } }))?.publicUrl
  assert.equal(announced('https://media.example.com'), 'https://media.example.com')
  assert.equal(announced(' https://media.example.com/matinee/api/ '), 'https://media.example.com/matinee')
  assert.equal(announced('http://example.com:8443'), 'http://example.com:8443')
  assert.equal(serverFromService(service())?.publicUrl, '', 'a home server announces none')
  for (const url of ['media.example.com', 'ftp://media.example.com', 'https://user:pass@media.example.com', 'https://media.example.com/?next=1', 'javascript:alert(1)', 'https://']) {
    assert.equal(announced(url), '', url)
  }
})

const home = 'http://192.168.1.20:8080'
const reachable = (...addresses: string[]) => async (address: string, signal?: AbortSignal) => {
  if (addresses.includes(address)) return address
  if (address.endsWith('.never')) await new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))
  throw new Error(`unreachable ${address}`)
}

test('a picked server is kept under the address that still works away from home', async () => {
  const cases = [
    { name: 'the public address answers', publicUrl: 'https://media.example.com', up: ['https://media.example.com', home], want: { baseUrl: 'https://media.example.com', reach: 'anywhere' } },
    { name: 'the public address is refused from inside', publicUrl: 'https://media.example.com', up: [home], want: { baseUrl: home, reach: 'homeAfterFailure' } },
    { name: 'the public address never answers', publicUrl: 'https://media.never', up: [home], want: { baseUrl: home, reach: 'homeAfterFailure' } },
    { name: 'the server announces no public address', publicUrl: '', up: ['https://media.example.com', home], want: { baseUrl: home, reach: 'home' } },
    { name: 'the admin set a home network address as the public one', publicUrl: 'http://nas.local:8080', up: ['http://nas.local:8080', home], want: { baseUrl: 'http://nas.local:8080', reach: 'home' } },
  ]
  for (const { name, publicUrl, up, want } of cases) {
    assert.deepEqual(await lastingAddress({ baseUrl: home, publicUrl }, reachable(...up), undefined, 20), want, name)
  }
})

test('a server that answers nowhere fails, and a cancelled pick does not go on to the home address', async () => {
  await assert.rejects(lastingAddress({ baseUrl: home, publicUrl: 'https://media.example.com' }, reachable(), undefined, 20), /unreachable http:\/\/192/)
  const asked: string[] = []
  const caller = new AbortController()
  const pending = lastingAddress({ baseUrl: home, publicUrl: 'https://media.never' }, (address, signal) => {
    asked.push(address)
    return reachable(home)(address, signal)
  }, caller.signal, 60000)
  caller.abort()
  await assert.rejects(pending, /aborted/)
  assert.deepEqual(asked, ['https://media.never'])
})
