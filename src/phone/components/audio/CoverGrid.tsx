// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Square covers in as many columns as the width holds, for the albums of an artist and the books of a series

import { StyleSheet, useWindowDimensions, View } from 'react-native'
import type { MediaItem } from '../../../api'
import { GRID_GAP, GRID_GUTTER, gridCellWidth, gridColumns } from '../browse/model'
import MediaCard from '../MediaCard'

export default function CoverGrid({ items, subtitleOf, onOpen }: { items: MediaItem[]; subtitleOf: (item: MediaItem) => string | undefined; onOpen: (item: MediaItem) => void }) {
  const { width } = useWindowDimensions()
  const card = gridCellWidth(width, gridColumns(width, 'cover'))
  return (
    <View style={styles.grid}>
      {items.map((item) => (
        <MediaCard
          key={item.id}
          title={item.title}
          subtitle={subtitleOf(item)}
          path={item.poster_url}
          version={item.updated_at}
          shape="cover"
          width={card}
          onPress={() => onOpen(item)}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP, paddingHorizontal: GRID_GUTTER },
})
