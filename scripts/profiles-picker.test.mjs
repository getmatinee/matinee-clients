// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the profile picker and its PIN entry

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
mock('../src/connectivity.ts', { onServerRecovered: () => () => {} })
let backHandlers = []
// The handler registered last is asked first, as on Android
const pressBack = () => [...backHandlers].reverse().some((handler) => handler({ timeStamp: performance.now() }))
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, View: 'View', Image: 'Image', ActivityIndicator: 'Spinner', Pressable: 'Pressable', TVFocusGuideView: 'Guide',
  StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  BackHandler: { addEventListener: (_event, handler) => { backHandlers.push(handler); return { remove: () => { backHandlers = backHandlers.filter((entry) => entry !== handler) } } } }, TVEventControl: {},
} })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/i18n.ts', { t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key) })
mock('../src/lib/uiSound.ts', { playUiSound() {} })
mock('../src/components/Txt.tsx', { default: 'Text' })
mock('../src/components/FocusButton.tsx', { default: 'Button' })
mock('../src/components/ProfileAvatar.tsx', { default: 'Avatar' })
mockMotion(test)

const { default: ProfilesScreen, outcomeView } = await import('../src/screens/ProfilesScreen.tsx')

const profile = (userId, displayName, extra = {}) => ({
  key: `server|${userId}`, baseUrl: 'server', userId, username: userId, displayName, profilePinSet: false, kidsModeActive: false, locked: '', ...extra,
})
const admin = profile('admin', 'Ada Admin')
const viewer = profile('viewer', 'Vera Viewer', { profilePinSet: true })
const kid = profile('kid', 'Kim', { kidsModeActive: true })

async function picker(t, { profiles = [admin, viewer, kid], answers = [], choose, onBack } = {}) {
  const calls = []
  const added = []
  const root = createRoot()
  const answer = async (purpose, picked, pin) => {
    calls.push([purpose, picked.userId, pin])
    const next = answers.shift()
    return (typeof next === 'function' ? next() : next) ?? { kind: 'unlocked', kidsModeActive: false }
  }
  const show = (covered) => act(async () => root.render(React.createElement(ProfilesScreen, {
    profiles, activeKey: admin.key, choose, onBack, covered,
    onChoose: (picked, pin) => answer('switch', picked, pin),
    onRemove: (picked, pin) => answer('remove', picked, pin),
    onAdd: () => added.push(true),
  })))
  await show(false)
  t.after(async () => { await act(async () => root.unmount()) })
  const tile = (name) => all(root.container, (node) => node.type === 'Pressable' && node.props.accessibilityLabel === name)[0]
  const texts = () => all(root.container, 'Text').map((node) => node.props.children)
  const key = (label) => all(root.container, (node) => node.type === 'Pressable' && node.props.accessibilityLabel === label)[0]
  const press = (node) => act(async () => node.props.onPress())
  const busy = (name) => all(tile(name), 'Spinner').length === 1
  return { root, calls, added, tile, texts, key, press, busy, show }
}

test('every outcome that is not a switch says why, and only a PIN request keeps the pad open', () => {
  const cases = [
    [{ kind: 'pin', wrong: false, kidsExitOnly: false }, { pad: { message: 'errors.profilePinRequired', failed: false }, notice: '' }],
    [{ kind: 'pin', wrong: false, kidsExitOnly: true }, { pad: { message: 'phone.shellKidsExitPinNeeded', failed: false }, notice: '' }],
    [{ kind: 'pin', wrong: true, kidsExitOnly: false }, { pad: { message: 'errors.profileWrongPin', failed: true }, notice: '' }],
    [{ kind: 'tooMany' }, { pad: null, notice: 'errors.tooManyAttempts' }],
    [{ kind: 'revoked' }, { pad: null, notice: 'phone.shellProfileEnded {"name":"Vera Viewer"}' }],
    [{ kind: 'locked', message: 'Account is locked' }, { pad: null, notice: 'phone.shellProfileLocked' }],
    [{ kind: 'failed', message: '' }, { pad: null, notice: 'phone.shellSwitchFailed' }],
  ]
  for (const [outcome, view] of cases) assert.deepEqual(outcomeView(outcome, viewer), view, outcome.kind)
  assert.equal(outcomeView({ kind: 'pin', wrong: false, kidsExitOnly: false }, viewer, 'remove').pad.message, 'tv.profileRemovePin', 'a removal says what the PIN is for')
  assert.equal(outcomeView({ kind: 'failed', message: '' }, viewer, 'remove').notice, 'common.changeSaveFailed', 'a removal is no switch')
})

