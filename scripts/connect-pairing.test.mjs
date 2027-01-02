// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the TV sign-in with the QR code, the phone app and the remote

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.require = () => 'mock-image'
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
let startCalls = []
let pollCalls = []
let connectCalls = []
let pollAnswer = null
let connectAnswer = async () => ({ twoFactorRequired: true })
const pairing = (url) => ({ baseUrl: url, deviceCode: 'secret', userCode: 'ABCD-EFGH', expiresAt: Date.now() + 120000, intervalMs: 1000 })
const appState = { currentState: 'active', listener: null }
test.mock.module('react-native', { exports: {
  View: 'View', Image: 'Image', ScrollView: 'Scroll', StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  Platform: { OS: 'android' }, Pressable: 'Pressable',
  useWindowDimensions: () => ({ width: 1920, height: 1080 }),
  AppState: {
    get currentState() { return appState.currentState },
    addEventListener: (_type, listener) => { appState.listener = listener; return { remove: () => { appState.listener = null } } },
  },
} })
test.mock.module('expo-linear-gradient', { exports: { LinearGradient: 'Gradient' } })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mockMotion(test)
mock('../src/api.ts', {
  resolveServer: async (url) => url,
  startDevicePairing: async (url, signal) => {
    startCalls.push({ url, signal })
    return pairing(url)
  },
  pollDevicePairing: async (value, signal, activate) => {
    pollCalls.push({ value, signal, activate })
    if (pollAnswer instanceof Error) throw pollAnswer
    return pollAnswer
  },
  connect: async (...args) => { connectCalls.push(args); return connectAnswer() },
})
mock('../src/i18n.ts', { t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key), getLanguageTag: () => 'de-DE' })
mock('../modules/server-discovery/index.ts', { default: null })
const setup = { listener: null, starts: 0, stops: 0, pages: [], fail: null, waiting: new Map(), next: 0 }
mock('../modules/setup-server/index.ts', { default: {
  addListener: (_event, listener) => { setup.listener = listener; return { remove: () => { setup.listener = null } } },
  start: async ({ page }) => {
    setup.starts++
    setup.pages.push(page)
    if (setup.fail) throw setup.fail
    return { url: `http://192.168.1.50:41234/s/nonce${setup.starts}` }
  },
  respond: async (id, status, body) => { setup.waiting.get(id)?.({ status, body: JSON.parse(body) }) },
  stop: async () => { setup.stops++ },
} })
mock('../src/lib/uiSound.ts', { playUiSound() {} })
mock('../src/theme.ts', { colors: {}, gradients: {}, motion: {}, radius: {}, space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 }, focus: {} })
mock('../src/components/PinDialog.tsx', { default: 'Pin', pinErrorText: (err) => err.status === 401 ? 'kids.wrongPin' : err.status === 429 ? 'kids.tooManyAttempts' : err.message })
for (const [component, host] of [['FocusButton', 'Button'], ['FocusGuide', 'Guide'], ['FocusInput', 'Input'], ['FocusRow', 'Row'], ['QRCode', 'QR'], ['Txt', 'Text']]) {
  mock(`../src/components/${component}.tsx`, { default: host })
}
const { default: ConnectScreen } = await import('../src/screens/ConnectScreen.tsx')
const button = (root, label) => all(root.container, 'Button').find((node) => node.props.label === label)
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)) })

// Stands in for a phone that posts to the page, and resolves with the answer the TV sends back
async function ask(body) {
  let answer
  await act(async () => {
    const id = String(++setup.next)
    const answered = new Promise((resolve) => setup.waiting.set(id, resolve))
    setup.listener({ id, body: JSON.stringify(body) })
    answer = await answered
  })
  return answer
}

async function mount(t, onConnected = () => {}, onEnter = () => {}, server = 'https://server.test', discovery = undefined, props = {}) {
  startCalls = []
  pollCalls = []
  connectCalls = []
  pollAnswer = null
  connectAnswer = async () => ({ twoFactorRequired: true })
  Object.assign(setup, { starts: 0, stops: 0, pages: [], fail: props.fail ?? null })
  appState.currentState = 'active'
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const root = createRoot()
  await act(async () => root.render(React.createElement(ConnectScreen, { onConnected, onEnter, discovery, adding: props.adding })))
  await settle()
  t.after(async () => { await act(async () => root.unmount()) })
  if (server) await act(async () => all(root.container, 'Input')[0].props.onChangeText(server))
  return root
}

