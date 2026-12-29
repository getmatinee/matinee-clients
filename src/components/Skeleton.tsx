// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Pulsing placeholder blocks shown while rail, grid and detail screens load

import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native'
import { colors, radius, space, textStyles } from '../theme'
import { gridCellPadding, pagePadding } from '../layout'
import { dp } from '../scale'
import { Pulse } from './motion'

export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  return <Pulse floor={0.5} duration={700} style={[styles.block, style]} />
}

export function SkeletonRail({ square = false, width = dp(150) }: { square?: boolean; width?: number }) {
  return (
    <View style={styles.rail}>
      <Skeleton style={styles.railTitle} />
      <View style={styles.railRow}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} style={{ width, height: square ? width : Math.round(width * 1.5) }} />
        ))}
      </View>
    </View>
  )
}

export function SkeletonGrid({ columns, square = false }: { columns: number; square?: boolean }) {
  const cells = Array.from({ length: columns * 2 }, (_, i) => i)
  return (
    <View style={styles.grid}>
      {cells.map((i) => (
        <View key={i} style={{ width: `${100 / columns}%`, padding: gridCellPadding }}>
          <Skeleton style={{ aspectRatio: square ? 1 : 2 / 3 }} />
        </View>
      ))}
    </View>
  )
}

export function SkeletonDetail() {
  return (
    <View style={styles.detail}>
      <Skeleton style={styles.detailHero} />
      <Skeleton style={styles.detailTitle} />
      <Skeleton style={styles.detailMeta} />
      <Skeleton style={styles.detailLine} />
      <Skeleton style={[styles.detailLine, { width: '45%' }]} />
      <View style={styles.detailButtons}>
        <Skeleton style={styles.detailButton} />
        <Skeleton style={styles.detailButton} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  block: { backgroundColor: colors.surface, borderRadius: radius.sm },
  rail: { marginBottom: space.xxl },
  railTitle: { width: dp(220), height: textStyles.section.lineHeight, marginBottom: space.md, marginLeft: pagePadding },
  railRow: { flexDirection: 'row', gap: space.md, paddingHorizontal: pagePadding, paddingVertical: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  detail: { flex: 1, justifyContent: 'flex-end', padding: pagePadding },
  detailHero: { height: dp(260), borderRadius: radius.lg, marginBottom: space.xxl },
  detailTitle: { width: dp(420), height: dp(36), marginBottom: space.md },
  detailMeta: { width: dp(300), height: textStyles.secondary.lineHeight, marginBottom: space.md },
  detailLine: { width: '65%', height: textStyles.secondary.lineHeight, marginBottom: space.sm },
  detailButtons: { flexDirection: 'row', gap: space.md, marginTop: space.xl },
  detailButton: { width: dp(160), height: dp(48), borderRadius: radius.md },
})
