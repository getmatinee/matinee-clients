// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Stall and error recovery shared by the video and music players

import { useEffect, useRef, useState } from 'react'
import { startStream, stopStream } from './api'
import { formatDuration } from './format'
import { t } from './i18n'
import { createPlaybackRecovery } from './playbackRecovery'

type StartedStream = Awaited<ReturnType<typeof startStream>>

export function usePlaybackRecovery({
  currentIdRef,
  positionRef,
  pausedRef,
  bufferingRef,
  streamAttachedRef,
  resumeRef,
  setBuffering,
  onGiveUp,
  start,
  attach,
}: {
  currentIdRef: React.RefObject<string>
  positionRef: React.RefObject<number>
  pausedRef: React.RefObject<boolean>
  bufferingRef: React.RefObject<boolean>
  streamAttachedRef: React.RefObject<boolean>
  resumeRef: React.RefObject<number>
  setBuffering: (buffering: boolean) => void
  onGiveUp: (error?: unknown) => void
  start: (fileId: string, forceHls: boolean) => Promise<StartedStream>
  attach: (started: StartedStream, fileId: string) => void
}) {
  const [retryNonce, setRetryNonce] = useState(0)
  const [slow, setSlow] = useState(false)
  const callbacksRef = useRef({ setBuffering, onGiveUp, start, attach })
  callbacksRef.current = { setBuffering, onGiveUp, start, attach }
  const recoveryRef = useRef<ReturnType<typeof createPlaybackRecovery<StartedStream>> | null>(null)
  if (!recoveryRef.current) {
    recoveryRef.current = createPlaybackRecovery<StartedStream>({
      state: () => ({
        fileId: currentIdRef.current, position: positionRef.current, paused: pausedRef.current,
        buffering: bufferingRef.current, attached: streamAttachedRef.current,
      }),
      start: (fileId, forceHls) => callbacksRef.current.start(fileId, forceHls),
      attach: (started, fileId) => callbacksRef.current.attach(started, fileId),
      release: (started) => stopStream(started.sessionId),
      damagedAt: (started) => started.damagedAtSeconds,
      damagedError: (seconds) => Object.assign(new Error(t('player.fileDamaged', { time: formatDuration(seconds) })), { code: 'player.fileDamaged' }),
      resumeAt: (position) => { resumeRef.current = position },
      setBuffering: (value) => callbacksRef.current.setBuffering(value),
      onGiveUp: (error) => callbacksRef.current.onGiveUp(error),
      reload: () => setRetryNonce((value) => value + 1),
    })
  }
  const recovery = recoveryRef.current
  useEffect(() => {
    const id = setInterval(() => {
      recovery.checkStall()
      setSlow(recovery.isSlow())
    }, 2000)
    return () => {
      clearInterval(id)
      recovery.stopRecovery()
    }
  }, [recovery])
  return { retryNonce, slow, ...recovery }
}