test('a PIN asked for opens the number pad, which hides the digits, takes four to six and sends them once', async (t) => {
  const page = await picker(t, { answers: [{ kind: 'pin', wrong: false, kidsExitOnly: false }, { kind: 'pin', wrong: true, kidsExitOnly: false }] })
  await page.press(page.tile('Vera Viewer'))
  assert.ok(page.texts().includes('errors.profilePinRequired'))
  assert.ok(page.texts().includes('Vera Viewer'), 'the pad is titled with the profile it opens')
  for (const digit of ['2', '2', '2']) await page.press(page.key(digit))
  assert.equal(page.key('phone.shellSwitchProfileAction').props.disabled, true)
  for (const digit of ['2', '9', '9', '9']) await page.press(page.key(digit))
  await page.press(page.key('common.delete'))
  assert.ok(!page.texts().some((text) => /\d{2}/.test(String(text))), 'no digit is ever drawn')
  await page.press(page.key('phone.shellSwitchProfileAction'))
  assert.deepEqual(page.calls.at(-1), ['switch', 'viewer', '22229'])
  assert.ok(page.texts().includes('errors.profileWrongPin'))
  assert.equal(page.key('phone.shellSwitchProfileAction').props.disabled, true, 'a wrong PIN clears the digits')
})

test('a lockout closes the pad and stays on the picker with the reason', async (t) => {
  const page = await picker(t, { answers: [{ kind: 'pin', wrong: false, kidsExitOnly: true }, { kind: 'tooMany' }] })
  await page.press(page.tile('Vera Viewer'))
  assert.ok(page.texts().includes('phone.shellKidsExitPinNeeded'))
  for (const digit of ['1', '1', '1', '1']) await page.press(page.key(digit))
  await page.press(page.key('phone.shellSwitchProfileAction'))
  assert.equal(page.key('1'), undefined)
  assert.ok(page.texts().includes('errors.tooManyAttempts'))
})

test('a locked account cannot be opened, and Add profile goes to the sign-in', async (t) => {
  const page = await picker(t, { profiles: [admin, profile('viewer', 'Vera Viewer', { locked: 'Account is locked' })] })
  assert.equal(page.tile('Vera Viewer').props.disabled, true)
  assert.ok(page.texts().includes('phone.shellProfileLocked'))
  await page.press(page.tile('phone.shellAddProfile'))
  assert.equal(page.added.length, 1)
})

test('editing asks before a profile is removed, and the removal goes through the same check as a switch', async (t) => {
  const page = await picker(t)
  await act(async () => one(page.root.container, (node) => node.type === 'Button' && node.props.label === 'phone.shellEditProfiles').props.onPress())
  assert.ok(page.texts().includes('phone.shellEditProfiles'))
  await page.press(page.tile('Kim'))
  assert.deepEqual(page.calls, [], 'nothing happens before the confirmation')
  const confirm = one(page.root.container, (node) => node.type === 'Button' && node.props.label === 'phone.shellRemoveProfile')
  await act(async () => confirm.props.onPress())
  assert.deepEqual(page.calls, [['remove', 'kid', '']])
})

test('a profile just added goes through the switch check at once', async (t) => {
  const page = await picker(t, { choose: viewer, answers: [{ kind: 'pin', wrong: false, kidsExitOnly: false }] })
  assert.deepEqual(page.calls, [['switch', 'viewer', '']])
  assert.ok(page.texts().includes('errors.profilePinRequired'))
})

