// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the setup page a TV serves

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setupPage } from './setupPage.ts'

const hostile = `</script><img src=x onerror="alert(1)">'&\u2028`
const page = setupPage('de"><x', (key) => `${key} ${hostile}`)

test('a translation cannot close the script or add markup to the page', () => {
  assert.equal(page.match(/<\/script>/g)?.length, 2, 'only the data block and the script close')
  assert.equal(page.match(/<img\b/g)?.length, 1, 'only the bundled wordmark is allowed')
  assert.equal(page.includes('onerror="'), false)
  assert.ok(page.startsWith('<!doctype html>\n<html lang="de&#34;&#62;&#60;x">'))
  const data = page.match(/<script type="application\/json" id="setup-strings">([^]*?)<\/script>/)?.[1] ?? ''
  assert.equal(JSON.parse(data).connect, `connect.connect ${hostile}`, 'the script gets the text back unchanged')
  assert.equal(/[\u2028\u2029]/.test(data), false)
})

test('the phone sees the TV wordmark even before a server has been chosen', () => {
  const png = readFileSync(new URL('../assets/wordmark.png', import.meta.url), 'base64')
  const image = page.match(/<img\b[^>]*>/)?.[0] ?? ''
  assert.match(image, /alt="Matinee"/)
  assert.ok(image.includes(`src="data:image/png;base64,${png}"`))
})

test('the page loads nothing from another host and posts only to its own address', () => {
  assert.equal(/\b(src|href)=["']?(https?:)?\/\//i.test(page), false)
  assert.equal(/@import|url\(/.test(page), false, 'no stylesheet loads anything')
  assert.deepEqual(page.match(/fetch\([^,]+/g), ['fetch(api'])
  assert.ok(page.includes(`var api = location.pathname.replace(/\\/+$/, '') + '/api'`))
})

test('the inline script parses', () => {
  const script = page.match(/<script>([^]*?)<\/script>/)?.[1] ?? ''
  assert.doesNotThrow(() => new Function(script))
})

test('every field has a label and the attributes a phone keyboard and a password manager need', () => {
  const inputs = [...page.matchAll(/<input ([^>]*)>/g)].map((match) => match[1])
  assert.equal(inputs.length, 4)
  for (const input of inputs) {
    const id = input.match(/id="([^"]+)"/)?.[1]
    assert.ok(page.includes(`<label for="${id}">`), `${id} has a label`)
  }
  const attributes = (id: string) => inputs.find((input) => input.includes(`id="${id}"`)) ?? ''
  assert.match(attributes('address'), /inputmode="url".*autocomplete="url".*autocapitalize="none"/)
  assert.match(attributes('username'), /autocomplete="username".*autocapitalize="none"/)
  assert.match(attributes('password'), /type="password".*autocomplete="current-password"/)
  assert.match(attributes('code'), /inputmode="numeric".*autocomplete="one-time-code"/)
})

test('the server step leads straight to the sign-in form, with the address example inside the field', () => {
  assert.deepEqual(page.match(/<section id="([a-z]+)"/g)?.map((tag) => tag.slice(13, -1)), ['loading', 'server', 'credentials', 'tv', 'done', 'lost'])
  assert.equal(/<a\b/.test(page), false, 'no step sends the phone on to another page')
  const address = page.match(/<input id="address"[^>]*>/)?.[0] ?? ''
  assert.match(address, /placeholder="https:\/\/matinee\.example\.com"/)
  assert.equal(page.includes('connect.serverUrlHint'), false)
})
