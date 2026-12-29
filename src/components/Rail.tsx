// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Horizontal row of cards with section title, the home screen building block

import { memo, useMemo } from 'react'
import { FlatList, StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import { space } from '../theme'
import { pagePadding } from '../layout'
import { dp } from '../scale'
import FocusGuide from './FocusGuide'
import Txt from './Txt'
import { useAssetTokenEpoch } from '../hooks/useAssetTokenEpoch'

function Rail<T>({
  title,
  data,
  keyExtractor,
  renderItem,
  itemWidth = dp(164),
  initialFocus = false,
  initialIndex,
  snapOffset,
  onLayout,
  extraData,
}: {
  title: string
  data: T[]
  keyExtractor: (item: T) => string
  renderItem: (item: T, index: number, preferredFocus: boolean) => React.ReactElement
  itemWidth?: number
  initialFocus?: boolean
  initialIndex?: number
  snapOffset?: number
  onLayout?: (event: LayoutChangeEvent) => void
  extraData?: unknown
}) {
  const epoch = useAssetTokenEpoch()
  const listExtra = useMemo(() => [extraData, epoch], [extraData, epoch])
  if (data.length === 0) return null
  const firstIndex = Math.max(0, Math.min(initialIndex ?? 0, data.length - 1))
  return (
    <View style={styles.rail} scrollSnapOffset={snapOffset} onLayout={onLayout}>
      <Txt variant="section" style={styles.title}>
        {title}
      </Txt>
      {/* Left and Right stay in the row, so the last card keeps the focus instead of handing it to whatever lies beyond the screen edge */}
      <FocusGuide autoFocus trapFocusLeft trapFocusRight>
        <FlatList
          horizontal
          data={data}
          keyExtractor={keyExtractor}
          renderItem={({ item, index }) => renderItem(item, index, initialFocus && index === firstIndex)}
          showsHorizontalScrollIndicator={false}
          // Focused cards grow by their focus scale into the room above, and below them the captions leave room for the glow
          contentContainerStyle={{ paddingHorizontal: pagePadding, paddingTop: space.md, paddingBottom: dp(2) }}
          // Android TV scrolls a focused card into view only as far as this edge, so the last card keeps the page margin and its glow
          fadingEdgeLength={pagePadding}
          initialNumToRender={8}
          initialScrollIndex={initialIndex === undefined ? undefined : firstIndex}
          maxToRenderPerBatch={8}
          windowSize={5}
          removeClippedSubviews
          extraData={listExtra}
          // Offsets count from the content start, which the horizontal padding pushes in
          getItemLayout={(_, index) => ({ length: itemWidth, offset: pagePadding + itemWidth * index, index })}
        />
      </FocusGuide>
    </View>
  )
}

export default memo(Rail) as typeof Rail

const styles = StyleSheet.create({
  rail: { marginBottom: space.xxl },
  title: { marginBottom: space.md, paddingHorizontal: pagePadding },
})
