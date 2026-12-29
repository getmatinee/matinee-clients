// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for saved profiles

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const store = new Map<string, string>()
Object.assign(globalThis, { profileStore: store })

const stubs: Record<string, string> = {
  './durableStorage': 'export default {get:async(k)=>globalThis.profileStore.get(k)??null,set:async(k,v)=>{if(v===null)globalThis.profileStore.delete(k);else globalThis.profileStore.set(k,v)}}',
  './api': 'export const connectionScope=(c)=>c&&c.baseUrl&&c.userId?JSON.stringify([c.baseUrl,c.userId]):null',
}

registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(specifier, context)
  },
})

const profiles = await import('./profiles.ts')

const anna = { baseUrl: 'https://nas', userId: 'u-anna', username: 'anna', deviceToken: 'mtk_anna' }
const kim = { baseUrl: 'https://nas', userId: 'u-kim', username: 'kim', deviceToken: 'mtk_kim' }

test('the server answer to a switch decides the next step of the picker', () => {
  const cases: [string, number, unknown, ReturnType<typeof profiles.unlockOutcome>][] = [
    ['open', 200, { status: 'unlocked', kids_mode_active: true }, { kind: 'unlocked', kidsModeActive: true }],
    ['a PIN either kind', 401, { code: 'errors.profilePinRequired', accepts: ['profile_pin', 'kids_exit_pin'] }, { kind: 'pin', wrong: false, kidsExitOnly: false }],
    ['only the kids exit PIN', 401, { code: 'errors.profilePinRequired', accepts: ['kids_exit_pin'] }, { kind: 'pin', wrong: false, kidsExitOnly: true }],
    ['a wrong PIN', 401, { code: 'errors.profileWrongPin', accepts: ['profile_pin'] }, { kind: 'pin', wrong: true, kidsExitOnly: false }],
    ['locked for fifteen minutes', 429, { code: 'errors.tooManyAttempts' }, { kind: 'tooMany' }],
    ['a revoked token', 401, { error: 'Invalid token' }, { kind: 'revoked' }],
    ['an account an admin locked', 403, { error: 'Account is locked' }, { kind: 'locked', message: 'Account is locked' }],
    ['anything else', 500, null, { kind: 'failed', message: '' }],
  ]
  for (const [name, status, body, expected] of cases) assert.deepEqual(profiles.unlockOutcome(status, body), expected, name)
})

test('initials and colour stay the same for an account on every device', () => {
  assert.equal(profiles.profileInitials('Vera Viewer'), 'VV')
  assert.equal(profiles.profileInitials('kim'), 'KI')
  assert.equal(profiles.profileInitials('  '), '?')
  assert.deepEqual(profiles.profileColor('u-anna'), profiles.profileColor('u-anna'))
  assert.deepEqual(
    ['6bc453c5-9034-4541-ab54-62d20ec52d60', 'b50c3597-1b8b-4656-9895-b784b7441871', 'ce68903b-add1-492a-ba60-a0350282e5f5'].map((id) => profiles.profileColor(id).fill),
    ['#E7BE72', '#C7843F', '#96421F'],
    'pinned, so a phone and a TV of different versions draw an account alike',
  )
  const used = new Set(Array.from({ length: 60 }, (_, i) => profiles.profileColor(`6bc453c5-${i}`).fill))
  assert.equal(used.size, profiles.PROFILE_COLORS.length, 'every colour gets used')
})

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function hue(hex: string): { hue: number; saturation: number } {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  const h = delta === 0 ? 0 : max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return { hue: (h * 60 + 360) % 360, saturation: max === 0 ? 0 : delta / max }
}

