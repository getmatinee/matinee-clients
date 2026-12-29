// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the native music player and queues started in the car

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import type { EngineState, MusicTrack } from './types.ts'

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../../modules/media-player' && context.parentURL?.includes('/src/audio/')) {
      return { url: 'data:text/javascript,export default null', shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { NativeAudioEngine, mergeEngineState, nativeErrorFrom, sleepTimerPayload } = await import('./nativeEngine.ts')
hooks.deregister()

const idle: EngineState = {
  isPlaying: false,
  index: 0,
  positionSeconds: 0,
  durationSeconds: 0,
  loading: false,
  repeatMode: 'off',
  shuffleMode: 'off',
  error: null,
}

const track = (id: string, durationSeconds?: number): MusicTrack => ({ mediaFileId: id, trackTitle: id, albumId: 'album', albumTitle: 'Album', durationSeconds })

test('a report while the player is not rolling carries the previous failure, not a new one', () => {
  const failed = mergeEngineState(idle, { isPlaying: false, error: { kind: 'stream' } }, 1)
  assert.deepEqual(failed.error, { kind: 'stream' })
  const seeked = mergeEngineState(failed, { isPlaying: false, positionSeconds: 12 }, 1)
  assert.equal(seeked.error, failed.error)
  assert.equal(seeked.positionSeconds, 12)
  const loading = mergeEngineState(seeked, { isPlaying: true, loading: true, positionSeconds: 12 }, 1)
  assert.equal(loading.error, failed.error)
  const stuck = mergeEngineState(loading, { isPlaying: true, positionSeconds: 12 }, 1)
  assert.equal(stuck.error, failed.error, 'a play intent that does not move is no recovery')
})

// Native sends a failure but never its end, so without this the error line stays under every later track
test('the failure ends once playback rolls on again', () => {
  const failed = mergeEngineState(idle, { isPlaying: true, positionSeconds: 30, error: { kind: 'stream' } }, 3)
  assert.equal(mergeEngineState(failed, { isPlaying: true, positionSeconds: 31 }, 3).error, null)
  assert.equal(mergeEngineState(failed, { isPlaying: true, index: 1, positionSeconds: 30 }, 3).error, null)
})

test('every reported failure is a fresh object', () => {
  const first = mergeEngineState(idle, { error: { kind: 'expired' } }, 1)
  const second = mergeEngineState(first, { error: { kind: 'expired' } }, 1)
  assert.notEqual(first.error, second.error)
})

test('the stream limit keeps the number the toast interpolates', () => {
  assert.deepEqual(nativeErrorFrom({ kind: 'limit', limit: '2' }), { kind: 'limit', limit: '2' })
  assert.deepEqual(nativeErrorFrom({ kind: 'missing' }), { kind: 'missing' })
  assert.deepEqual(nativeErrorFrom({ kind: 'nonsense' }), { kind: 'stream' })
})

// Without the reason an administrative stop reads like a timed-out pause, and a handover would show a failure that never happened
test('the expiry reason survives the native bridge', () => {
  assert.deepEqual(nativeErrorFrom({ kind: 'expired', reason: 'stopped' }), { kind: 'expired', reason: 'stopped' })
  assert.deepEqual(nativeErrorFrom({ kind: 'expired', reason: 'paused' }), { kind: 'expired', reason: 'paused' })
  assert.deepEqual(nativeErrorFrom({ kind: 'expired', reason: 'superseded' }), { kind: 'expired', reason: 'superseded' })
  assert.deepEqual(nativeErrorFrom({ kind: 'expired', reason: 'ended' }), { kind: 'expired', reason: 'ended' })
  assert.deepEqual(nativeErrorFrom({ kind: 'expired', reason: 'future-reason' }), { kind: 'expired', reason: 'ended' })
  assert.deepEqual(nativeErrorFrom({ kind: 'expired' }), { kind: 'expired', reason: 'ended' }, 'the servers the app accepts always name the reason')
})

test('a negative or fractional index never reaches the queue', () => {
  const state = mergeEngineState(idle, { index: -1, positionSeconds: -5 }, 3)
  assert.equal(state.index, 0)
  assert.equal(state.positionSeconds, 0)
})

test('an index past the queue is clamped instead of unmounting the bar', () => {
  assert.equal(mergeEngineState(idle, { index: 5, positionSeconds: 1 }, 3).index, 2)
  assert.equal(mergeEngineState(idle, { index: 5, positionSeconds: 1 }, 0).index, 0)
})

test('a payload that changes nothing returns the previous state object', () => {
  const playing = mergeEngineState(idle, { isPlaying: true, positionSeconds: 12 }, 1)
  assert.equal(mergeEngineState(playing, { isPlaying: true, positionSeconds: 12 }, 1), playing)
  assert.notEqual(mergeEngineState(playing, { isPlaying: true, positionSeconds: 13 }, 1), playing)
})

test('the modes ride the report and survive a payload without them', () => {
  const modes = mergeEngineState(idle, { repeatMode: 'one', shuffleMode: 'all' }, 1)
  assert.equal(modes.repeatMode, 'one')
  assert.equal(modes.shuffleMode, 'all')
  const bare = mergeEngineState(modes, { positionSeconds: 3 }, 1)
  assert.equal(bare.repeatMode, 'one')
  assert.equal(bare.shuffleMode, 'all')
})

test('the sleep timer travels as its kind and its deadline', () => {
  assert.deepEqual(sleepTimerPayload(null), { kind: '', endsAt: 0 })
  assert.deepEqual(sleepTimerPayload({ kind: 'track' }), { kind: 'track', endsAt: 0 })
  assert.deepEqual(sleepTimerPayload({ kind: 'minutes', endsAt: 1234 }), { kind: 'minutes', endsAt: 1234 })
})

test('a duration the player has not learned yet falls back to the catalog', () => {
  assert.equal(mergeEngineState(idle, { positionSeconds: 42, durationSeconds: 0 }, 1, 180).durationSeconds, 180)
  assert.equal(mergeEngineState(idle, { positionSeconds: 42, durationSeconds: 181.5 }, 1, 180).durationSeconds, 181.5)
  assert.equal(mergeEngineState(idle, { positionSeconds: 42 }, 1).durationSeconds, 0)
})

function fakeModule(held: { tracks: MusicTrack[]; index: number }) {
  const listeners = new Map<string, (payload: any) => void>()
  const calls: [string, ...unknown[]][] = []
  const record = (name: string) => async (...args: unknown[]) => { calls.push([name, ...args]) }
  return {
    listeners,
    calls,
    module: {
      addListener: (name: string, listener: (payload: any) => void) => {
        listeners.set(name, listener)
        return { remove: () => listeners.delete(name) }
      },
      getState: async () => ({ state: { isPlaying: true, index: held.index, positionSeconds: 30 }, queue: held }),
      setQueue: record('setQueue'),
      play: record('play'),
      pause: record('pause'),
      stop: record('stop'),
      seek: record('seek'),
      setSleepTimer: record('setSleepTimer'),
    },
  }
}

test('a queue the car started before the app opened is taken over as it plays', async () => {
  const fake = fakeModule({ tracks: [track('a', 200), track('b', 300)], index: 1 })
  const engine = new NativeAudioEngine(fake.module as never)
  const queues: [string[], number][] = []
  const states: EngineState[] = []
  engine.onQueue((tracks, index) => queues.push([tracks.map((t) => t.mediaFileId), index]))
  engine.onState((state) => states.push(state))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(queues.at(-1), [['a', 'b'], 1])
  assert.equal(states.at(-1)?.isPlaying, true)
  assert.equal(states.at(-1)?.durationSeconds, 300, 'the adopted track brings its length along')
  assert.deepEqual(fake.calls, [], 'adopting sends nothing back that would restart the playback')
})

test('a queue and a mode the car changes reach the app through the events', async () => {
  const fake = fakeModule({ tracks: [], index: 0 })
  const engine = new NativeAudioEngine(fake.module as never)
  await new Promise((resolve) => setImmediate(resolve))
  let queue: string[] = []
  let state: EngineState = idle
  const favorites: [string, boolean][] = []
  engine.onQueue((tracks) => { queue = tracks.map((t) => t.mediaFileId) })
  engine.onState((next) => { state = next })
  engine.onFavorite((id, favorite) => favorites.push([id, favorite]))
  fake.listeners.get('queue')!({ tracks: [track('x'), track('y')], index: 1 })
  fake.listeners.get('state')!({ isPlaying: true, index: 1, positionSeconds: 4, shuffleMode: 'all', repeatMode: 'one' })
  fake.listeners.get('favorite')!({ mediaFileId: 'y', favorite: true })
  assert.deepEqual(queue, ['x', 'y'])
  assert.equal(state.index, 1)
  assert.equal(state.shuffleMode, 'all')
  assert.equal(state.repeatMode, 'one')
  assert.deepEqual(favorites, [['y', true]])
})

test('the sleep timer calls back once the native side reports it elapsed', async () => {
  const fake = fakeModule({ tracks: [], index: 0 })
  const engine = new NativeAudioEngine(fake.module as never)
  let elapsed = 0
  engine.setSleepTimer({ kind: 'minutes', endsAt: 5000 }, () => { elapsed++ })
  fake.listeners.get('sleepElapsed')!(undefined)
  assert.equal(elapsed, 1)
  assert.deepEqual(fake.calls.at(-1), ['setSleepTimer', 'minutes', 5000])
})

test('stop empties the queue at once, so the bar leaves before the native answer', async () => {
  const fake = fakeModule({ tracks: [], index: 0 })
  const engine = new NativeAudioEngine(fake.module as never)
  await new Promise((resolve) => setImmediate(resolve))
  engine.setQueue([track('a')], 0, 12)
  assert.deepEqual(fake.calls.at(-1), ['setQueue', [track('a')], 0, 12, false])
  let queue: MusicTrack[] = [track('placeholder')]
  engine.onQueue((tracks) => { queue = tracks })
  await engine.stop()
  assert.deepEqual(queue, [])
  assert.equal(engine.currentState().isPlaying, false)
})
