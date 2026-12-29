// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Draggable progress line of the now playing screen with the elapsed time and the length under it

import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { PanResponder, StyleSheet, View, type AccessibilityActionEvent } from 'react-native'
import { formatDuration } from '../../../format'
import { t } from '../../../i18n'
import { space, touchTarget } from '../../theme'
import { useColors } from '../../ThemeContext'
import Txt from '../Txt'
import { nudgeTarget, seekFraction } from './audioRules'

const THUMB = 14
const STEP_SECONDS = 15

export default function SeekBar({ position, duration, onSeek }: { position: number; duration: number; onSeek: (seconds: number) => void }) {
  const colors = useColors()
  const [drag, setDrag] = useState<number | null>(null)
  const [held, setHeld] = useState<number | null>(null)
  const trackRef = useRef<ComponentRef<typeof View>>(null)
  const origin = useRef({ x: 0, width: 0 })
  const latest = useRef({ duration, onSeek })
  latest.current = { duration, onSeek }

  const measure = () => trackRef.current?.measureInWindow((x, _y, width) => {
    origin.current = { x, width }
  })

  const responder = useMemo(() => {
    let fraction = 0
    const follow = (pageX: number) => {
      fraction = seekFraction(pageX - origin.current.x, origin.current.width)
      setDrag(fraction)
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.duration > 0,
      onMoveShouldSetPanResponder: () => latest.current.duration > 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        follow(event.nativeEvent.pageX)
        measure()
      },
      onPanResponderMove: (_event, gesture) => follow(gesture.moveX),
      onPanResponderRelease: () => {
        const target = fraction * latest.current.duration
        setDrag(null)
        setHeld(target)
        latest.current.onSeek(target)
      },
      onPanResponderTerminate: () => setDrag(null),
    })
  }, [])

  // The player reports the new second a tick later, and until then the thumb stays where the finger left it
  useEffect(() => {
    if (held != null && Math.abs(position - held) < 1.5) setHeld(null)
  }, [held, position])

  useEffect(() => {
    if (held == null) return
    const timer = setTimeout(() => setHeld(null), 2000)
    return () => clearTimeout(timer)
  }, [held])

  const shown = drag != null ? drag * duration : held ?? position
  const share = duration > 0 ? Math.min(1, Math.max(0, shown / duration)) : 0

  const onAction = (event: AccessibilityActionEvent) => {
    const delta = event.nativeEvent.actionName === 'increment' ? STEP_SECONDS : -STEP_SECONDS
    onSeek(nudgeTarget(position, delta, duration))
  }

  return (
    <View>
      <View
        ref={trackRef}
        onLayout={measure}
        style={styles.touch}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('player.seek')}
        accessibilityValue={{ text: formatDuration(position) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAction}
        {...responder.panHandlers}
      >
        <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.fill3 }]}>
          <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: colors.primaryText }]} />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            { left: `${share * 100}%`, backgroundColor: colors.text, transform: [{ scale: drag != null ? 1.3 : 1 }] },
          ]}
        />
      </View>
      <View style={styles.times} pointerEvents="none">
        <Txt variant="caption" tabular>{formatDuration(shown)}</Txt>
        <Txt variant="caption" tabular>{formatDuration(duration)}</Txt>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  touch: { height: touchTarget, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%' },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, marginLeft: -THUMB / 2, top: (touchTarget - THUMB) / 2 },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -space.md },
})
