// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Retry scheduling and ownership of asynchronous playback recovery attempts

// Refused again on every retry, so a replacement attempt that fails with one of these ends recovery
const TERMINAL_CODES = new Set([
  'player.stoppedByAdmin',
  'player.streamLimitReached',
  'player.fileUnreadable',
  'player.transcodeFailed',
  'player.fileDamaged',
  'player.storageFull',
  'detailCommon.fileMissing',
])

// Refusals of a first start that pass by themselves, so the retries begin instead of the error page
const PASSING_CODES = new Set(['player.serverBusy', 'player.storageOffline'])

// The server answers a waiting segment within 40 s, so a first picture gets longer than that before the stream counts as stuck
const FIRST_PICTURE_MS = 45_000
const STALL_MS = 20_000
const GIVE_UP_MS = 90_000
const SLOW_MS = 10_000
const MAX_RETRIES = 12
// Titles that never showed a picture rarely start on a later attempt
const MAX_START_RETRIES = 5
// Conversions stop a few seconds before the spot where the file breaks off
const DAMAGE_MARGIN_S = 10

export function retriedRefusal(error: unknown): boolean {
  return PASSING_CODES.has((error as { code?: string })?.code ?? '')
}

export function createPlaybackRecovery<Stream>(options: {
  state: () => { fileId: string; position: number; paused: boolean; buffering: boolean; attached: boolean }
  start: (fileId: string, forceHls: boolean) => Promise<Stream>
  attach: (stream: Stream, fileId: string) => void
  release: (stream: Stream) => void
  damagedAt: (stream: Stream) => number | null
  damagedError: (seconds: number) => unknown
  resumeAt: (position: number) => void
  setBuffering: (buffering: boolean) => void
  onGiveUp: (error?: unknown) => void
  reload: () => void
}) {
  let generation = 0
  let stopped = false
  let retries = 0
  let recoveryPosition = 0
  // The first position a stream reports is where it was told to start, not progress
  let lastPosition: number | null = null
  let played = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let restarting = false
  // The reason the server gave for the last refused start, which says more than a wait that ran out
  let refusal: unknown
  let attemptAt = Date.now()
  let waitingSince = attemptAt

  const cancelTimer = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const stop = () => {
    stopped = true
    generation++
    restarting = false
    cancelTimer()
  }
  const reset = () => {
    stop()
    stopped = false
    retries = 0
    recoveryPosition = 0
    lastPosition = null
    played = false
    refusal = undefined
    attemptAt = waitingSince = Date.now()
  }
  const giveUp = (error = refusal) => {
    stop()
    options.setBuffering(false)
    options.onGiveUp(error)
  }
  const restart = (fileId: string) => {
    const attempt = generation
    restarting = true
    options.start(fileId, retries > 1).then((stream) => {
      if (attempt !== generation || stopped || options.state().fileId !== fileId) {
        options.release(stream)
        return
      }
      const damagedAt = options.damagedAt(stream)
      if (damagedAt != null && options.state().position >= damagedAt - DAMAGE_MARGIN_S) {
        options.release(stream)
        giveUp(options.damagedError(damagedAt))
        return
      }
      restarting = false
      refusal = undefined
      attemptAt = Date.now()
      options.attach(stream, fileId)
    }).catch((error: unknown) => {
      if (attempt !== generation || stopped || options.state().fileId !== fileId) return
      restarting = false
      if ((error as { expired?: boolean })?.expired || TERMINAL_CODES.has((error as { code?: string })?.code ?? '')) {
        giveUp(error)
        return
      }
      if ((error as { code?: string })?.code) refusal = error
      schedule()
    })
  }
  const schedule = () => {
    if (stopped || timer || restarting) return
    const state = options.state()
    if (state.position > 0) options.resumeAt(state.position)
    recoveryPosition = state.position
    lastPosition = state.position
    const n = ++retries
    if (n > (played ? MAX_RETRIES : MAX_START_RETRIES) || Date.now() - waitingSince >= GIVE_UP_MS) {
      giveUp()
      return
    }
    options.setBuffering(true)
    const attempt = generation
    timer = setTimeout(() => {
      timer = null
      if (stopped || attempt !== generation || state.fileId !== options.state().fileId) return
      attemptAt = Date.now()
      // Reloading needs a stream, and the very first start may have been refused before there was one
      if (n === 1 && options.state().attached) options.reload()
      else restart(state.fileId)
    }, Math.min(8000, 500 * 2 ** Math.min(n - 1, 4)))
  }
  // The Retry action and a restored session both continue where the viewer was, since a player that never loaded again kept that position
  const restartFromError = () => {
    reset()
    const { fileId, position } = options.state()
    if (position > 0) options.resumeAt(position)
    options.setBuffering(true)
    restart(fileId)
  }
  return {
    isStopped: () => stopped,
    scheduleRecovery: schedule,
    stopRecovery: stop,
    resetForNewFile: reset,
    restartFromError,
    restoreStream() {
      if (stopped || restarting) return
      restartFromError()
    },
    noteProgress(position: number) {
      // Reloading reports the initial position even when the decoder immediately fails again
      if (stopped || position === lastPosition) return
      const first = lastPosition == null
      lastPosition = position
      if (first || (retries > 0 && position <= recoveryPosition)) return
      if (position >= recoveryPosition + 5) retries = 0
      played = true
      attemptAt = waitingSince = Date.now()
      cancelTimer()
    },
    checkStall() {
      const state = options.state()
      const now = Date.now()
      if (stopped) return
      if (state.paused || !state.buffering) {
        attemptAt = waitingSince = now
        return
      }
      // The time a session takes to open is not a stall of its stream
      if (!state.attached) attemptAt = now
      if (now - waitingSince >= GIVE_UP_MS) giveUp()
      else if (now - attemptAt >= (played ? STALL_MS : FIRST_PICTURE_MS)) schedule()
    },
    isSlow: () => !stopped && Date.now() - waitingSince >= SLOW_MS,
  }
}
