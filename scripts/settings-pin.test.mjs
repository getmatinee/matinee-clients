// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The settings pages save one field at a time and take a refused value back, and the PIN dialog keeps the remote away from them

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all, marked, one } from './host-tree.mjs'
import { mockMotion } from './motion-mock.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
const backHandlers = new Set()
let attempts = []
let answer = async () => {}
let focusInput = () => {}
let accountAnswer = async () => ({ kids_mode_active: true, kids_profile_enabled: true })
const preferenceWrites = []
let preferenceWrite = async () => {}
let accountWrite = async () => ({})
let kidsActivation = async () => {}
const wrongPin = () => Object.assign(new Error('Wrong PIN'), { status: 401, code: 'kids.wrongPin' })
const platform = { OS: 'android' }

test.mock.module('react-native', { exports: {
  View: 'View', ScrollView: 'ScrollView', Pressable: 'Pressable', TVFocusGuideView: 'Guide',
  TextInput: ({ ref, ...props }) => {
    React.useImperativeHandle(ref, () => ({ focus: () => focusInput() }))
    return React.createElement('TextInput', props)
  },
  Animated: { View: 'AnimatedView', Value: class {}, spring: () => ({ start() {} }) },
  StyleSheet: { create: (styles) => styles, absoluteFill: {} },
  BackHandler: { addEventListener: (_event, handler) => {
    backHandlers.add(handler)
    return { remove: () => backHandlers.delete(handler) }
  } },
  Platform: platform, TVEventControl: {},
} })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })
mock('../src/api.ts', {
  getAccount: () => accountAnswer(),
  getUserPreferences: async () => ({ autoplay_next: true, autoplay_countdown_seconds: 12, auto_skip_intro: false, subtitle_size: 'large', subtitle_color: 'cyan', subtitle_background: 'outline' }),
  currentConnection: () => ({ username: 'Viewer', baseUrl: 'https://server.test' }),
  deactivateKidsMode: async (pin) => { attempts.push(pin); await answer(pin) },
  activateKidsMode: () => kidsActivation(), clearConnection: async () => {},
  setUserPreferences: async (patch) => { preferenceWrites.push(patch); await preferenceWrite(patch) },
  updateAccountFields: (patch) => accountWrite(patch),
})
mock('../src/appSettings.ts', {
  COVER_SIZE_MIN: -2, COVER_SIZE_MAX: 2,
  getTVSettings: async () => ({ coverSizeStep: 0, uiSounds: true, volumeLeveling: true }),
  updateTVSettings: async () => ({}),
})
mock('../src/i18n.ts', { t: (key) => key, getLocale: () => 'en_US', setLocale: () => {} })
mock('../src/locales.ts', { SUPPORTED_LOCALES: ['en_US'], LOCALE_LABELS: { en_US: 'English' } })
mock('../src/theme.ts', {
  cardSurface: {}, inputBase: {}, colors: {}, radius: {}, focus: {}, textStyles: { body: {}, section: {} },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
})
mock('../src/layout.ts', { pagePadding: 24, safeMarginY: 27 })
mock('../src/trackLanguage.ts', { languageName: (value) => value })
mock('../src/lib/uiSound.ts', { playUiSound: () => {} })
mock('../src/components/LanguagePicker.tsx', { default: 'LanguagePicker', ORIGINAL_AUDIO: 'original' })
mock('../src/components/Txt.tsx', { default: 'Text' })
mock('../src/components/NowPlayingChip.tsx', { default: 'NowPlaying' })
mock('../src/components/SubtitlePreview.tsx', { default: 'SubtitlePreview' })
mock('../src/components/ChoiceSheet.tsx', { default: 'Choice' })
mock('../src/components/QRCode.tsx', { default: 'QRCode' })
mockMotion(test)

const { default: Dialog } = await import('../src/components/Dialog.tsx')
mock('../src/components/Dialog.tsx', { default: marked('Dialog', Dialog) })
const { PRIVACY_URL } = await import('../src/privacyPolicy.ts')
const { default: SettingsScreen } = await import('../src/screens/SettingsScreen.tsx')
const button = (node, label) => all(node, 'Pressable').find((pressable) =>
  all(pressable, 'Text').some((text) => text.props.children === label))
