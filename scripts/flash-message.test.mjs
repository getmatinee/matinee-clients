// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Each failure message stays its full four seconds, even when an earlier one is still counting down

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { useFlashMessage } = await import('../src/hooks/useFlashMessage.ts')

let latest
function Probe() {
  latest = useFlashMessage()
  return null
}

test('a second message is not cut short by the timer of the first', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = createRoot()
  await act(async () => root.render(React.createElement(Probe)))
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => latest[1]('first'))
  await act(async () => t.mock.timers.tick(3000))
  await act(async () => latest[1]('second'))
  await act(async () => t.mock.timers.tick(1500))
  assert.equal(latest[0], 'second')
  await act(async () => t.mock.timers.tick(2500))
  assert.equal(latest[0], '')
})