// Strings only, because comparing a React element would print the whole app tree on a failure
const texts = (node) => all(node, 'Text').map((text) => [].concat(text.props.children).filter((part) => typeof part === 'string').join('').trim())
const qr = (root) => all(root.container, 'QR')[0]?.props.value

test('the QR leads to the setup page as soon as the screen is up, before a server is found or typed', async (t) => {
  const root = await mount(t, () => {}, () => {}, '')
  assert.equal(qr(root), 'http://192.168.1.50:41234/s/nonce1')
  assert.ok(texts(root.container).includes('http://192.168.1.50:41234/s/nonce1'), 'the address stands under the code for a phone that cannot scan')
  assert.equal(setup.starts, 1)
  assert.match(setup.pages[0], /^<!doctype html>\n<html lang="de-DE">/)
  assert.deepEqual(startCalls, [], 'the TV asks the server for no code by itself')
  assert.equal(all(root.container, 'Button').length, 1, 'the only button is Sign in, with no separate phone sign-in')
})

test('without an address on a local network the phone pane says so in one line instead of a code', async (t) => {
  const root = await mount(t, () => {}, () => {}, '', undefined, { fail: Object.assign(new Error('no lan'), { code: 'ERR_NO_LAN' }) })
  assert.equal(all(root.container, 'QR').length, 0)
  assert.ok(texts(root.container).includes('tv.connectNoLocalNetwork'))
})

test('the page runs only in the foreground and comes back under a new address', async (t) => {
  const root = await mount(t, () => {}, () => {}, '')
  await act(async () => appState.listener('background'))
  await settle()
  assert.equal(setup.stops, 1)
  await act(async () => appState.listener('active'))
  await settle()
  assert.equal(qr(root), 'http://192.168.1.50:41234/s/nonce2')
  await act(async () => appState.listener('active'))
  await settle()
  assert.equal(setup.starts, 2, 'a page that runs is not started twice')
  await act(async () => root.unmount())
  await settle()
  assert.equal(setup.stops, 2, 'leaving sign-in stops it')
  root.unmount = () => {}
})

for (const address of ['https://server.test', 'http://192.168.1.20:8096']) {
  test(`a sign-in through the page for ${address} enters the TV, stops the page and never shows the password on the TV`, async (t) => {
    let connected = 0
    const root = await mount(t, () => { connected++ }, () => {}, '')
    const chosen = await ask({ action: 'server', address })
    assert.deepEqual([chosen.status, chosen.body.step], [200, 'credentials'])
    assert.deepEqual(startCalls, [], 'the page starts no code')
    connectAnswer = async () => ({ userId: 'viewer' })
    const done = await ask({ action: 'credentials', username: 'viewer', password: 'hunter2-secret' })
    assert.deepEqual([done.status, done.body.step], [200, 'done'])
    assert.deepEqual(connectCalls[0].slice(0, 3), [address, 'viewer', 'hunter2-secret'])
    assert.equal(connectCalls[0][3].activate, true)
    assert.ok(!JSON.stringify(texts(root.container)).includes('hunter2-secret'))
    await settle()
    assert.equal(connected, 1)
    assert.equal(setup.stops, 1, 'the page stops once the TV is in')
  })
}

test('a Kids mode PIN asked through the page shows on the TV, and closing it sends the page back to the password', async (t) => {
  const root = await mount(t, () => {}, () => {}, '')
  const lock = kidsLock()
  connectAnswer = async () => lock.result
  await ask({ action: 'server', address: 'http://192.168.1.20:8096' })
  const waiting = await ask({ action: 'credentials', username: 'viewer', password: 'secret' })
  assert.equal(waiting.body.step, 'tv')
  assert.equal(one(root.container, 'Pin').props.message, 'tv.kidsModeOn')
  await act(async () => one(root.container, 'Pin').props.onClose())
  assert.equal(lock.cancelled, 1)
  assert.equal((await ask({ action: 'state' })).body.step, 'credentials')
})

