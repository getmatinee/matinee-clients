// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks the reports the players send when a file is left, which is what the server computes watched from

import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const sent = []
let verdict = null
let appStateListener
test.mock.module('react-native', { exports: { AppState: { addEventListener: (_event, listener) => {
  appStateListener = listener
  return { remove() { if (appStateListener === listener) appStateListener = undefined } }
} } } })
test.mock.module(new URL('../src/progressReport.ts', import.meta.url).href, { exports: {
  reportProgress: async (fileId, seconds, watched, opts) => {
    sent.push({ fileId, seconds, watched, stopped: opts.stopped, ...(opts.attemptId ? { attemptId: opts.attemptId } : {}) })
    return verdict
  },
} })

const { usePlaybackReporting } = await import('../src/usePlaybackReporting.ts')

function Probe({ fileId, positionRef, positionFileIdRef, handle, paused = false, keepInBackgroundRef }) {
  const attemptRef = handle.attemptRef ??= { current: undefined }
  const { report } = usePlaybackReporting({
    fileId, paused, positionRef, positionFileIdRef, attemptRef, minIntervalMs: 8000, keepInBackgroundRef,
    pause() { handle.paused = true }, releaseStream() {},
    restoreStream() { handle.restored = true; handle.restoredAttempt = attemptRef.current }, onStopped() {},
  })
  handle.report = report
  return null
}

test('a file skipped past its outro stays watched when the player moves on', async () => {
  const positionRef = { current: 1100 }
  const positionFileIdRef = { current: 'first' }
  const handle = {}
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, { fileId: 'first', positionRef, positionFileIdRef, handle })))
  sent.length = 0
  await act(async () => handle.report(1200, { force: true, ended: true }))
  await act(async () => tree.render(React.createElement(Probe, { fileId: 'second', positionRef, positionFileIdRef, handle })))
  const stopped = sent.filter((report) => report.fileId === 'first' && report.stopped)
  assert.deepEqual(stopped, [{ fileId: 'first', seconds: 1200, watched: true, stopped: true }])
  await act(async () => tree.unmount())
})

test('a file left midway reports where it stopped and stays unwatched', async () => {
  const positionRef = { current: 300 }
  const positionFileIdRef = { current: 'first' }
  const handle = {}
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, { fileId: 'first', positionRef, positionFileIdRef, handle })))
  sent.length = 0
  await act(async () => tree.render(React.createElement(Probe, { fileId: 'second', positionRef, positionFileIdRef, handle })))
  assert.deepEqual(sent.filter((report) => report.stopped), [{ fileId: 'first', seconds: 300, watched: false, stopped: true }])
  await act(async () => tree.unmount())
})

test('playing after an expired pause starts with no retired attempt', async () => {
  const handle = { attemptRef: { current: 'expired-attempt' } }
  const props = { fileId: 'file', positionRef: { current: 300 }, positionFileIdRef: { current: 'file' }, handle }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, { ...props, paused: true })))
  verdict = { status: 'expired', reason: 'paused' }
  await act(async () => handle.report(300, { force: true, paused: true }))
  verdict = null
  assert.equal(handle.paused, true)
  assert.equal(handle.attemptRef.current, undefined)
  await act(async () => tree.render(React.createElement(Probe, props)))
  assert.equal(handle.restored, true)
  assert.equal(handle.restoredAttempt, undefined)
  await act(async () => tree.unmount())
})

test('background stop reports its attempt before foreground playback starts fresh', async () => {
  const handle = { attemptRef: { current: 'background-attempt' } }
  const props = { fileId: 'file', positionRef: { current: 300 }, positionFileIdRef: { current: 'file' }, handle }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, props)))
  sent.length = 0
  await act(async () => appStateListener('background'))
  assert.equal(sent.find((report) => report.stopped)?.attemptId, 'background-attempt')
  assert.equal(handle.attemptRef.current, undefined)
  await act(async () => appStateListener('active'))
  assert.equal(handle.restored, true)
  assert.equal(handle.restoredAttempt, undefined)
  await act(async () => tree.unmount())
})

