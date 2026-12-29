// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Vertical grid of cards whose column count follows the window width, so a tablet or a turned phone fits more

import type { ReactElement } from 'react'
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { space } from '../../theme'
import { useColors } from '../../ThemeContext'
import { useRefreshColors } from '../Screen'
import { GRID_GAP, GRID_GUTTER, gridCellWidth, gridColumns } from './model'

export default function PosterGrid<T>({
  items,
  keyOf,
  shape,
  renderCard,
  header,
  empty,
  footer,
  loadingMore = false,
  onEndReached,
  refreshing,
  onRefresh,
}: {
  items: T[]
  keyOf: (item: T) => string
  shape: 'poster' | 'cover' | 'round'
  renderCard: (item: T, width: number) => ReactElement
  header?: ReactElement | null
  empty?: ReactElement | null
  footer?: ReactElement | null
  loadingMore?: boolean
  onEndReached?: () => void
  refreshing?: boolean
  onRefresh?: () => void
}) {
  const colors = useColors()
  const refreshColors = useRefreshColors()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const columns = gridColumns(width, shape)
  const cell = gridCellWidth(width, columns)
  return (
    <FlatList
      key={columns}
      data={items}
      numColumns={columns}
      keyExtractor={keyOf}
      renderItem={({ item }) => <View style={{ width: cell }}>{renderCard(item, cell)}</View>}
      columnWrapperStyle={styles.row}
      ListHeaderComponent={header ?? undefined}
      ListEmptyComponent={empty ?? undefined}
      ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.more} color={colors.textMuted} /> : footer ?? undefined}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.6}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} {...refreshColors} /> : undefined}
    />
  )
}

const styles = StyleSheet.create({
  row: { gap: GRID_GAP, paddingHorizontal: GRID_GUTTER },
  content: { gap: space.lg, flexGrow: 1 },
  more: { paddingVertical: space.lg },
})
