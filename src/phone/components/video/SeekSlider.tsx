// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Seek bar of the phone player with a preview while dragging. It seeks once, on release

import { useEffect, useMemo, useRef, useState } from 'react'
import { Image, PanResponder, StyleSheet, View, type AccessibilityActionEvent } from 'react-native'
import { formatDuration } from '../../../format'
import { t } from '../../../i18n'
import { clampToDuration, SEEK_STEP_SECONDS } from '../../../playerSeek'
import type { TrickplayPreview } from '../../../trickplay'
import { bubbleLeft, timeAt } from '../../player/touchSeek'
import { radius, space } from '../../theme'
import { ChromeText, useChrome } from './PlayerChrome'
import SpriteFrame from './SpriteFrame'

const THUMB_WIDTH = 168
const TIME_BUBBLE_WIDTH = 72
const TRACK_HEIGHT = 4
const KNOB = 14
const CHAPTER_GAP = 2

export default function SeekSlider({
  position,
  duration,
  onScrub,
  onCommit,
  thumbnailForTime,
  onPreviewBroken,
  chapterStarts = [],
  chapterAt,
}: {
  position: number
  duration: number
  onScrub: (seconds: number | null) => void
  onCommit: (seconds: number) => void
  thumbnailForTime?: (seconds: number) => TrickplayPreview | null
  onPreviewBroken?: (src: string) => void
  chapterStarts?: number[]
  chapterAt?: (seconds: number) => string | null
}) {
  const chrome = useChrome()
  const [width, setWidth] = useState(0)
  const [ghost, setGhost] = useState<number | null>(null)
  const live = useRef({ width, duration, onScrub, onCommit })
  live.current = { width, duration, onScrub, onCommit }
  const startX = useRef(0)
  const ghostRef = useRef<number | null>(null)

  const responder = useMemo(() => {
    const show = (x: number) => {
      const seconds = timeAt(x, live.current.width, live.current.duration)
      ghostRef.current = seconds
      setGhost(seconds)
      live.current.onScrub(seconds)
    }
    const clear = () => {
      ghostRef.current = null
      setGhost(null)
      live.current.onScrub(null)
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.duration > 0,
      onMoveShouldSetPanResponder: () => live.current.duration > 0,
      // Holding on to the touch keeps a vertical drift or the navigation edge swipe from stealing a scrub
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        startX.current = event.nativeEvent.locationX
        show(startX.current)
      },
      onPanResponderMove: (_event, gesture) => show(startX.current + gesture.dx),
      onPanResponderRelease: () => {
        const target = ghostRef.current
        clear()
        if (target != null) live.current.onCommit(target)
      },
      onPanResponderTerminate: clear,
    })
  }, [])

  const shown = ghost ?? position
  const fraction = duration > 0 ? Math.min(1, shown / duration) : 0
  const preview = ghost != null ? thumbnailForTime?.(ghost) ?? null : null
  const prefetchUri = preview?.prefetchSrc
  useEffect(() => {
    if (prefetchUri) Image.prefetch(prefetchUri).catch(() => {})
  }, [prefetchUri])
  const chapter = ghost != null ? chapterAt?.(ghost) ?? null : null
  const bubbleWidth = preview || chapter ? THUMB_WIDTH : TIME_BUBBLE_WIDTH

  const onAction = (event: AccessibilityActionEvent) => {
    if (duration <= 0) return
    onCommit(clampToDuration(position + (event.nativeEvent.actionName === 'increment' ? SEEK_STEP_SECONDS : -SEEK_STEP_SECONDS), duration))
  }

  return (
    <View style={styles.row}>
      <ChromeText variant="label" tabular style={styles.time}>{formatDuration(shown)}</ChromeText>
      <View
        style={styles.hit}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('player.seek')}
        accessibilityValue={{ text: `${formatDuration(shown)} / ${formatDuration(duration)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAction}
        {...responder.panHandlers}
      >
        <View pointerEvents="none" style={[styles.track, { backgroundColor: chrome.fill3 }]}>
          <View style={[styles.fill, { width: `${fraction * 100}%`, backgroundColor: chrome.primary }]} />
          {duration > 0 && width > 0 ? chapterStarts.filter((start) => start > 0 && start < duration).map((start) => (
            <View key={start} style={[styles.gap, { left: (start / duration) * width - CHAPTER_GAP / 2, backgroundColor: chrome.video }]} />
          )) : null}
        </View>
        {width > 0 ? (
          <View
            pointerEvents="none"
            style={[styles.knob, ghost != null && styles.knobActive, { left: fraction * width - (ghost != null ? KNOB : KNOB / 2), backgroundColor: chrome.primary }]}
          />
        ) : null}
        {ghost != null && width > 0 ? (
          <View
            pointerEvents="none"
            style={[styles.bubble, { left: bubbleLeft(fraction, width, bubbleWidth), width: bubbleWidth, backgroundColor: chrome.overlay, borderColor: chrome.border }]}
          >
            {preview ? <SpriteFrame preview={preview} width={THUMB_WIDTH} onBroken={onPreviewBroken} /> : null}
            {chapter ? <ChromeText variant="caption" numberOfLines={1} style={styles.bubbleChapter}>{chapter}</ChromeText> : null}
            <ChromeText variant="label" weight="semibold" tabular style={styles.bubbleTime}>{formatDuration(ghost)}</ChromeText>
          </View>
        ) : null}
      </View>
      <ChromeText variant="label" tabular style={[styles.time, styles.end]}>{formatDuration(duration)}</ChromeText>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  time: { minWidth: 48 },
  end: { textAlign: 'right' },
  hit: { flex: 1, height: 44, justifyContent: 'center' },
  track: { height: TRACK_HEIGHT, borderRadius: TRACK_HEIGHT / 2, overflow: 'hidden' },
  fill: { height: '100%' },
  knob: { position: 'absolute', width: KNOB, height: KNOB, borderRadius: KNOB / 2 },
  knobActive: { width: KNOB * 2, height: KNOB * 2, borderRadius: KNOB },
  bubble: {
    position: 'absolute',
    bottom: 40,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
  },
  bubbleTime: { paddingVertical: space.xs, paddingHorizontal: space.sm },
  bubbleChapter: { paddingTop: space.xs, paddingHorizontal: space.sm },
  gap: { position: 'absolute', top: 0, bottom: 0, width: CHAPTER_GAP },
})
