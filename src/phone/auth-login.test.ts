// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Drives the phone sign-in page, the second factor only on request, the first admin on a fresh server and the links the server allows

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act, type ReactNode } from 'react'
import { createRoot, type TestInstance } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const here = (path: string) => new URL(path, import.meta.url).href
const connection = { userId: 'u-1', baseUrl: 'https://server.test', deviceToken: 'mtk_device', username: 'anna' }
let connectAnswers: unknown[] = []
let connectCalls: unknown[][] = []
let adminCalls: unknown[][] = []
let signedIn: unknown[] = []
let status: Record<string, unknown> = {}
let ticketCalls: unknown[][] = []
let started: string[] = []
let providerReturn: (result: { ticket: string; verifier: string }) => void = () => {}

test.mock.module('react-native', { exports: { StyleSheet: { create: (styles: object) => styles }, View: 'View' } })
test.mock.module(here('../api.ts'), {
  exports: {
    connect: async (...args: unknown[]) => {
      connectCalls.push(args)
      const answer = connectAnswers.shift()
      if (answer instanceof Error) throw answer
      return answer
    },
    connectWithTicket: async (...args: unknown[]) => {
      ticketCalls.push(args)
      const answer = connectAnswers.shift()
      if (answer instanceof Error) throw answer
      return answer
    },
  },
})
test.mock.module(here('./ssoSignIn.ts'), {
  exports: {
    startProviderSignIn: async (startUrl: string, onReturn: typeof providerReturn) => {
      started.push(startUrl)
      providerReturn = onReturn
      return () => {}
    },
  },
})
test.mock.module(here('../i18n.ts'), { exports: { t: (key: string) => key, getLocale: () => 'en_US', setLocale: () => {}, onLocaleChange: () => () => {} } })
test.mock.module(here('./api/auth.ts'), {
  exports: {
    getSignInStatus: async () => ({
      needsSetup: false,
      allowSelfRegistration: false,
      requireRegistrationSecret: false,
      passwordResetAvailable: false,
      passwordProvider: null,
      redirectProviders: [],
      ...status,
    }),
    createAdmin: async (...args: unknown[]) => {
      adminCalls.push(args)
      return connection
    },
  },
})
test.mock.module(here('./session.tsx'), {
  exports: { useSession: () => ({ connection: null, signedIn: async (value: unknown) => { signedIn.push(value) }, signOut: async () => {} }) },
})
test.mock.module(here('./components/browse/AuthFrame.tsx'), {
  exports: { default: ({ children, footer, server }: { children: ReactNode; footer?: ReactNode; server?: object }) => React.createElement('Frame', { server }, children, footer) },
})
for (const [file, host] of [['browse/Banner', 'Banner'], ['Button', 'Button'], ['ListRow', 'Row'], ['TextField', 'Field'], ['Txt', 'Text']]) {
  test.mock.module(here(`./components/${file}.tsx`), { exports: { default: host } })
}

const { default: LoginScreen } = await import('./screens/LoginScreen.tsx')

const navigation = { navigate: () => {}, popTo: () => {} }
const find = (root: TestInstance, type: string, prop: string, value: unknown) => root.queryAll((node) => node.type === type && node.props[prop] === value)
const field = (root: TestInstance, label: string) => find(root, 'Field', 'label', label)[0]
const button = (root: TestInstance, label: string) => find(root, 'Button', 'label', label)[0]
const sent = (call: unknown[]) => {
  const [url, identifier, password, options] = call as [string, string, string, { totpCode?: string; local?: boolean }]
  return [url, identifier, password, options.totpCode, options.local]
}

async function mount(t: { after: (fn: () => Promise<void>) => void }, patch: Record<string, unknown> = {}) {
  status = patch
  connectCalls = []
  ticketCalls = []
  started = []
  adminCalls = []
  signedIn = []
  const root = createRoot()
  const props = { navigation, route: { key: 'login', name: 'Login', params: { serverUrl: 'https://server.test' } } }
  await act(async () => root.render(React.createElement(LoginScreen, props as never)))
  t.after(async () => {
    await act(async () => root.unmount())
  })
  return root.container
}

test('the code field appears only once the server asks for a second factor, and the retry carries the code', async (t) => {
  connectAnswers = [{ twoFactorRequired: true }, connection]
  const root = await mount(t)
  assert.equal(field(root, 'login.authCode'), undefined)
  await act(async () => field(root, 'login.identifier').props.onChangeText(' anna '))
  await act(async () => field(root, 'common.password').props.onChangeText('secret-pass'))
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.deepEqual(sent(connectCalls[0]), ['https://server.test', 'anna', 'secret-pass', undefined, false])
  assert.deepEqual(signedIn, [])
  await act(async () => field(root, 'login.authCode').props.onChangeText('12 34-56'))
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.deepEqual(sent(connectCalls[1]), ['https://server.test', 'anna', 'secret-pass', '123456', false])
  assert.deepEqual(signedIn, [connection])
})

