// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Player seek bar with a D-pad driven ghost cursor, trickplay preview and chapter marks, committed on select and cancelled on back

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Image, Pressable, StyleSheet, View } from 'react-native'
import FocusGuide from '../FocusGuide'
import { colors, radius, space } from '../../theme'
import { dp } from '../../scale'
import { formatDuration } from '../../format'
import { t } from '../../i18n'
import { useFocusState } from '../../hooks/useFocusState'
import { useSeekKeys } from '../../hooks/useSeekKeys'
import type { SeekDirection } from '../../playerSeek'
import type { TrickplayPreview } from '../../trickplay'
import Txt from '../Txt'
import TrickplayFrame from './TrickplayFrame'

export interface SeekBarHandle {
  cancelGhost: () => boolean
  beginHold: (direction: SeekDirection) => void
}

const THUMB_WIDTH = dp(240)
const BUBBLE_WIDTH = dp(104)
const CHAPTER_BUBBLE_WIDTH = dp(220)

const SeekBar = forwardRef<
  SeekBarHandle,
  {
    position: number
    duration: number
    focusable: boolean
    preferFocus?: boolean
    onCommit: (seconds: number) => void
    onGhostChange?: (seconds: number | null) => void
    thumbnailForTime?: (seconds: number) => TrickplayPreview | null
    onPreviewBroken?: (src: string) => void
    onFocus?: () => void
    chapterStarts?: number[]
    chapterAt?: (seconds: number) => string | null
  }
>(function SeekBar(
  { position, duration, focusable, preferFocus = false, onCommit, onGhostChange, thumbnailForTime, onPreviewBroken, onFocus, chapterStarts, chapterAt },
  ref,
) {
  const { focused, onFocus: markFocused, onBlur: markBlurred } = useFocusState()
  const [ghost, setGhost] = useState<number | null>(null)
  const [trackWidth, setTrackWidth] = useState(0)
  const ghostRef = useRef<number | null>(null)
  ghostRef.current = ghost

  const showGhost = useCallback(
    (seconds: number) => {
      ghostRef.current = seconds
      setGhost(seconds)
      onGhostChange?.(seconds)
    },
    [onGhostChange],
  )

  const seekKeys = useSeekKeys({
    enabled: focused && focusable,
    position,
    duration,
    target: ghost,
    onPreview: showGhost,
  })

  const clearGhost = useCallback(() => {
    setGhost(null)
    ghostRef.current = null
    seekKeys.reset()
    onGhostChange?.(null)
  }, [onGhostChange, seekKeys])

  // Controls that go away take the cursor with them, even when the row was never told it lost focus
  useEffect(() => {
    if (focusable) return
    markBlurred()
    if (ghostRef.current != null) clearGhost()
  }, [focusable, clearGhost, markBlurred])

  useImperativeHandle(
    ref,
    () => ({
      cancelGhost: () => {
        if (ghostRef.current == null) return false
        clearGhost()
        return true
      },
      beginHold: seekKeys.beginHold,
    }),
    [clearGhost, seekKeys],
  )

  const commit = () => {
    if (ghostRef.current == null) return
    const target = ghostRef.current
    clearGhost()
    onCommit(target)
  }

  // Preferred focus only acts on a remount, so the key flips with the request
  const takeFocus = focusable && preferFocus
  const fraction = duration > 0 ? Math.min(1, position / duration) : 0
  const ghostFraction = ghost != null && duration > 0 ? Math.min(1, ghost / duration) : null
  const preview = ghost != null ? thumbnailForTime?.(ghost) : null
  const chapter = ghost != null ? chapterAt?.(ghost) ?? null : null
  const prefetchUri = preview?.prefetchSrc
  useEffect(() => {
    if (prefetchUri) Image.prefetch(prefetchUri).catch(() => {})
  }, [prefetchUri])
  const bubbleWidth = preview ? THUMB_WIDTH : chapter ? CHAPTER_BUBBLE_WIDTH : BUBBLE_WIDTH
  // Every chapter start after zero leaves a dark gap in the bar, as on the web
  const marks = useMemo(
    () => (duration > 0 ? (chapterStarts ?? []).filter((start) => start > 0 && start < duration).map((start) => start / duration) : []),
    [chapterStarts, duration],
  )
  const bubbleLeft =
    ghostFraction != null && trackWidth > 0
      ? Math.min(Math.max(ghostFraction * trackWidth - bubbleWidth / 2, 0), Math.max(0, trackWidth - bubbleWidth))
      : 0

  return (
    <FocusGuide trapFocusLeft trapFocusRight style={styles.guide}>
      <Pressable
        android_disableSound
        key={takeFocus ? 'preferred' : 'plain'}
        hasTVPreferredFocus={takeFocus}
        onPress={commit}
        onFocus={() => {
          markFocused()
          onFocus?.()
        }}
        onBlur={() => {
          markBlurred()
          if (ghostRef.current != null) clearGhost()
        }}
        focusable={focusable}
        accessibilityLabel={t('player.seek')}
        accessibilityValue={{ text: `${formatDuration(ghost ?? position)} / ${formatDuration(duration)}` }}
        style={styles.row}
      >
        <Txt tabular color={focused ? 'text' : 'textMuted'} style={styles.time}>
          {formatDuration(position)}
        </Txt>
        <View style={styles.trackArea} onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}>
          {ghost != null && ghostFraction != null && (
            <View style={[styles.bubble, { left: bubbleLeft, width: bubbleWidth }]} pointerEvents="none">
              {preview ? <TrickplayFrame preview={preview} width={THUMB_WIDTH} onBroken={onPreviewBroken} /> : null}
              {chapter ? (
                <Txt variant="caption" color="text" numberOfLines={1} style={styles.bubbleChapter}>
                  {chapter}
                </Txt>
              ) : null}
              <Txt weight="semibold" tabular style={[styles.bubbleTime, chapter ? styles.bubbleTimeUnder : null]}>
                {formatDuration(ghost)}
              </Txt>
            </View>
          )}
          <View style={[styles.track, focused && styles.trackFocused]}>
            <View style={[styles.fill, { width: `${fraction * 100}%` }]} />
            {marks.map((mark) => (
              <View key={mark} style={[styles.mark, { left: `${mark * 100}%` }]} />
            ))}
          </View>
          {trackWidth > 0 && (
            <View
              style={[styles.playhead, focused && styles.playheadFocused, { left: fraction * trackWidth - dp(7) }]}
            />
          )}
          {ghostFraction != null && trackWidth > 0 && (
            <View style={[styles.ghostPlayhead, { left: ghostFraction * trackWidth - dp(2) }]} />
          )}
        </View>
        <Txt tabular color={focused ? 'text' : 'textMuted'} style={styles.time}>
          {formatDuration(duration)}
        </Txt>
      </Pressable>
    </FocusGuide>
  )
})

