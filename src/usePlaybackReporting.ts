// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Playback reporting shared by the players. Leaving the foreground ends the session, so a sleeping TV never reports a frozen position

import { useCallback, useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { reportProgress } from './progressReport'
import { createProgressReporter, type ProgressReporter, type ProgressSnapshot, watchedFlag } from './playbackProgress'

interface ReportOptions {
  paused?: boolean
  stopped?: boolean
  force?: boolean
  ended?: boolean
}

export function usePlaybackReporting({
  fileId,
  paused,
  positionRef,
  positionFileIdRef,
  attemptRef,
  minIntervalMs,
  keepInBackgroundRef,
  pause,
  releaseStream,
  restoreStream,
  onStopped,
  onReport,
}: {
  fileId: string
  paused: boolean
  positionRef: React.RefObject<number>
  positionFileIdRef: React.RefObject<string>
  attemptRef: React.RefObject<string | undefined>
  minIntervalMs: number
  keepInBackgroundRef?: React.RefObject<boolean>
  pause: () => void
  releaseStream: () => void
  restoreStream: () => void
  onStopped: () => void
  onReport?: (snapshot: ProgressSnapshot) => void
}): { report: (seconds: number, opts?: ReportOptions) => void; suspend: () => void } {
  const callbacksRef = useRef({ pause, releaseStream, restoreStream, onStopped, onReport })
  callbacksRef.current = { pause, releaseStream, restoreStream, onStopped, onReport }
  const fileIdRef = useRef(fileId)
  fileIdRef.current = fileId
  const minIntervalRef = useRef(minIntervalMs)
  minIntervalRef.current = minIntervalMs
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const expiredRef = useRef(false)
  const stoppedRef = useRef(false)
  const suspendedRef = useRef(false)
  // Files reported as ended stay ended, so the stopped report on leaving cannot undo the watched mark
  const endedRef = useRef<{ fileId: string; seconds: number } | null>(null)

  const reporterRef = useRef<ProgressReporter | null>(null)
  if (!reporterRef.current) {
    reporterRef.current = createProgressReporter(
      (snapshot) => {
        callbacksRef.current.onReport?.(snapshot)
        return reportProgress(snapshot.mediaFileId, snapshot.currentTime, snapshot.watched, {
          paused: snapshot.paused,
          stopped: snapshot.stopped,
          attemptId: snapshot.attemptId,
        })
      },
      (expiredFileId, reason) => {
        if (expiredFileId !== fileIdRef.current) return
        const reporter = reporterRef.current!
        reporter.stopPausedKeepAlive()
        reporter.retire(expiredFileId)
        attemptRef.current = undefined
        callbacksRef.current.releaseStream()
        // Superseded players never take the file back, or two players of one account would keep swapping it
        if (reason !== 'stopped' && reason !== 'superseded' && !pausedRef.current) {
          reporter.reset()
          callbacksRef.current.restoreStream()
          return
        }
        expiredRef.current = true
        callbacksRef.current.pause()
        if (reason === 'stopped') {
          stoppedRef.current = true
          callbacksRef.current.onStopped()
        }
      },
    )
  }
  const reporter = reporterRef.current

  const send = useCallback(
    (targetId: string, seconds: number, opts: ReportOptions = {}) => {
      if (opts.ended) endedRef.current = { fileId: targetId, seconds }
      void reporter.save(
        {
          mediaFileId: targetId,
          currentTime: seconds,
          watched: watchedFlag(opts.ended),
          paused: opts.paused ?? pausedRef.current,
          stopped: opts.stopped ?? false,
          attemptId: attemptRef.current,
        },
        {
          force: opts.force ?? opts.stopped ?? false,
          minIntervalMs: minIntervalRef.current,
          positionFileId: positionFileIdRef.current,
        },
      )
    },
    [reporter, attemptRef, positionFileIdRef],
  )

  const sendStopped = useCallback(
    (targetId: string) => {
      const ended = endedRef.current?.fileId === targetId ? endedRef.current : null
      if (ended) send(targetId, ended.seconds, { paused: true, stopped: true, ended: true })
      else if (positionRef.current > 0) send(targetId, positionRef.current, { paused: true, stopped: true })
    },
    [send, positionRef],
  )

  const armKeepAlive = useCallback(
    (targetId: string) => {
      reporter.startPausedKeepAlive(targetId, () =>
        send(targetId, positionRef.current, { paused: true, force: true }),
      )
    },
    [reporter, send, positionRef],
  )

  useEffect(() => {
    expiredRef.current = false
    stoppedRef.current = false
    endedRef.current = null
    reporter.reset()
    return () => sendStopped(fileId)
  }, [fileId, reporter, sendStopped])

  useEffect(() => {
    if (stoppedRef.current || positionRef.current <= 0) return
    if (!paused) {
      if (expiredRef.current) callbacksRef.current.restoreStream()
      expiredRef.current = false
      reporter.reset()
    }
    send(fileId, positionRef.current, { paused, force: true })
    if (!paused) return
    armKeepAlive(fileId)
    return () => reporter.stopPausedKeepAlive()
  }, [paused, fileId, reporter, positionRef, send, armKeepAlive])

  const suspend = useCallback(() => {
    if (suspendedRef.current) return
    suspendedRef.current = true
    reporter.stopPausedKeepAlive()
    sendStopped(fileIdRef.current)
    attemptRef.current = undefined
    callbacksRef.current.releaseStream()
  }, [reporter, sendStopped, attemptRef])

  // With keepInBackgroundRef only a real background ends the session, since iOS reports inactive for the control centre and picture in picture keeps playing
  const keepRef = useRef(keepInBackgroundRef)
  keepRef.current = keepInBackgroundRef
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const keep = keepRef.current
      if (keep ? state === 'background' : state !== 'active') {
        if (!keep?.current) suspend()
        return
      }
      if (state !== 'active' || !suspendedRef.current) return
      suspendedRef.current = false
      if (expiredRef.current) return
      reporter.reset()
      // The session was ended on leaving, and a paused keep-alive for it would come back expired, so a paused player waits for Play
      if (pausedRef.current) {
        expiredRef.current = true
        return
      }
      callbacksRef.current.restoreStream()
    })
    return () => subscription.remove()
  }, [reporter, suspend])

  const report = useCallback(
    (seconds: number, opts?: ReportOptions) => send(fileIdRef.current, seconds, opts),
    [send],
  )

  return { report, suspend }
}