test('the phone app that scanned the code gets the public half of a code that never shows on the TV, and its approval opens the curtain', async (t) => {
  let connected = 0
  const root = await mount(t, () => { connected++ }, () => {}, '')
  const handed = await ask({ action: 'app', server: 'https://server.test' })
  assert.deepEqual([handed.status, handed.body.code, startCalls[0].url], [200, 'ABCD-EFGH', 'https://server.test'])
  assert.equal(JSON.stringify(handed.body).includes('secret'), false, 'the polling secret never leaves the TV')
  assert.equal(qr(root), 'http://192.168.1.50:41234/s/nonce1')
  assert.ok(!JSON.stringify(texts(root.container)).includes('ABCD-EFGH'))
  await act(async () => t.mock.timers.tick(1000))
  assert.equal(connected, 0)
  pollAnswer = { userId: 'viewer' }
  await act(async () => t.mock.timers.tick(1000))
  await settle()
  assert.equal(connected, 1)
  assert.deepEqual([pollCalls.length, pollCalls[0].activate], [2, true])
  assert.equal(setup.stops, 1, 'the page stops once the TV is in')
})

test('a hand-over the server refuses says so under the form, and one that the TV leaves stops asking', async (t) => {
  const root = await mount(t, () => {}, () => {}, '')
  await ask({ action: 'app', server: 'https://server.test' })
  pollAnswer = Object.assign(new Error('kids_mode_active'), { status: 403 })
  await act(async () => t.mock.timers.tick(1000))
  await settle()
  assert.ok(texts(root.container).includes('tv.connectFailed'))
  pollAnswer = null
  await ask({ action: 'app', server: 'https://server.test' })
  await act(async () => appState.listener('background'))
  await act(async () => t.mock.timers.tick(5000))
  assert.equal(pollCalls.length, 1)
})

test('an added profile skips the server choice on the page and keeps the active profile', async (t) => {
  let added = null
  await mount(t, () => {}, () => {}, '', undefined, { adding: { server: 'https://server.test', onAdded: (connection) => { added = connection } } })
  const first = await ask({ action: 'state' })
  assert.deepEqual([first.body.step, first.body.fixed, first.body.servers], ['server', true, undefined])
  assert.equal((await ask({ action: 'server', address: '' })).body.step, 'credentials')
  await ask({ action: 'app', server: 'https://elsewhere.test' })
  assert.equal(startCalls[0].url, 'https://server.test', 'the app cannot move the TV to another server')
  pollAnswer = { userId: 'second' }
  await act(async () => t.mock.timers.tick(1000))
  await settle()
  assert.deepEqual(added, { userId: 'second' })
  assert.equal(pollCalls[0].activate, false)
  assert.equal(setup.stops, 1)
})

test('the remote and the page never sign in at the same time', async (t) => {
  const root = await mount(t, () => {}, () => {}, 'http://192.168.1.20:8096')
  await ask({ action: 'server', address: 'http://192.168.1.20:8096' })
  let finish
  connectAnswer = () => new Promise((resolve) => { finish = resolve })
  await act(async () => { void button(root, 'login.submit').props.onPress() })
  assert.equal(button(root, 'tv.connectConnecting').props.disabled, true)
  const refused = await ask({ action: 'server', address: 'https://server.test' })
  assert.deepEqual([refused.status, refused.body.error], [409, 'tv.setupBusy'])
  assert.equal(connectCalls.length, 1)
  await act(async () => finish({ twoFactorRequired: true }))
  assert.ok(button(root, 'login.submit'))
})

test('a pending parent PIN keeps the page and the phone app waiting until the dialog closes', async (t) => {
  const root = await mount(t)
  const lock = kidsLock()
  connectAnswer = async () => lock.result
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.equal(one(root.container, 'Pin').props.message, 'tv.kidsModeOn')
  assert.equal((await ask({ action: 'server', address: 'https://server.test' })).status, 409)
  assert.equal((await ask({ action: 'app', server: 'https://server.test' })).status, 409)
  await act(async () => one(root.container, 'Pin').props.onClose())
  assert.equal(lock.cancelled, 1)
  assert.equal((await ask({ action: 'server', address: 'https://server.test' })).body.step, 'credentials')
})

