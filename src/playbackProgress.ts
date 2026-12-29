// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Playback progress rules shared by the video and music players

const PAUSED_KEEPALIVE_MS = 10000

export function saveIntervalFor(mediaType?: string): number {
  return mediaType === 'audiobook' ? 2000 : 8000
}

export interface PlaybackState {
  media_file_id: string
  current_time_seconds?: number
  duration_seconds?: number
  watched: boolean
}

export function resumePosition(state?: PlaybackState | null): number {
  if (!state || state.watched) return 0
  const seconds = state.current_time_seconds ?? 0
  return seconds > 0 ? seconds : 0
}

export function watchedFlag(verdict?: boolean): boolean {
  return verdict === true
}

export interface ProgressSnapshot {
  mediaFileId: string
  currentTime: number
  watched: boolean
  paused: boolean
  stopped: boolean
  attemptId?: string
}

// Distinguishes a timed-out pause and an admin stop from an ordinary playback ending
export type ExpiredReason = 'paused' | 'stopped' | 'superseded' | 'ended'

export function expiredReason(reason?: string): ExpiredReason {
  if (reason === 'stopped' || reason === 'paused' || reason === 'superseded') return reason
  return 'ended'
}

// Null stands for a report that went to the offline queue instead of the server, so it carries no verdict
export type SendProgress = (snapshot: ProgressSnapshot) => Promise<{ status?: string; reason?: string } | null>
export interface ProgressReporter {
  save: (
    snapshot: ProgressSnapshot,
    opts: { force?: boolean; minIntervalMs: number; positionFileId?: string },
  ) => Promise<void>
  retire: (fileId: string) => void
  reset: () => void
  startPausedKeepAlive: (fileId: string, tick: () => void) => void
  stopPausedKeepAlive: () => void
}

export function createProgressReporter(
  send: SendProgress,
  onExpired: (fileId: string, reason: ExpiredReason) => void,
): ProgressReporter {
  let generation = 0
  let lastSave = 0
  let retiredFileId: string | null = null
  let keepAlive: ReturnType<typeof setInterval> | null = null

  const stopPausedKeepAlive = () => {
    if (keepAlive) {
      clearInterval(keepAlive)
      keepAlive = null
    }
  }

  const retire = (fileId: string) => {
    retiredFileId = fileId
  }

  return {
    save(snapshot, { force = false, minIntervalMs, positionFileId }) {
      if (positionFileId !== undefined && snapshot.mediaFileId !== positionFileId) return Promise.resolve()
      if (!snapshot.stopped && snapshot.mediaFileId === retiredFileId) return Promise.resolve()
      const now = Date.now()
      if (!force && now - lastSave < minIntervalMs) return Promise.resolve()
      lastSave = now
      if (snapshot.stopped) retire(snapshot.mediaFileId)
      const attempt = generation
      return send(snapshot)
        .then((verdict) => {
          if (attempt !== generation || snapshot.stopped || snapshot.mediaFileId === retiredFileId) return
          if (verdict?.status === 'expired') onExpired(snapshot.mediaFileId, expiredReason(verdict.reason))
        })
        .catch(() => {})
    },
    retire,
    reset() {
      generation++
      lastSave = 0
      retiredFileId = null
    },
    startPausedKeepAlive(fileId, tick) {
      stopPausedKeepAlive()
      keepAlive = setInterval(() => {
        if (retiredFileId === fileId) {
          stopPausedKeepAlive()
          return
        }
        tick()
      }, PAUSED_KEEPALIVE_MS)
    },
    stopPausedKeepAlive,
  }
}
