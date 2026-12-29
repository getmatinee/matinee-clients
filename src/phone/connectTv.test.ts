// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Drives the page that signs in a TV, the camera question asked once, a camera that does not start and the name of the TV that was approved

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act, type ReactNode } from 'react'
import { createRoot, type TestInstance } from 'test-renderer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const here = (path: string) => new URL(path, import.meta.url).href
let resume: (state: string) => void = () => {}
let asked = 0
let allowed = false
let result: { failure: string | null; device?: string } = { failure: null, device: '' }

test.mock.module('react-native', {
  exports: {
    AppState: { addEventListener: (_: string, fn: typeof resume) => { resume = fn; return { remove: () => {} } } },
    Linking: { openSettings: async () => {} },
    StyleSheet: { create: (styles: object) => styles, absoluteFill: {} },
    View: 'View',
  },
})
test.mock.module(here('../i18n.ts'), { exports: { t: (key: string, vars?: { name?: string }) => (vars?.name ? `${key} ${vars.name}` : key) } })
test.mock.module(here('./api/auth.ts'), { exports: { approvePairing: async () => '' } })
test.mock.module(here('./session.tsx'), { exports: { useSession: () => ({ connection: { baseUrl: 'https://server.test', username: 'anna' } }) } })
test.mock.module(here('./tvSignIn.ts'), { exports: { signInTv: async () => result } })
test.mock.module(here('./components/account/accountRules.ts'), { exports: { serverLabel: (url: string) => url } })
test.mock.module(here('./components/QrScanner.tsx'), {
  exports: { default: 'Scanner', requestCamera: async () => { asked++; return allowed }, cameraAllowed: async () => allowed },
})
test.mock.module(here('./components/Screen.tsx'), { exports: { default: ({ children }: { children: ReactNode }) => React.createElement('Screen', null, children) } })
test.mock.module(here('./components/StateView.tsx'), { exports: { Loading: 'Loading' } })
for (const [file, host] of [['browse/Banner', 'Banner'], ['Button', 'Button'], ['Txt', 'Text']]) {
  test.mock.module(here(`./components/${file}.tsx`), { exports: { default: host } })
}

const { default: ConnectTvScreen } = await import('./screens/ConnectTvScreen.tsx')

const all = (root: TestInstance, type: string) => root.queryAll((node) => node.type === type)
const messages = (root: TestInstance) => all(root, 'Banner').map((banner) => banner.props.message)

async function mount(t: { after: (fn: () => Promise<void>) => void }) {
  asked = 0
  const root = createRoot()
  await act(async () => root.render(React.createElement(ConnectTvScreen, { navigation: { goBack: () => {} } } as never)))
  t.after(async () => { await act(async () => root.unmount()) })
  return root.container
}

test('a refused camera is asked for once, and coming back only looks whether it is allowed now', async (t) => {
  allowed = false
  const root = await mount(t)
  assert.deepEqual(messages(root), ['pairing.cameraDenied'])
  await act(async () => resume('active'))
  await act(async () => resume('active'))
  assert.equal(asked, 1)
  allowed = true
  await act(async () => resume('active'))
  assert.equal(all(root, 'Scanner').length, 1)
  assert.equal(asked, 1)
})

test('a camera that does not start says so and can be tried again', async (t) => {
  allowed = true
  const root = await mount(t)
  await act(async () => all(root, 'Scanner')[0].props.onFailed())
  assert.deepEqual(messages(root), ['pairing.cameraFailed'])
  assert.equal(all(root, 'Scanner').length, 0)
  await act(async () => all(root, 'Button')[0].props.onPress())
  assert.equal(all(root, 'Scanner').length, 1)
  assert.deepEqual(messages(root), [])
})

test('the page names the TV it signed in where the server tells its name', async (t) => {
  for (const [device, message] of [['Living room TV', 'pairing.approvedNamed Living room TV'], ['', 'pairing.approved']]) {
    result = { failure: null, device }
    const root = await mount(t)
    await act(async () => all(root, 'Scanner')[0].props.onScanned('code'))
    assert.deepEqual(messages(root), [message])
  }
})