test('the code stands left of the form, which starts with the server field while no server is found', async (t) => {
  const root = await mount(t)
  const card = one(root.container, 'Guide')
  assert.equal(card.props.style.flexDirection, 'row')
  const [phone, form] = card.children
  assert.deepEqual(all(form, 'Input').map((input) => input.props.value), ['https://server.test', '', ''])
  assert.equal(all(form, 'Input')[0].props.hasTVPreferredFocus, true)
  assert.equal(button({ container: form }, 'login.submit').props.primary, true)
  assert.ok(texts(phone).includes('tv.connectQrInstruction'))
  assert.equal(all(phone, 'QR').length, 1)
})

test('a failed sign-in with the remote shows under the form', async (t) => {
  const root = await mount(t)
  connectAnswer = async () => { throw new Error('Wrong password') }
  await act(async () => button(root, 'login.submit').props.onPress())
  const [phone, form] = one(root.container, 'Guide').children
  assert.ok(texts(form).includes('Wrong password'))
  assert.ok(!texts(phone).includes('Wrong password'))
})

test('the curtain opens while the app gets ready, and the app appears only once both are done', async (t) => {
  let ready
  const entered = []
  const root = await mount(t, () => new Promise((resolve) => { ready = resolve }), () => entered.push('home'))
  connectAnswer = async () => ({ userId: 'viewer' })
  await act(async () => { void button(root, 'login.submit').props.onPress() })
  assert.deepEqual(all(root.container, 'Slide').map((half) => [half.props.active, half.props.to]), [[true, -960], [true, 960]])
  assert.equal(one(root.container, 'Fade').props.visible, false, 'the card leaves first')
  assert.deepEqual(entered, [])
  await act(async () => ready())
  assert.deepEqual(entered, ['home'])
})

test('a failed preparation closes the curtain again and says so', async (t) => {
  const entered = []
  const root = await mount(t, async () => { throw new Error('No asset token') }, () => entered.push('home'))
  connectAnswer = async () => ({ userId: 'viewer' })
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.deepEqual(entered, [])
  assert.deepEqual(all(root.container, 'Slide').map((half) => half.props.active), [false, false])
  assert.ok(texts(root.container).includes('No asset token'))
})

function kidsLock() {
  const lock = { pins: [], cancelled: 0, answer: async () => ({ userId: 'viewer' }) }
  lock.result = {
    kidsPinRequired: true,
    cancel: () => { lock.cancelled++ },
    unlock: async (pin) => { lock.pins.push(pin); return lock.answer(pin) },
  }
  return lock
}

test('a TV left in Kids mode asks for the parent PIN and signs in once it is right', async (t) => {
  let connected = 0
  const root = await mount(t, () => { connected++ })
  const lock = kidsLock()
  connectAnswer = async () => lock.result
  await act(async () => button(root, 'login.submit').props.onPress())
  const pin = one(root.container, 'Pin')
  assert.equal(pin.props.message, 'tv.kidsModeOn')
  assert.equal(one(root.container, 'Guide').props.focusable, false, 'the sign-in card stays out of reach behind the PIN step')
  assert.equal(lock.cancelled, 0, 'the login session stays open for the PIN')
  lock.answer = async () => { throw Object.assign(new Error('Wrong PIN'), { status: 401 }) }
  await act(async () => pin.props.onSubmit('1111'))
  assert.equal(one(root.container, 'Pin').props.error, 'kids.wrongPin')
  lock.answer = async () => { throw Object.assign(new Error('Too many'), { status: 429 }) }
  await act(async () => one(root.container, 'Pin').props.onSubmit('2222'))
  assert.equal(one(root.container, 'Pin').props.error, 'kids.tooManyAttempts')
  assert.equal(connected, 0)
  lock.answer = async () => ({ userId: 'viewer' })
  await act(async () => one(root.container, 'Pin').props.onSubmit('2468'))
  assert.deepEqual(lock.pins, ['1111', '2222', '2468'])
  assert.equal(connected, 1)
  assert.equal(all(root.container, 'Pin').length, 0)
  assert.equal(lock.cancelled, 0)
})

