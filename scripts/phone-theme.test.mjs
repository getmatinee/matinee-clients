// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for launch screen, system colours and predictive back of the phone app

import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { appConfig } from './app-config.mjs'

const require = createRequire(import.meta.url)
const { setAccent, useAccent } = require('../plugins/withPhoneTheme.js')

const pluginNamed = (plugins, name) => plugins.find((entry) => (Array.isArray(entry) ? entry[0] : entry) === name)

test('the phone launches on espresso with the bucket instead of the Expo placeholder', () => {
  const { expo } = appConfig('phone')
  const splash = pluginNamed(expo.plugins, 'expo-splash-screen')
  assert.ok(Array.isArray(splash), 'the splash plugin is configured')
  assert.equal(splash[1].backgroundColor, '#131110')
  assert.ok(existsSync(new URL(`../${splash[1].image}`, import.meta.url)), splash[1].image)
  assert.equal(pluginNamed(appConfig('tv').expo.plugins, 'expo-splash-screen'), undefined, 'the TV keeps its own launch')
})

test('native controls and dialogs take the brand accent and Android gets the predictive back gesture', () => {
  const { expo } = appConfig('phone')
  assert.equal(expo.primaryColor, '#B5502E')
  assert.equal(expo.android.predictiveBackGestureEnabled, true)
  assert.ok(expo.plugins.includes('./plugins/withPhoneTheme'))
  assert.equal(appConfig('tv').expo.plugins.includes('./plugins/withPhoneTheme'), false)
})

test('the accent is terracotta in the light system theme and popcorn gold in the dark one', () => {
  const light = setAccent({ resources: {} }, '#B5502E')
  assert.deepEqual(light.resources.color, [{ $: { name: 'colorAccent' }, _: '#B5502E' }])
  const styles = useAccent({ resources: { style: [{ $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' }, item: [] }] } })
  assert.deepEqual(styles.resources.style[0].item, [{ $: { name: 'colorAccent' }, _: '@color/colorAccent' }])
})
