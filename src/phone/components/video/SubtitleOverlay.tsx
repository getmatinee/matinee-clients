// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The player's own subtitle layer, which draws the due cues in the account's size, colour and background and moves them by the subtitle offset

import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { cuesActiveAt } from '../../../subtitleCues'
import type { CueLook } from '../../../subtitleAppearance'
import type { CueSpan, SubtitleCue } from '../../../webvtt'
import { cueTextStyle } from '../../theme'
import Txt from '../Txt'

// The video reports its time twice a second, so the layer counts on from the last report for a cue that starts in between
const TICK_MS = 100
const MAX_EXTRAPOLATION_S = 1

// Seconds of the file to look cues up at, from the last reported position and how long ago it came
function clockTime(reported: number, reportedAt: number, now: number, running: boolean): number {
  if (!running) return reported
  return reported + Math.min(MAX_EXTRAPOLATION_S, Math.max(0, (now - reportedAt) / 1000))
}

const OUTLINE_GLOW = { textShadowColor: '#000000', textShadowRadius: 4, textShadowOffset: { width: 0, height: 0 } }
const OUTLINE_EDGE = { textShadowColor: '#000000', textShadowRadius: 2, textShadowOffset: { width: 1, height: 1 } }

// Every nested span carries the whole style, since a nested Txt starts again from its own role
function Lines({ lines, look, edge }: { lines: CueSpan[][]; look: CueLook; edge: boolean }) {
  const shadow = look.outline ? (edge ? OUTLINE_EDGE : OUTLINE_GLOW) : null
  const spanStyle = (span: CueSpan) => [cueTextStyle(look.size, look.lineHeight, span.bold), { color: look.color }, shadow, span.italic ? styles.italic : null]
  return (
    <Txt style={[cueTextStyle(look.size, look.lineHeight, false), styles.text, { color: look.color }, shadow]} maxFontSizeMultiplier={1}>
      {lines.flatMap((spans, row) => [
        row > 0 ? <Txt key={`break-${row}`} style={spanStyle(spans[0])}>{'\n'}</Txt> : null,
        ...spans.map((span, index) => <Txt key={`${row}-${index}`} style={spanStyle(span)}>{span.text}</Txt>),
      ])}
    </Txt>
  )
}

// One cue on its box or with its outline, also used by the settings preview so both look the same
export function CueView({ lines, look }: { lines: CueSpan[][]; look: CueLook }) {
  return (
    <View
      style={[
        styles.cue,
        { paddingHorizontal: look.paddingHorizontal },
        look.box ? { backgroundColor: look.box.color, paddingHorizontal: look.box.paddingHorizontal, paddingVertical: look.box.paddingVertical, borderRadius: look.box.radius } : null,
      ]}
    >
      {look.outline ? (
        <View style={[StyleSheet.absoluteFill, { paddingHorizontal: look.paddingHorizontal }]} pointerEvents="none">
          <Lines lines={lines} look={look} edge />
        </View>
      ) : null}
      <Lines lines={lines} look={look} edge={false} />
    </View>
  )
}

export default function SubtitleOverlay({
  cues,
  position,
  running,
  offsetMs,
  look,
  bottomInset,
  topInset,
  style,
}: {
  cues: SubtitleCue[]
  position: number
  running: boolean
  offsetMs: number
  look: CueLook
  bottomInset: number
  topInset: number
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
        <View style={[styles.stack, { top: topInset }]}>
          {top.map((cue, index) => <CueView key={`${cue.startTime}-${index}`} lines={cue.lines} look={look} />)}
        </View>
      ) : null}
      {bottom.length > 0 ? (
        <View style={[styles.stack, { bottom: bottomInset }]}>
          {bottom.map((cue, index) => <CueView key={`${cue.startTime}-${index}`} lines={cue.lines} look={look} />)}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { position: 'absolute', left: '6%', right: '6%', alignItems: 'center', gap: 4 },
  cue: { maxWidth: '100%' },
  text: { textAlign: 'center' },
  italic: { fontStyle: 'italic' },
})