test('closing the parent PIN hands the focus back to the sign-in button', async (t) => {
  const root = await mount(t)
  const lock = kidsLock()
  connectAnswer = async () => lock.result
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.ok(!button(root, 'login.submit').props.hasTVPreferredFocus)
  await act(async () => one(root.container, 'Pin').props.onClose())
  assert.equal(button(root, 'login.submit').props.hasTVPreferredFocus, true)
})

for (const leave of ['Back', 'a new server', 'a new user', 'leaving sign-in']) {
  test(`${leave} ends the login session behind the PIN step`, async (t) => {
    const root = await mount(t)
    const lock = kidsLock()
    connectAnswer = async () => lock.result
    await act(async () => button(root, 'login.submit').props.onPress())
    assert.equal(all(root.container, 'Pin').length, 1)
    if (leave === 'Back') await act(async () => one(root.container, 'Pin').props.onClose())
    if (leave === 'a new server') await act(async () => all(root.container, 'Input')[0].props.onChangeText('https://other.test'))
    if (leave === 'a new user') await act(async () => all(root.container, 'Input')[1].props.onChangeText('someone'))
    if (leave === 'leaving sign-in') await act(async () => root.unmount())
    assert.equal(lock.cancelled, 1)
    if (leave !== 'leaving sign-in') assert.equal(all(root.container, 'Pin').length, 0)
  })
}

test('a new server or user asks for the password again rather than the authentication code of the old one', async (t) => {
  const root = await mount(t)
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.equal(all(root.container, 'Input').length, 4)
  await act(async () => all(root.container, 'Input')[1].props.onChangeText('someone'))
  assert.equal(all(root.container, 'Input').length, 3)
  await act(async () => button(root, 'login.submit').props.onPress())
  await act(async () => all(root.container, 'Input')[0].props.onChangeText('https://other.test'))
  assert.equal(all(root.container, 'Input').length, 3)
  assert.equal(connectCalls.at(-1)[3].totpCode, undefined)
})

// Stands in for NsdManager and NWBrowser, which the emulator cannot reach through its network
function fakeNetwork() {
  const network = { found: null, lost: null, stopped: 0 }
  network.source = { start(found, lost) {
    network.found = found
    network.lost = lost
    return () => { network.stopped++ }
  } }
  network.announce = (name, address, extra = {}) => act(async () => network.found({
    name, interfaceName: 'wlan0', host: `${name}.local.`, addresses: [address], port: 18096,
    txt: { txtvers: '1', name, version: '2.3.0', scheme: 'http', path: '' }, ...extra,
  }))
  return network
}
const rows = (root) => all(root.container, 'Pressable').filter((node) => String(node.props.accessibilityLabel).startsWith('phone.authNearbyServer'))

const input = (root, index) => all(root.container, 'Input')[index].props
const otherServer = (root) => all(root.container, 'Pressable').find((node) => texts(node).includes('tv.setupOtherServer'))

test('the only server on the home network is taken without asking, and the remote starts at the username', async (t) => {
  const network = fakeNetwork()
  const root = await mount(t, () => {}, () => {}, '', network.source)
  assert.equal(rows(root).length, 0, 'nothing shows before a server answers')
  await network.announce('Matinee scratch', '192.168.1.20')
  await network.announce('old', '192.168.1.30', { txt: { txtvers: '2', name: 'old' } })
  const [row] = rows(root)
  assert.equal(rows(root).length, 1, 'a record of another version is left out')
  assert.deepEqual(texts(row), ['phone.authNearbyServer {"name":"Matinee scratch"}', '192.168.1.20:18096'])
  assert.equal(all(root.container, 'Input').length, 2, 'the address field stays away')
  assert.deepEqual([input(root, 0).hasTVPreferredFocus, row.props.hasTVPreferredFocus], [true, false])
  const offered = await ask({ action: 'state' })
  assert.deepEqual(offered.body.servers, [{ name: 'Matinee scratch', address: 'http://192.168.1.20:18096', label: '192.168.1.20:18096' }], 'the page offers the same servers')
  await act(async () => input(root, 0).onChangeText('viewer'))
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.deepEqual(connectCalls[0].slice(0, 2), ['http://192.168.1.20:18096', 'viewer'])
})