test('every avatar colour is a warm brand tone whose initials stay readable', () => {
  for (const { fill, ink } of profiles.PROFILE_COLORS) {
    const [light, dark] = [luminance(fill), luminance(ink)].sort((a, b) => b - a)
    assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, `${ink} on ${fill}`)
    const tone = hue(fill)
    assert.ok(tone.hue >= 10 && tone.hue <= 45 && tone.saturation >= 0.4, `${fill} sits between terracotta and gold, no blue-grey`)
  }
  assert.deepEqual(profiles.PROFILE_COLORS.slice(0, 2).map((color) => color.fill), ['#B5502E', '#E7BE72'], 'terracotta and popcorn gold lead')
})

test('each saved profile keeps its own token, and forgetting one leaves the others signed in', async () => {
  store.clear()
  await profiles.rememberProfile(anna, { username: 'anna', display_name: 'Anna Adult', profile_pin_set: true, kids_mode_active: false }, true)
  await profiles.rememberProfile(kim, null, false)
  let list = await profiles.loadProfiles()
  assert.deepEqual(profiles.orderedProfiles(list).map((profile) => profile.displayName), ['Anna Adult', 'kim'])
  assert.equal(list.profiles[0].profilePinSet, true)
  const kimProfile = list.profiles.find((profile) => profile.userId === 'u-kim')!
  assert.equal((await profiles.profileConnection(kimProfile))?.deviceToken, 'mtk_kim')
  await profiles.setActiveProfile(kimProfile.key)
  assert.deepEqual(profiles.orderedProfiles(await profiles.loadProfiles()).map((profile) => profile.username), ['kim', 'anna'], 'the active profile comes first')
  list = await profiles.forgetProfile(kimProfile.key)
  assert.deepEqual(list.profiles.map((profile) => profile.username), ['anna'])
  assert.equal(list.active, null)
  assert.equal(await profiles.profileConnection(kimProfile), null, 'the token goes with the profile')
  assert.equal((await profiles.profileConnection(list.profiles[0]))?.deviceToken, 'mtk_anna')
  assert.ok([...store.values()].every((value) => !value.includes('mtk_') || value === 'mtk_anna'), 'no other token stays behind')
  assert.doesNotMatch(store.get('matinee.profiles') ?? '', /mtk_/, 'the profile list itself holds no token')
})

test('signing in again refreshes the profile and keeps what the server did not say', async () => {
  store.clear()
  await profiles.rememberProfile(anna, { username: 'anna', display_name: 'Anna Adult', profile_pin_set: true }, true)
  await profiles.rememberProfile({ ...anna, deviceToken: 'mtk_anna2' }, null, true)
  const [profile] = (await profiles.loadProfiles()).profiles
  assert.equal(profile.displayName, 'Anna Adult')
  assert.equal(profile.profilePinSet, true)
  assert.equal((await profiles.profileConnection(profile))?.deviceToken, 'mtk_anna2')
})

test('a saved profile follows the picture of its account, and keeps it while the server cannot be asked', async () => {
  store.clear()
  await profiles.rememberProfile(anna, { username: 'anna', avatar_url: '/api/avatars/0123456789abcdef0123456789abcdef.jpg' }, true)
  let [profile] = (await profiles.loadProfiles()).profiles
  assert.equal(profile.avatarUrl, '/api/avatars/0123456789abcdef0123456789abcdef.jpg')
  await profiles.rememberProfile(anna, null, true)
  ;[profile] = (await profiles.loadProfiles()).profiles
  assert.equal(profile.avatarUrl, '/api/avatars/0123456789abcdef0123456789abcdef.jpg', 'an offline start keeps the picture')
  await profiles.rememberProfile(anna, { username: 'anna', avatar_url: null }, true)
  ;[profile] = (await profiles.loadProfiles()).profiles
  assert.equal(profile.avatarUrl, undefined, 'a removed picture leaves the picker')
  const list = await profiles.updateProfile(profile.key, { avatarUrl: '/api/avatars/ffffffffffffffffffffffffffffffff.jpg' })
  assert.equal(list.profiles[0].avatarUrl, '/api/avatars/ffffffffffffffffffffffffffffffff.jpg')
})

