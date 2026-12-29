// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Every account keeps the one brand colour and ink its id picks, on the TV as in the phone app

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'
import { all } from './host-tree.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
test.mock.module('react-native', { exports: {
  Platform: { OS: 'android' }, View: 'View', Text: 'Text', Image: 'Image',
  StyleSheet: { create: (styles) => styles },
} })
const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
mock('../src/connectivity.ts', { onServerRecovered: () => () => {} })
mock('../src/api.ts', { connectionScope: () => null })
mock('../src/durableStorage.ts', { default: { get: async () => null, set: async () => {} } })
test.mock.module('@expo/vector-icons/MaterialIcons', { exports: { default: 'Icon' } })

const { default: ProfileAvatar } = await import('../src/components/ProfileAvatar.tsx')
const { profileColor, PROFILE_COLORS } = await import('../src/profiles.ts')

test('the circle and its initials take the fill and ink of the account id, and two accounts can differ', async (t) => {
  const ids = ['8a1f0c2e-admin', 'b50c3597-1b8b-4656-9895-b784b7441871', 'kid-0001', 'someone-else']
  const fills = new Set()
  for (const id of ids) {
    const root = createRoot()
    await act(async () => root.render(React.createElement(ProfileAvatar, { userId: id, name: 'Vera Viewer', size: 112 })))
    t.after(async () => { await act(async () => root.unmount()) })
    const circle = all(root.container, 'View')[0]
    const initials = all(root.container, 'Text').find((node) => [].concat(node.props.children).join('') === 'VV')
    const fill = [].concat(circle.props.style).find((style) => style?.backgroundColor)?.backgroundColor
    const ink = [].concat(...[].concat(initials.props.style)).filter((style) => style?.color).at(-1)?.color
    assert.deepEqual({ fill, ink }, profileColor(id), id)
    assert.ok(PROFILE_COLORS.some((color) => color.fill === fill))
    fills.add(fill)
  }
  assert.ok(fills.size > 1)
})

test('an account with a picture shows it with its badge, and its initials once the picture does not load', async (t) => {
  const root = createRoot()
  await act(async () => root.render(React.createElement(ProfileAvatar, { userId: 'kid-0001', name: 'Vera Viewer', size: 112, picture: 'https://media.test/api/avatars/a.jpg', kids: true })))
  t.after(async () => { await act(async () => root.unmount()) })
  const initials = () => all(root.container, 'Text').filter((node) => [].concat(node.props.children).join('') === 'VV')
  const [picture] = all(root.container, 'Image')
  assert.equal(picture.props.source.uri, 'https://media.test/api/avatars/a.jpg')
  assert.deepEqual(picture.props.style, { width: 112, height: 112, borderRadius: 56 })
  assert.equal(initials().length, 0)
  const badges = () => all(root.container, 'View').length
  const withPicture = badges()
  await act(async () => picture.props.onError())
  assert.equal(all(root.container, 'Image').length, 0)
  assert.equal(initials().length, 1)
  assert.equal(badges(), withPicture, 'the Kids mode badge stays over the picture and over the initials')
})

