// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Titled horizontal list with an optional link to the full page

import type { ReactElement } from 'react'
import { FlatList, Pressable, StyleSheet, View } from 'react-native'
import { space, touchTarget } from '../theme'
import Txt from './Txt'

export default function Rail<T>({
  title,
  items,
  keyOf,
  renderItem,
  moreLabel,
  onMore,
}: {
  title: string
  items: T[]
  keyOf: (item: T) => string
  renderItem: (item: T, index: number) => ReactElement
  moreLabel?: string
  onMore?: () => void
}) {
  if (items.length === 0) return null
  return (
    <View style={styles.rail}>
      <View style={styles.head}>
        <Txt variant="section" accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Txt>
        {onMore && moreLabel ? (
          <Pressable onPress={onMore} accessibilityRole="link" style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
            <Txt variant="label" color="primaryText">{moreLabel}</Txt>
          </Pressable>
        ) : null}
      </View>
      <FlatList
        horizontal
        data={items}
        keyExtractor={keyOf}
        renderItem={({ item, index }) => renderItem(item, index)}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={Separator}
      />
    </View>
  )
}

function Separator() {
  return <View style={styles.separator} />
}

const styles = StyleSheet.create({
  rail: { gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg },
  title: { flex: 1 },
  more: { minHeight: touchTarget, justifyContent: 'center', paddingHorizontal: space.sm, marginRight: -space.sm, marginVertical: -space.md },
  pressed: { opacity: 0.6 },
  list: { paddingHorizontal: space.lg },
  separator: { width: space.md },
})