test('a TV ends the session on any state but active', async () => {
  const handle = { attemptRef: { current: 'tv-attempt' } }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, { fileId: 'file', positionRef: { current: 300 }, positionFileIdRef: { current: 'file' }, handle })))
  sent.length = 0
  await act(async () => appStateListener('inactive'))
  assert.equal(sent.filter((report) => report.stopped).length, 1)
  await act(async () => tree.unmount())
})

// The phone player keeps a film through the control centre and while picture in picture carries it
test('a phone keeps the session through inactive and a background it was told to keep', async () => {
  const handle = { attemptRef: { current: 'phone-attempt' } }
  const keepInBackgroundRef = { current: false }
  const props = { fileId: 'file', positionRef: { current: 300 }, positionFileIdRef: { current: 'file' }, handle, keepInBackgroundRef }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, props)))
  sent.length = 0
  await act(async () => appStateListener('inactive'))
  await act(async () => appStateListener('active'))
  keepInBackgroundRef.current = true
  await act(async () => appStateListener('background'))
  assert.deepEqual(sent.filter((report) => report.stopped), [])
  assert.equal(handle.attemptRef.current, 'phone-attempt')
  await act(async () => appStateListener('active'))
  keepInBackgroundRef.current = false
  await act(async () => appStateListener('background'))
  assert.equal(sent.find((report) => report.stopped)?.attemptId, 'phone-attempt')
  await act(async () => tree.unmount())
})

// Screensavers over a paused player end its session, and a keep-alive for that session would come back expired and pause the restart
test('a paused player woken from the background resumes with one press', async () => {
  const handle = { attemptRef: { current: 'paused-attempt' } }
  const props = { fileId: 'file', positionRef: { current: 300 }, positionFileIdRef: { current: 'file' }, handle, paused: true }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, props)))
  await act(async () => appStateListener('background'))
  sent.length = 0
  verdict = { status: 'expired', reason: 'ended' }
  await act(async () => appStateListener('active'))
  assert.equal(handle.restored, undefined)
  assert.deepEqual(sent, [])
  verdict = null
  await act(async () => tree.render(React.createElement(Probe, { ...props, paused: false })))
  assert.equal(handle.restored, true)
  assert.equal(handle.restoredAttempt, undefined)
  assert.equal(handle.paused, undefined)
  await act(async () => tree.unmount())
})

test('an expired verdict that lands after Play starts a fresh session instead of pausing', async () => {
  const handle = { attemptRef: { current: 'ended-attempt' } }
  const props = { fileId: 'file', positionRef: { current: 300 }, positionFileIdRef: { current: 'file' }, handle }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, props)))
  verdict = { status: 'expired', reason: 'ended' }
  await act(async () => handle.report(310, { force: true }))
  verdict = null
  assert.notEqual(handle.paused, true)
  assert.equal(handle.restored, true)
  assert.equal(handle.restoredAttempt, undefined)
  await act(async () => tree.unmount())
})

test('a player that lost its file to another player of the account pauses instead of taking it back', async () => {
  const handle = { attemptRef: { current: 'phone-attempt' } }
  const props = { fileId: 'file', positionRef: { current: 300 }, positionFileIdRef: { current: 'file' }, handle }
  const tree = createRoot()
  await act(async () => tree.render(React.createElement(Probe, props)))
  verdict = { status: 'expired', reason: 'superseded' }
  await act(async () => handle.report(310, { force: true }))
  verdict = null
  assert.equal(handle.restored, undefined, 'a fresh session would supersede the other player, which would answer the same way')
  assert.equal(handle.paused, true)
  await act(async () => tree.render(React.createElement(Probe, { ...props, paused: true })))
  await act(async () => tree.render(React.createElement(Probe, { ...props, paused: false })))
  assert.equal(handle.restored, true, 'Play takes the file over on purpose')
  assert.equal(handle.restoredAttempt, undefined)
  await act(async () => tree.unmount())
})
