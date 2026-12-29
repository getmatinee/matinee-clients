// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the first focus of a page

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { useFirstFocusClaim } = await import('../src/hooks/useFirstFocusClaim.ts')
const { FOCUS_REQUEST_HOLD_MS } = await import('../src/hooks/useFocusPulse.ts')

let claims
function Probe({ ready }) {
  claims = useFirstFocusClaim(ready)
  return null
}

test('the claim survives the render that follows at once, ends by itself and never comes back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = createRoot()
  t.after(async () => { await act(async () => root.unmount()) })
  const render = (ready) => act(async () => root.render(React.createElement(Probe, { ready })))
  await render(false)
  assert.equal(claims, false)
  await render(true)
  await render(true)
  assert.equal(claims, true)
  await act(async () => t.mock.timers.tick(FOCUS_REQUEST_HOLD_MS))
  assert.equal(claims, false)
  await render(false)
  await render(true)
  assert.equal(claims, false)
})