export default SeekBar

const styles = StyleSheet.create({
  guide: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  time: { minWidth: dp(72), textAlign: 'center' },
  trackArea: { flex: 1, height: dp(28), justifyContent: 'center' },
  track: {
    height: dp(5),
    borderRadius: dp(3),
    backgroundColor: colors.surfaceStrong,
    overflow: 'hidden',
  },
  trackFocused: { height: dp(7) },
  fill: { height: '100%', backgroundColor: colors.primary },
  playhead: {
    position: 'absolute',
    width: dp(14),
    height: dp(14),
    borderRadius: dp(7),
    backgroundColor: colors.primaryLight,
    opacity: 0,
  },
  playheadFocused: { opacity: 1 },
  ghostPlayhead: {
    position: 'absolute',
    width: dp(4),
    height: dp(18),
    borderRadius: dp(2),
    backgroundColor: colors.text,
  },
  bubble: {
    position: 'absolute',
    bottom: dp(26),
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: dp(1),
    borderColor: colors.border,
    alignItems: 'center',
  },
  bubbleTime: { paddingVertical: space.sm, paddingHorizontal: space.md },
  bubbleTimeUnder: { paddingTop: 0 },
  bubbleChapter: { alignSelf: 'stretch', textAlign: 'center', paddingTop: space.sm, paddingHorizontal: space.md },
  mark: { position: 'absolute', top: 0, bottom: 0, width: dp(3), marginLeft: -dp(1), backgroundColor: colors.video },
})