test('another server is typed in a field of its own, and a listed one takes the field away again', async (t) => {
  const network = fakeNetwork()
  const root = await mount(t, () => {}, () => {}, '', network.source)
  await network.announce('Living room', '192.168.1.20')
  await network.announce('Attic', '192.168.1.21')
  await act(async () => otherServer(root).props.onPress())
  assert.equal(all(root.container, 'Input').length, 3)
  assert.equal(input(root, 0).hasTVPreferredFocus, true)
  assert.equal(otherServer(root), undefined)
  await act(async () => rows(root).find((row) => row.props.accessibilityLabel.includes('Attic')).props.onPress())
  assert.equal(all(root.container, 'Input').length, 2)
  assert.equal(input(root, 0).hasTVPreferredFocus, true, 'the username is next')
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.equal(connectCalls[0][0], 'http://192.168.1.21:18096')
})

test('a typed address stays when a server shows up later, and a server that leaves drops out', async (t) => {
  const network = fakeNetwork()
  const root = await mount(t, () => {}, () => {}, 'https://typed.example', network.source)
  await network.announce('Matinee scratch', '192.168.1.20')
  assert.equal(rows(root)[0].props.hasTVPreferredFocus, false)
  assert.equal(input(root, 0).value, 'https://typed.example')
  assert.equal(input(root, 1).hasTVPreferredFocus, false, 'the focus stays in the field')
  await act(async () => network.lost({ name: 'Matinee scratch', interfaceName: '' }))
  assert.equal(rows(root).length, 0)
  await act(async () => root.unmount())
  assert.equal(network.stopped, 1, 'browsing stops with the page')
  root.unmount = () => {}
})

test('up to three servers share one row, and from the fourth on it scrolls at a third', async (t) => {
  const network = fakeNetwork()
  const root = await mount(t, () => {}, () => {}, '', network.source)
  const styleOf = (card) => Object.assign({}, ...[].concat(card.props.style).flat().filter(Boolean))
  await network.announce('Living room', '192.168.1.20')
  assert.deepEqual([styleOf(rows(root)[0]).flex, styleOf(rows(root)[0]).width], [1, undefined], 'one server gets the whole row')
  for (const [name, address] of [['Attic', '192.168.1.21'], ['Office', '192.168.1.22']]) await network.announce(name, address)
  assert.deepEqual(rows(root).map((card) => styleOf(card).flex), [1, 1, 1], 'three servers share it in thirds')
  assert.deepEqual(rows(root).map((card) => texts(card)[0]).sort(), ['Attic', 'Living room', 'Office'], 'a shared card names the server alone')
  assert.ok(rows(root).some((card) => card.props.accessibilityLabel === 'phone.authNearbyServer {"name":"Attic"}'), 'the spoken label keeps the full name')
  assert.equal(all(root.container, (node) => node.type === 'Scroll' && node.props.horizontal).length, 0)
  await network.announce('Garage', '192.168.1.23')
  const guide = one(root.container, (node) => node.type === 'Guide' && typeof node.props.onLayout === 'function' && node.props.trapFocusRight)
  await act(async () => guide.props.onLayout({ nativeEvent: { layout: { width: 672, height: 60 } } }))
  const row = one(root.container, (node) => node.type === 'Scroll' && node.props.horizontal)
  const cards = rows({ container: row })
  assert.equal(cards.length, 4)
  assert.deepEqual([...new Set(cards.map((card) => styleOf(card).width))], [(672 - 2 * 8) / 3])
})

test('a sign-out notice shows above the form', async (t) => {
  const root = createRoot()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  await act(async () => root.render(React.createElement(ConnectScreen, { notice: 'tv.connectSignedOut', discovery: fakeNetwork().source })))
  t.after(async () => { await act(async () => root.unmount()) })
  const [, form] = one(root.container, 'Guide').children
  assert.deepEqual(texts(form).slice(0, 2), ['connect.signInHere', 'tv.connectSignedOut'])
})
