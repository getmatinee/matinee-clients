// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The player's own subtitle layer, which draws the due cues in the account's size, colour and background and moves them by the subtitle offset

import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { cuesActiveAt } from '../../subtitleCues'
import type { CueLook } from '../../subtitleAppearance'
import type { SubtitleCue } from '../../webvtt'
import { dp } from '../../scale'
import CueView from '../CueView'

// The video reports its time every half second, so the layer counts on from the last report for a cue that starts in between
const TICK_MS = 100
const MAX_EXTRAPOLATION_S = 1

// Seconds of the file to look cues up at, from the last reported position and how long ago it came
export function clockTime(reported: number, reportedAt: number, now: number, running: boolean): number {
  if (!running) return reported
  return reported + Math.min(MAX_EXTRAPOLATION_S, Math.max(0, (now - reportedAt) / 1000))
}

// The insets keep the cues inside the safe area and above the controls while they show
export default function SubtitleOverlay({
  cues,
  position,
  running,
  offsetMs,
  look,
  topInset,
  bottomInset,
  sideInset,
  style,
}: {
  cues: SubtitleCue[]
  position: number
  running: boolean
  offsetMs: number
  look: CueLook
  topInset: number
  bottomInset: number
  sideInset: number
  style?: StyleProp<ViewStyle>
}) {
  const reported = useRef({ time: position, at: Date.now() })
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    reported.current = { time: position, at: Date.now() }
    setNow(Date.now())
  }, [position])

  useEffect(() => {
    if (!running || cues.length === 0) return
    const timer = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(timer)
  }, [running, cues.length])

  const time = clockTime(reported.current.time, reported.current.at, now, running)
  const active = cuesActiveAt(cues, time, offsetMs / 1000)
  if (active.length === 0) return null
  const top = active.filter((cue) => cue.placement === 'top')
  const bottom = active.filter((cue) => cue.placement === 'bottom')
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      {top.length > 0 ? (
        <View style={[styles.stack, { top: topInset, left: sideInset, right: sideInset }]}>
          {top.map((cue, index) => <CueView key={`${cue.startTime}-${index}`} lines={cue.lines} look={look} />)}
        </View>
      ) : null}
      {bottom.length > 0 ? (
        <View style={[styles.stack, { bottom: bottomInset, left: sideInset, right: sideInset }]}>
          {bottom.map((cue, index) => <CueView key={`${cue.startTime}-${index}`} lines={cue.lines} look={look} />)}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { position: 'absolute', alignItems: 'center', gap: dp(4) },
})
