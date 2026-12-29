// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One subtitle cue on its box or with its outline, the same in the player and in the settings preview

import { StyleSheet, View } from 'react-native'
import type { CueLook } from '../subtitleAppearance'
import type { CueSpan } from '../webvtt'
import { dp } from '../scale'
import { cueTextStyle, radius } from '../theme'
import Txt from './Txt'

const OUTLINE_GLOW = { textShadowColor: '#000000', textShadowRadius: dp(4), textShadowOffset: { width: 0, height: 0 } }
const OUTLINE_EDGE = { textShadowColor: '#000000', textShadowRadius: dp(2), textShadowOffset: { width: dp(1), height: dp(1) } }

// Every nested span carries the whole style, since a nested Txt starts again from its own role
function Lines({ lines, look, edge }: { lines: CueSpan[][]; look: CueLook; edge: boolean }) {
  const shadow = look.outline ? (edge ? OUTLINE_EDGE : OUTLINE_GLOW) : null
  const textStyle = (bold: boolean) => [cueTextStyle(look.size, look.lineHeight, bold), { color: look.color }]
  const spanStyle = (span: CueSpan) => [textStyle(span.bold), shadow, span.italic ? styles.italic : null]
  return (
    <Txt style={[textStyle(false), styles.text, shadow]}>
      {lines.flatMap((spans, row) => [
        row > 0 ? <Txt key={`break-${row}`} style={spanStyle(spans[0])}>{'\n'}</Txt> : null,
        ...spans.map((span, index) => <Txt key={`${row}-${index}`} style={spanStyle(span)}>{span.text}</Txt>),
      ])}
    </Txt>
  )
}

// The box keeps the control corner, which is the radius the web gives it
export default function CueView({ lines, look }: { lines: CueSpan[][]; look: CueLook }) {
  return (
    <View
      style={[
        styles.cue,
        { paddingHorizontal: look.paddingHorizontal },
        look.box ? { backgroundColor: look.box.color, paddingHorizontal: look.box.paddingHorizontal, paddingVertical: look.box.paddingVertical, borderRadius: radius.sm } : null,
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

const styles = StyleSheet.create({
  cue: { maxWidth: '100%' },
  text: { textAlign: 'center' },
  italic: { fontStyle: 'italic' },
})