const input = (root) => one(root.container, 'TextInput')
const inputWrapper = (root) => input(root).parent
const dialog = (root) => one(root.container, 'Dialog')
// Labels of the rows that say their value could not be saved
const failures = (root) => all(root.container, 'Text').filter((text) => text.props.children === 'common.changeSaveFailed').map((text) => text.parent.children[0].props.children)
const openPage = (root, heading) => act(async () => button(root.container, heading).props.onFocus())
const shownValue = (root, label) => all(button(root.container, label), 'Text').map((text) => text.props.children).filter((text) => text !== 'common.changeSaveFailed').at(-1)
const checked = (root, label) => button(root.container, label).props.accessibilityState.checked
async function choose(root, label, value) {
  await act(async () => button(root.container, label).props.onPress())
  const sheet = one(root.container, 'Choice').props
  await act(async () => {
    sheet.onSelect(value)
    sheet.onClose()
  })
  return sheet
}
const hasError = (root) => all(root.container, 'Text').some((text) => text.props.children === 'kids.wrongPin')

async function mount(t) {
  attempts = []
  answer = async () => {}
  const events = { focus: 0, changed: 0, back: 0 }
  focusInput = () => { events.focus++ }
  const root = createRoot()
  await act(async () => root.render(React.createElement(SettingsScreen, {
    onSignOut() {}, onSwitchProfile() {}, onKidsModeChanged: () => { events.changed++ },
  })))
  t.after(async () => { await act(async () => root.unmount()); assert.equal(backHandlers.size, 0) })
  return { root, events }
}

const openPin = (root) => act(async () => button(root.container, 'kids.exitMode').props.onPress())

test('PIN input owns preferred focus and remote select requests its native keyboard', async (t) => {
  const { root, events } = await mount(t)
  await openPin(root)
  const preferred = all(dialog(root), 'Pressable').filter((node) => node.props.hasTVPreferredFocus)
  assert.deepEqual(preferred.map((node) => all(node, 'TextInput').length ? 'input' : 'button'), ['input'])
  assert.equal(inputWrapper(root).props.focusable, true)
  assert.equal(input(root).props.focusable, false)
  assert.equal(input(root).props.keyboardType, 'number-pad')
  assert.equal(input(root).props.secureTextEntry, true)
  const submit = button(dialog(root), 'kids.exitMode')
  assert.equal(submit.props.disabled, true)
  assert.equal(submit.props.hasTVPreferredFocus, false)
  await act(async () => submit.props.onPress())
  assert.deepEqual(attempts, [])
  await act(async () => inputWrapper(root).props.onPress())
  assert.equal(events.focus, 1)
})

test('opening the dialog excludes background settings without remounting its focus guide', async (t) => {
  const { root } = await mount(t)
  const background = one(root.container, (node) => node.type === 'Guide' && node.props.focusable !== undefined)
  assert.equal(background.props.focusable, true)
  for (let cycle = 0; cycle < 2; cycle++) {
    await openPin(root)
    assert.equal(all(background, 'ScrollView').length, 1)
    assert.equal(background.props.focusable, false)
    assert.equal(all(background, 'Dialog').length, 0)
    const trap = one(dialog(root), 'Guide')
    for (const direction of ['Up', 'Down', 'Left', 'Right']) assert.equal(trap.props[`trapFocus${direction}`], true)
    assert.notEqual(trap.props.focusable, false)
    await act(async () => button(dialog(root), 'common.cancel').props.onPress())
    assert.equal(background.props.focusable, true)
  }
})

test('wrong PIN keeps entry usable and a corrected PIN exits Kids mode once', async (t) => {
  const { root, events } = await mount(t)
  answer = async (pin) => { if (pin !== '9876') throw wrongPin() }
  await openPin(root)
  await act(async () => input(root).props.onChangeText('12x34'))
  assert.equal(input(root).props.value, '1234')
  assert.equal(button(dialog(root), 'kids.exitMode').props.disabled, false)
  await act(async () => button(dialog(root), 'kids.exitMode').props.onPress())
  assert.deepEqual(attempts, ['1234'])
  assert.equal(hasError(root), true)
  assert.equal(events.changed, 0)
  await act(async () => inputWrapper(root).props.onPress())
  assert.equal(events.focus, 1)
  await act(async () => input(root).props.onChangeText('9876'))
  await act(async () => input(root).props.onSubmitEditing())
  assert.deepEqual(attempts, ['1234', '9876'])
  assert.equal(events.changed, 1)
  assert.equal(all(root.container, 'Dialog').length, 0)
})

