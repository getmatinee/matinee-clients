// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tappable artwork with a title, an optional second line, the played share inside the frame and a watched badge, the unit of every rail and grid

import type { ReactElement } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { space, withAlpha } from '../theme'
import { useColors } from '../ThemeContext'
import Artwork, { type ArtworkShape } from './Artwork'
import Icon from './Icon'
import Txt from './Txt'
import { usePressScale } from './usePressScale'

const BADGE = 20

// The web draws the bar only for a started title that is not finished, and the badge only for a finished one
export function cardMarks(progress: number | undefined, watched: boolean | undefined): { bar: number | null; badge: boolean } {
  if (watched) return { bar: null, badge: true }
  const share = Math.max(0, Math.min(1, progress ?? 0))
  return { bar: share > 0 ? share : null, badge: false }
}

// art takes the place of the picture, for a card that draws more than one
export default function MediaCard({
  title,
  subtitle,
  path,
  uri,
  shape = 'poster',
  width,
  progress,
  watched,
  version,
  art,
  onPress,
  onLongPress,
}: {
  title: string
  subtitle?: string
  path?: string | null
  uri?: string | null
  shape?: ArtworkShape
  width?: number
  progress?: number
  watched?: boolean
  version?: string
  art?: ReactElement
  onPress: () => void
  onLongPress?: () => void
}) {
  const colors = useColors()
  const press = usePressScale()
  const marks = cardMarks(progress, watched)
  const round = shape === 'round'
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      style={width ? { width } : styles.flex}
    >
      <Animated.View style={[styles.card, press.style]}>
        {art ?? <Artwork path={path} uri={uri} title={title} shape={shape} width={width} version={version}>
          {marks.bar != null ? (
            <View style={[styles.track, { backgroundColor: withAlpha(colors.scrim, 0.6) }]}>
              <View style={[styles.played, { width: `${marks.bar * 100}%`, backgroundColor: colors.primary }]} />
            </View>
          ) : null}
          {marks.badge ? (
            <View style={[styles.badge, { backgroundColor: colors.primary }]}>
              <Icon name="check" size={13} color="onPrimary" />
            </View>
          ) : null}
        </Artwork>}
        <Txt variant="secondary" color="text" weight="semibold" numberOfLines={round ? 2 : 1} style={round ? styles.center : null}>{title}</Txt>
        {subtitle ? <Txt variant="caption" numberOfLines={1} style={round ? styles.center : null}>{subtitle}</Txt> : null}
      </Animated.View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { gap: space.xs },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4 },
  played: { height: '100%' },
  badge: { position: 'absolute', top: space.sm - 2, right: space.sm - 2, width: BADGE, height: BADGE, borderRadius: BADGE / 2, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
})
