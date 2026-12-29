// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Pulsing frames in the shape of the page that is loading, which replace the spinner on Home, a library, a detail page and an album

import { useEffect, type ReactNode } from 'react'
import { StyleSheet, View, useWindowDimensions, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { t } from '../../i18n'
import { pulse, useReducedMotion } from '../motion'
import { cardWidth, radius, space } from '../theme'
import { useColors } from '../ThemeContext'
import { GRID_GAP, GRID_GUTTER, backdropHeight, gridCellWidth, gridColumns } from './browse/model'

const PULSE_LOW = 0.5

// One pulse drives the whole page, so the frames breathe together
function SkeletonGroup({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion()
  const opacity = useSharedValue(1)
  useEffect(() => {
    opacity.value = pulse(PULSE_LOW, reduced)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced])
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.View style={[style, animated]} accessible accessibilityRole="progressbar" accessibilityLabel={t('common.loading')}>
      {children}
    </Animated.View>
  )
}

function Bone({ width, height, aspect, round = false, corner = radius.card, style }: {
  width?: DimensionValue
  height?: number
  aspect?: number
  round?: boolean
  corner?: number
  style?: StyleProp<ViewStyle>
}) {
  const colors = useColors()
  return <View style={[{ width, height, aspectRatio: aspect, borderRadius: round ? radius.pill : corner, backgroundColor: colors.fill2 }, style]} />
}

function TextBone({ width }: { width: DimensionValue }) {
  return <Bone width={width} height={12} corner={radius.badge} />
}

function RailBone({ square = false }: { square?: boolean }) {
  const width = square ? cardWidth.cover : cardWidth.poster
  return (
    <View style={styles.rail}>
      <View style={styles.inset}><TextBone width={150} /></View>
      <View style={styles.row}>
        {[0, 1, 2, 3].map((index) => (
          <View key={index} style={styles.card}>
            <Bone width={width} aspect={square ? 1 : 2 / 3} />
            <TextBone width={width * 0.7} />
          </View>
        ))}
      </View>
    </View>
  )
}

export function HomeSkeleton() {
  return (
    <SkeletonGroup style={styles.home}>
      <View style={styles.inset}><Bone width="100%" aspect={16 / 9} /></View>
      <RailBone />
      <RailBone square />
      <RailBone />
    </SkeletonGroup>
  )
}

export function GridSkeleton({ shape }: { shape: 'poster' | 'cover' | 'round' }) {
  const { width } = useWindowDimensions()
  const columns = gridColumns(width, shape)
  const cell = gridCellWidth(width, columns)
  return (
    <SkeletonGroup style={[styles.grid, { paddingHorizontal: GRID_GUTTER, gap: GRID_GAP }]}>
      {Array.from({ length: columns * 3 }, (_, index) => (
        <View key={index} style={[styles.card, { width: cell }]}>
          <Bone width={cell} aspect={shape === 'poster' ? 2 / 3 : 1} round={shape === 'round'} />
          <TextBone width={cell * 0.7} />
        </View>
      ))}
    </SkeletonGroup>
  )
}

export function DetailSkeleton() {
  const { width, height } = useWindowDimensions()
  return (
    <SkeletonGroup style={styles.detail}>
      <Bone width={width} height={backdropHeight(width, height)} corner={0} />
      <View style={styles.block}>
        <Bone width="70%" height={36} corner={radius.control} />
        <TextBone width="45%" />
        <Bone width="100%" height={44} corner={radius.control} />
        <TextBone width="100%" />
        <TextBone width="90%" />
        <TextBone width="60%" />
      </View>
    </SkeletonGroup>
  )
}

export function AlbumSkeleton({ top }: { top: number }) {
  const { width } = useWindowDimensions()
  const cover = Math.min(280, Math.round(width * 0.62))
  return (
    <SkeletonGroup style={[styles.album, { paddingTop: top }]}>
      <Bone width={cover} aspect={1} />
      <Bone width="55%" height={32} corner={radius.control} />
      <TextBone width="35%" />
      <View style={styles.tracks}>
        {[0, 1, 2, 3, 4].map((index) => <TextBone key={index} width={`${85 - index * 7}%`} />)}
      </View>
    </SkeletonGroup>
  )
}

const styles = StyleSheet.create({
  home: { gap: space.xl, paddingTop: space.sm },
  rail: { gap: space.sm },
  inset: { paddingHorizontal: space.lg },
  row: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, overflow: 'hidden' },
  card: { gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: space.lg },
  detail: { gap: space.lg },
  block: { gap: space.md, paddingHorizontal: space.lg },
  album: { alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
  tracks: { alignSelf: 'stretch', gap: space.xl, paddingTop: space.xl },
})