test('six digits submit automatically and rate limiting keeps the dialog available', async (t) => {
  const { root, events } = await mount(t)
  answer = async () => { throw { status: 429 } }
  await openPin(root)
  await act(async () => input(root).props.onChangeText('123'))
  await act(async () => input(root).props.onSubmitEditing())
  assert.deepEqual(attempts, [])
  await act(async () => input(root).props.onChangeText('123456'))
  assert.deepEqual(attempts, ['123456'])
  assert.ok(all(root.container, 'Text').some((text) => text.props.children === 'kids.tooManyAttempts'))
  assert.equal(events.changed, 0)
  assert.equal(input(root).props.value, '123456')
  assert.equal(button(dialog(root), 'kids.exitMode').props.disabled, false)
  answer = async () => {}
  await act(async () => input(root).props.onChangeText('654321'))
  assert.deepEqual(attempts, ['123456', '654321'])
  assert.equal(events.changed, 1)
  assert.equal(all(root.container, 'Dialog').length, 0)
})

test('cancel and hardware Back clear PIN state without leaving settings or exiting Kids mode', async (t) => {
  const { root, events } = await mount(t)
  answer = async () => { throw wrongPin() }
  for (const hardwareBack of [false, true]) {
    await openPin(root)
    assert.equal(input(root).props.value, '')
    assert.equal(hasError(root), false)
    await act(async () => input(root).props.onChangeText('1234'))
    await act(async () => button(dialog(root), 'kids.exitMode').props.onPress())
    assert.equal(hasError(root), true)
    if (hardwareBack) {
      assert.equal(backHandlers.size, 1)
      await act(async () => assert.equal([...backHandlers][0](), true))
    } else {
      await act(async () => button(dialog(root), 'common.cancel').props.onPress())
    }
    assert.equal(all(root.container, 'Dialog').length, 0)
    assert.equal(backHandlers.size, 0)
    assert.equal(events.back, 0)
    assert.equal(events.changed, 0)
  }
  assert.deepEqual(attempts, ['1234', '1234'])
})

const adultAccount = (extra = {}) => async () => ({ kids_mode_active: false, kids_profile_enabled: true, ...extra })
const kidsAccount = async () => ({ kids_mode_active: true, kids_profile_enabled: true })
const pageNames = ['common.account', 'common.playback', 'userSettings.languagesTab', 'tv.settingsTvSection', 'kids.mode']

test('the remote opens a page by moving over its name, and only the first one asks for the focus, once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  accountAnswer = adultAccount()
  t.after(() => { accountAnswer = kidsAccount })
  const { root } = await mount(t)
  const claims = () => pageNames.filter((name) => button(root.container, name).props.hasTVPreferredFocus)
  assert.deepEqual(claims(), ['common.account'])
  assert.ok(button(root.container, 'tv.settingsSignOut'))
  await act(async () => t.mock.timers.tick(400))
  assert.deepEqual(claims(), [], 'the names never pull the focus out of the rows later')
  await openPage(root, 'common.playback')
  assert.equal(button(root.container, 'tv.settingsSignOut'), undefined)
  assert.ok(button(root.container, 'player.autoplayNext'))
  await choose(root, 'account.autoplayCountdown', 15)
  assert.equal(button(root.container, 'account.autoplayCountdown').props.hasTVPreferredFocus, true, 'the row takes the focus back from its sheet')
  await act(async () => t.mock.timers.tick(400))
  assert.deepEqual([claims(), button(root.container, 'account.autoplayCountdown').props.hasTVPreferredFocus], [[], false])
})