test('a refused sign-in shows the server message and keeps the phone signed out', async (t) => {
  connectAnswers = []
  const root = await mount(t)
  connectCalls = []
  const failing = Object.assign(new Error('Wrong username or password'), { status: 401 })
  connectAnswers = [failing]
  await act(async () => field(root, 'login.identifier').props.onChangeText('anna'))
  await act(async () => field(root, 'common.password').props.onChangeText('wrong'))
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.equal(find(root, 'Banner', 'message', 'Wrong username or password').length, 1)
  assert.deepEqual(signedIn, [])
})

test('a fresh server creates the first admin and insists on an email address', async (t) => {
  const root = await mount(t, { needsSetup: true })
  await act(async () => field(root, 'common.username').props.onChangeText('admin'))
  await act(async () => field(root, 'common.password').props.onChangeText('secret-pass'))
  await act(async () => button(root, 'login.createAdmin').props.onPress())
  assert.equal(find(root, 'Banner', 'message', 'login.emailRequired').length, 1)
  assert.equal(adminCalls.length, 0)
  await act(async () => field(root, 'common.email').props.onChangeText('admin@example.test'))
  await act(async () => button(root, 'login.createAdmin').props.onPress())
  assert.deepEqual(adminCalls, [['https://server.test', { username: 'admin', email: 'admin@example.test', password: 'secret-pass' }]])
  assert.equal(connectCalls.length, 0)
  assert.deepEqual(signedIn, [connection])
})

test('register, reset and the provider buttons appear only where the server allows them', async (t) => {
  const closed = await mount(t)
  assert.equal(button(closed, 'login.registerLink'), undefined)
  assert.equal(button(closed, 'login.forgotPassword'), undefined)
  assert.equal(button(closed, 'login.ssoWith'), undefined)
  assert.equal(typeof closed.queryAll((node) => node.type === 'Frame')[0].props.server.onChange, 'function')
  const open = await mount(t, { allowSelfRegistration: true, passwordResetAvailable: true, redirectProviders: [{ name: 'Keycloak', startUrl: 'https://server.test/start' }] })
  assert.ok(button(open, 'login.registerLink'))
  assert.ok(button(open, 'login.forgotPassword'))
  assert.ok(button(open, 'login.ssoWith'))
})

test('a provider sign-in redeems the returned ticket with its verifier and asks for the second factor on the same ticket', async (t) => {
  connectAnswers = [{ twoFactorRequired: true }, connection]
  const root = await mount(t, { redirectProviders: [{ name: 'Keycloak', startUrl: 'https://server.test/start' }] })
  await act(async () => button(root, 'login.ssoWith').props.onPress())
  assert.deepEqual(started, ['https://server.test/start'])
  assert.equal(ticketCalls.length, 0)
  await act(async () => providerReturn({ ticket: 'ticket-1', verifier: 'secret-1' }))
  assert.deepEqual((ticketCalls[0] as unknown[]).slice(0, 3), ['https://server.test', 'ticket-1', 'secret-1'])
  assert.equal(field(root, 'login.identifier'), undefined)
  assert.deepEqual(signedIn, [])
  await act(async () => field(root, 'login.authCode').props.onChangeText('123456'))
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.deepEqual((ticketCalls[1] as unknown[]).slice(0, 3), ['https://server.test', 'ticket-1', 'secret-1'])
  assert.equal((ticketCalls[1][3] as { totpCode?: string }).totpCode, '123456')
  assert.deepEqual(signedIn, [connection])
  assert.equal(connectCalls.length, 0)
})

test('a refused ticket returns to the sign-in form with the reason', async (t) => {
  connectAnswers = [new Error('This sign-in has expired. Start again')]
  const root = await mount(t, { redirectProviders: [{ name: 'Keycloak', startUrl: 'https://server.test/start' }] })
  await act(async () => button(root, 'login.ssoWith').props.onPress())
  await act(async () => providerReturn({ ticket: 'ticket-1', verifier: 'secret-1' }))
  assert.equal(find(root, 'Banner', 'message', 'This sign-in has expired. Start again').length, 1)
  assert.ok(field(root, 'login.identifier'))
  assert.deepEqual(signedIn, [])
})

test('a directory server labels the field as a username', async (t) => {
  const root = await mount(t, { passwordProvider: 'LDAP' })
  assert.ok(field(root, 'common.username'))
  assert.equal(field(root, 'login.identifier'), undefined)
})

test('only a directory server offers the local account, and turning it on signs in to the Matinee account', async (t) => {
  const plain = await mount(t)
  assert.equal(find(plain, 'Row', 'title', 'login.localAccount').length, 0)
  connectAnswers = [connection]
  const root = await mount(t, { passwordProvider: 'LDAP' })
  await act(async () => find(root, 'Row', 'title', 'login.localAccount')[0].props.toggle.onChange(true))
  assert.ok(field(root, 'login.identifier'))
  await act(async () => field(root, 'login.identifier').props.onChangeText('admin'))
  await act(async () => field(root, 'common.password').props.onChangeText('secret-pass'))
  await act(async () => button(root, 'login.submit').props.onPress())
  assert.deepEqual(sent(connectCalls[0]), ['https://server.test', 'admin', 'secret-pass', undefined, true])
})
