// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Focusable poster card for rails and grids, with progress bar, watched badge, retrying artwork loads and the cover placeholder once they give up

import { memo, useEffect, useRef, useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { colors, focus, innerRadius, radius, space } from '../theme'
import { cardTitleGap } from '../layout'
import { dp } from '../scale'
import { useFocusState } from '../hooks/useFocusState'
import CoverPlaceholder from './CoverPlaceholder'
import FocusPressable from './FocusPressable'
import Txt from './Txt'

const RETRY_MAX = 3

function PosterCard({
  title,
  subtitle,
  posterUrl,
  badge,
  progress = 0,
  watched = false,
  width = dp(150),
  square = false,
  hasTVPreferredFocus = false,
  onPress,
  onLongPress,
  onFocusChange,
}: {
  title: string
  subtitle?: string
  posterUrl?: string
  badge?: string
  progress?: number
  watched?: boolean
  width?: number | null
  square?: boolean
  hasTVPreferredFocus?: boolean
  onPress: () => void
  onLongPress?: () => void
  onFocusChange?: () => void
}) {
  // The title below sits outside the pressable, so it keeps a focus flag of its own
  const { focused, onFocus, onBlur } = useFocusState()
  // RN Image never refetches an unchanged uri, so a retry after a failed burst of cover requests busts the cache
  const [attempt, setAttempt] = useState(0)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    setAttempt(0)
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    }
  }, [posterUrl])
  const onImageError = () => {
    if (retryTimerRef.current) return
    if (attempt >= RETRY_MAX) {
      setFailedUrl(posterUrl ?? null)
      return
    }
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null
      setAttempt((a) => a + 1)
    }, 1500 * (attempt + 1))
  }
  const imageUri = posterUrl && posterUrl !== failedUrl ? (attempt > 0 ? `${posterUrl}&retry=${attempt}` : posterUrl) : undefined
  const frameHeight = width == null ? undefined : square ? width : Math.round(width * 1.5)
  const frameSize =
    width == null ? { aspectRatio: square ? 1 : 2 / 3 } : { width, height: frameHeight }
  // The focus ring's border sits inside the frame, so the placeholder starts from the art inside it
  const art = width == null || frameHeight == null ? null : { width: width - 2 * focus.borderWidth, height: frameHeight - 2 * focus.borderWidth }
  return (
    <View style={width == null ? undefined : { width, marginRight: space.md }}>
      <FocusPressable
        scale={focus.cardScale}
        glowRadius={radius.sm}
        clearance={0}
        onPress={onPress}
        onLongPress={onLongPress}
        onFocus={() => {
          onFocus()
          onFocusChange?.()
        }}
        onBlur={onBlur}
        hasTVPreferredFocus={hasTVPreferredFocus}
        accessibilityLabel={title}
        style={[styles.poster, frameSize]}
      >
        <View style={styles.art}>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={styles.image} resizeMode="cover" onError={onImageError} />
          ) : (
            <CoverPlaceholder width={art?.width} height={art?.height} />
          )}
          {badge ? (
            <View style={styles.badge}>
              <Txt variant="caption" weight="semibold" color="text">
                {badge}
              </Txt>
            </View>
          ) : null}
          {watched && (
            <View style={styles.watchedBadge}>
              <MaterialIcons name="check" size={dp(14)} color={colors.text} />
            </View>
          )}
          {!watched && progress > 0 && (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.min(progress, 100)}%` }]} />
            </View>
          )}
        </View>
      </FocusPressable>
      <Txt variant="caption" color={focused ? 'primaryLight' : 'text'} numberOfLines={1} style={styles.title}>
        {title}
      </Txt>
      {subtitle ? (
        <Txt variant="caption" numberOfLines={1} style={styles.subtitle}>
          {subtitle}
        </Txt>
      ) : null}
    </View>
  )
}

export default memo(PosterCard)

const styles = StyleSheet.create({
  poster: {
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  art: { ...StyleSheet.absoluteFill, borderRadius: innerRadius(radius.sm), overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: dp(4),
    backgroundColor: colors.scrim,
  },
  progressFill: { height: '100%', backgroundColor: colors.primary },
  watchedBadge: {
    position: 'absolute',
    bottom: dp(6),
    left: dp(6),
    width: dp(20),
    height: dp(20),
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  badge: {
    position: 'absolute',
    top: dp(6),
    right: dp(6),
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.panel,
  },
  title: { marginTop: cardTitleGap },
  subtitle: { marginTop: dp(2) },
})