test('the first circle takes the focus at the start, and closing the PIN pad gives it back to the circle the pad came from', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = await picker(t, { answers: [{ kind: 'pin', wrong: false, kidsExitOnly: false }] })
  assert.equal(page.tile('Ada Admin').props.hasTVPreferredFocus, true)
  await act(async () => t.mock.timers.tick(400))
  assert.equal(page.tile('Ada Admin').props.hasTVPreferredFocus, false, 'the request ends, so a later render cannot pull the focus back')
  await page.press(page.tile('Vera Viewer'))
  await act(async () => one(page.root.container, (node) => node.type === 'Button' && node.props.label === 'common.cancel').props.onPress())
  assert.equal(page.tile('Vera Viewer').props.hasTVPreferredFocus, true)
  assert.equal(page.tile('Ada Admin').props.hasTVPreferredFocus, false)
})

test('the pressed circle shows that its switch is under way, and Back waits for the answer', async (t) => {
  let answer
  const left = []
  const page = await picker(t, { answers: [() => new Promise((resolve) => { answer = resolve })], onBack: () => left.push(true) })
  assert.equal(page.busy('Vera Viewer'), false)
  await page.press(page.tile('Vera Viewer'))
  assert.deepEqual(['Ada Admin', 'Vera Viewer', 'Kim'].map(page.busy), [false, true, false])
  assert.equal(pressBack(), true)
  assert.deepEqual(left, [])
  await act(async () => answer({ kind: 'tooMany' }))
  assert.equal(page.busy('Vera Viewer'), false)
  assert.equal(pressBack(), true)
  assert.deepEqual(left, [true])
})

test('at the start Back opens no exit question while a switch is under way', async (t) => {
  let answer
  const page = await picker(t, { answers: [() => new Promise((resolve) => { answer = resolve })] })
  assert.equal(pressBack(), false, 'the root asks whether to leave')
  await page.press(page.tile('Kim'))
  assert.equal(pressBack(), true)
  await act(async () => answer({ kind: 'tooMany' }))
  assert.equal(pressBack(), false)
})

test('a switch that breaks off says so and frees the page', async (t) => {
  const page = await picker(t, { answers: [() => { throw new Error('disk full') }] })
  await page.press(page.tile('Vera Viewer'))
  assert.ok(page.texts().includes('phone.shellSwitchFailed'))
  assert.equal(page.busy('Vera Viewer'), false)
  assert.equal(page.tile('Vera Viewer').props.disabled, false)
  assert.equal(page.tile('Vera Viewer').props.hasTVPreferredFocus, true)
})

test('the exit question takes the page out of the focus search and gives the focus back to the control it came from', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = await picker(t)
  await act(async () => t.mock.timers.tick(400))
  const guide = () => all(page.root.container, 'Guide')[0].props.focusable
  const edit = () => one(page.root.container, (node) => node.type === 'Button' && node.props.label === 'phone.shellEditProfiles')
  const asking = () => [...['Ada Admin', 'Vera Viewer', 'Kim', 'phone.shellAddProfile'].filter((name) => page.tile(name).props.hasTVPreferredFocus), ...(edit().props.hasTVPreferredFocus ? ['edit'] : [])]
  const question = async () => {
    await page.show(true)
    assert.deepEqual([guide(), asking()], [false, []])
    await page.show(false)
    assert.equal(guide(), true)
    const asked = asking()
    await act(async () => t.mock.timers.tick(400))
    assert.deepEqual(asking(), [])
    return asked
  }
  await act(async () => page.tile('Kim').props.onFocus())
  assert.deepEqual(await question(), ['Kim'])
  await act(async () => page.tile('phone.shellAddProfile').props.onFocus())
  assert.deepEqual(await question(), ['phone.shellAddProfile'])
  await act(async () => edit().props.onFocus())
  assert.deepEqual(await question(), ['edit'])
})