test('until the account answers, a child sees neither the adult settings nor Sign out, and Retry loads them', async (t) => {
  t.after(() => { accountAnswer = kidsAccount })
  accountAnswer = async () => { throw new Error('Network Error') }
  const { root } = await mount(t)
  const offered = (page) => pageNames.filter((name) => button(page.container, name))
  assert.deepEqual(offered(root), [])
  assert.ok(button(root.container, 'Network Error'))
  accountAnswer = kidsAccount
  await act(async () => button(root.container, 'Network Error').props.onPress())
  assert.deepEqual(offered(root), ['kids.mode'], 'Kids mode has to end before anything else can change')
  assert.equal(button(root.container, 'tv.settingsSignOut'), undefined)
  assert.equal(button(root.container, 'phone.shellSwitchProfile'), undefined)
  assert.ok(button(root.container, 'kids.exitMode'))
  accountAnswer = adultAccount()
  const adult = await mount(t)
  assert.deepEqual(offered(adult.root), pageNames)
  assert.ok(button(adult.root.container, 'tv.settingsSignOut'))
  assert.ok(button(adult.root.container, 'phone.shellSwitchProfile'))
  assert.equal(button(adult.root.container, 'Network Error'), undefined)
})

test('subtitle appearance offers every size, colour and background, previews the choice and saves only the field that changed', async (t) => {
  accountAnswer = adultAccount()
  t.after(() => {
    accountAnswer = kidsAccount
    preferenceWrite = async () => {}
  })
  preferenceWrites.length = 0
  const { root } = await mount(t)
  await openPage(root, 'userSettings.languagesTab')
  const color = await choose(root, 'account.subtitleColor', 'yellow')
  assert.deepEqual([color.selected, color.choices.map((choice) => choice.value)], ['cyan', ['white', 'yellow', 'cyan', 'green']])
  assert.deepEqual(preferenceWrites, [{ subtitle_color: 'yellow' }])
  await act(async () => button(root.container, 'account.subtitleBackground').props.onPress())
  const background = one(root.container, 'Choice').props
  assert.deepEqual(background.choices.map((choice) => choice.value), ['translucent', 'outline', 'solid'])
  assert.deepEqual(background.preview.props.children.props.appearance, { subtitle_size: 'large', subtitle_color: 'yellow', subtitle_background: 'outline' })
  await act(async () => background.onClose())
  preferenceWrite = async () => { throw new Error('kids_mode_active') }
  const size = await choose(root, 'account.subtitleSize', 'small')
  assert.deepEqual(size.choices.map((choice) => choice.value), ['small', 'medium', 'large', 'extra_large'])
  assert.equal(shownValue(root, 'account.subtitleSize'), 'subtitleSize.large', 'a refused save puts the old size back')
  assert.deepEqual(failures(root), ['account.subtitleSize'])
})

test('the autoplay countdown keeps the length the web app stored, saves that one field and takes a refused save back', async (t) => {
  accountAnswer = adultAccount()
  t.after(() => {
    accountAnswer = kidsAccount
    preferenceWrite = async () => {}
  })
  preferenceWrites.length = 0
  const { root } = await mount(t)
  await openPage(root, 'common.playback')
  assert.equal(shownValue(root, 'account.autoplayCountdown'), '12 common.seconds')
  await choose(root, 'account.autoplayCountdown', 15)
  assert.deepEqual(preferenceWrites, [{ autoplay_countdown_seconds: 15 }])
  assert.equal(shownValue(root, 'account.autoplayCountdown'), '15 common.seconds')
  preferenceWrite = async () => { throw new Error('offline') }
  await choose(root, 'account.autoplayCountdown', 5)
  assert.equal(shownValue(root, 'account.autoplayCountdown'), '15 common.seconds')
  assert.deepEqual(failures(root), ['account.autoplayCountdown'])
})

test('a refused save takes back its own field alone, and a later save clears the notice', async (t) => {
  accountAnswer = adultAccount()
  t.after(() => {
    accountAnswer = kidsAccount
    preferenceWrite = async () => {}
  })
  const { root } = await mount(t)
  await openPage(root, 'userSettings.languagesTab')
  let refuse
  preferenceWrite = () => new Promise((_, reject) => { refuse = () => reject(new Error('offline')) })
  await choose(root, 'account.subtitleSize', 'small')
  const refuseSize = refuse
  preferenceWrite = async () => {}
  await choose(root, 'account.subtitleColor', 'yellow')
  await act(async () => refuseSize())
  assert.deepEqual([shownValue(root, 'account.subtitleSize'), shownValue(root, 'account.subtitleColor')], ['subtitleSize.large', 'subtitleColor.yellow'])
  assert.deepEqual(failures(root), ['account.subtitleSize'])
  await choose(root, 'account.subtitleSize', 'small')
  assert.deepEqual(failures(root), [])
})

