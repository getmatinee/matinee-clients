// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One track or chapter of an album, audiobook or queue, with its number, length, progress and trailing buttons

import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { formatDuration } from '../../../format'
import { space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Icon from '../Icon'
import ProgressBar from '../ProgressBar'
import Txt from '../Txt'
import NowPlayingBars from './NowPlayingBars'

const TRACK_ROW_HEIGHT = 60

export default function TrackRow({
  number,
  title,
  subtitle,
  durationSeconds,
  current = false,
  playing = false,
  disabled = false,
  note,
  progress,
  actions,
  onPress,
}: {
  number: number | string
  title: string
  subtitle?: string
  durationSeconds?: number
  current?: boolean
  playing?: boolean
  disabled?: boolean
  note?: string
  progress?: number
  actions?: ReactNode
  onPress: () => void
}) {
  const colors = useColors()
  const showProgress = !current && progress != null && progress > 0
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected: current }}
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      style={({ pressed }) => [styles.row, pressed && !disabled && { backgroundColor: colors.fill }]}
    >
      <View style={styles.lead}>
        {current ? (
          <NowPlayingBars playing={playing} />
        ) : (
          <Txt variant="secondary" tabular color={disabled ? 'textSubtle' : 'textMuted'}>{number}</Txt>
        )}
      </View>
      <View style={[styles.text, disabled && styles.dim]}>
        <Txt variant="body" color={current ? 'primaryText' : 'text'} weight={current ? 'semibold' : undefined} numberOfLines={1}>{title}</Txt>
        {subtitle || note ? (
          <Txt variant="caption" color={note ? 'warning' : 'textSubtle'} numberOfLines={1}>{note ?? subtitle}</Txt>
        ) : null}
        {showProgress ? (
          <View style={styles.progress}>
            <ProgressBar value={progress / 100} />
          </View>
        ) : null}
      </View>
      {durationSeconds ? (
        <Txt variant="caption" tabular style={disabled && styles.dim}>{formatDuration(durationSeconds)}</Txt>
      ) : null}
      {actions}
    </Pressable>
  )
}

export function DiscHeader({ label }: { label: string }) {
  return (
    <View style={styles.disc}>
      <Icon name="disc" size={14} color="textSubtle" />
      <Txt variant="label" accessibilityRole="header">{label}</Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: TRACK_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.lg, paddingRight: space.sm },
  lead: { width: 28, alignItems: 'center' },
  text: { flex: 1, gap: space.xxs, paddingVertical: space.sm },
  progress: { marginTop: space.xs, maxWidth: 160 },
  dim: { opacity: 0.5 },
  disc: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs },
})