test('a language or subtitle rule the server refuses goes back to the stored one and says so in its row', async (t) => {
  accountAnswer = adultAccount({ preferred_audio_language: 'de', preferred_subtitle_language: 'fr', subtitles_when_foreign_audio: true })
  accountWrite = async () => { throw new Error('offline') }
  kidsActivation = async () => { throw new Error('offline') }
  t.after(() => {
    accountAnswer = kidsAccount
    accountWrite = async () => ({})
    kidsActivation = async () => {}
  })
  const { root } = await mount(t)
  await openPage(root, 'userSettings.languagesTab')
  for (const [label, old] of [['userSettings.preferredAudio', 'de'], ['userSettings.preferredSubtitles', 'fr']]) {
    await act(async () => button(root.container, label).props.onPress())
    const picker = one(root.container, 'LanguagePicker')
    assert.equal(picker.props.selected, old)
    await act(async () => {
      picker.props.onSelect('en')
      picker.props.onClose()
    })
    assert.equal(shownValue(root, label), old)
    assert.deepEqual(failures(root), [label])
    assert.equal(button(root.container, label).props.hasTVPreferredFocus, true, 'the row that opened the sheet takes the focus back')
  }
  await act(async () => button(root.container, 'userSettings.subtitlesForeignAudio').props.onPress())
  assert.equal(checked(root, 'userSettings.subtitlesForeignAudio'), true)
  assert.deepEqual(failures(root), ['userSettings.subtitlesForeignAudio'])
  await openPage(root, 'kids.mode')
  await act(async () => button(root.container, 'kids.activateMode').props.onPress())
  const texts = all(root.container, 'Text').map((text) => text.props.children)
  assert.ok(texts.indexOf('tv.kidsActivateFailed') > texts.indexOf('kids.activateMode'), 'the reason stands at the row')
})

test('the privacy policy opens as a code with its address, and closing it gives the row the focus back', async (t) => {
  accountAnswer = adultAccount()
  t.after(() => { accountAnswer = kidsAccount })
  const { root } = await mount(t)
  await openPage(root, 'tv.settingsTvSection')
  for (const close of [() => button(dialog(root), 'common.close').props.onPress(), () => [...backHandlers][0]()]) {
    await act(async () => button(root.container, 'settingsAbout.privacy').props.onPress())
    assert.equal(one(dialog(root), 'QRCode').props.value, PRIVACY_URL)
    assert.ok(all(dialog(root), 'Text').some((text) => text.props.children === 'get-matinee.com/privacy-policy-apps/'))
    await act(async () => close())
    assert.equal(all(root.container, 'Dialog').length, 0)
    assert.equal(button(root.container, 'settingsAbout.privacy').props.hasTVPreferredFocus, true)
  }
})

test('no row repeats the name of its page', async (t) => {
  t.after(() => { accountAnswer = kidsAccount })
  for (const answer of [adultAccount(), kidsAccount]) {
    accountAnswer = answer
    const { root } = await mount(t)
    for (const name of pageNames.filter((entry) => button(root.container, entry))) {
      await openPage(root, name)
      assert.equal(all(root.container, 'Text').filter((text) => text.props.children === name).length, 1, name)
    }
  }
})

test('a cancelled PIN dialog hands the focus back to the row that opened it, for a moment only', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { root } = await mount(t)
  await act(async () => t.mock.timers.tick(400))
  const row = () => button(root.container, 'kids.exitMode').props.hasTVPreferredFocus
  assert.ok(!row())
  await openPin(root)
  assert.ok(!row())
  await act(async () => button(dialog(root), 'common.cancel').props.onPress())
  assert.equal(row(), true)
  await act(async () => t.mock.timers.tick(400))
  assert.ok(!row())
})

test('the PIN field has a name for the screen reader', async (t) => {
  const { root } = await mount(t)
  await openPin(root)
  assert.equal(inputWrapper(root).props.accessibilityLabel, 'tv.kidsPinTitle')
})
