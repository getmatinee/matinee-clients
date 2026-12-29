// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Vertical poster grid of the library-style screens, scrolled by native focus-snap. README.md has its focus rules

import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState, type ReactElement } from 'react'
import { FlatList, useWindowDimensions, View, type ViewInstance } from 'react-native'
import { assetUrl, MediaItem } from '../api'
import FocusGuide from './FocusGuide'
import PosterCard from './PosterCard'
import { gridCellPadding } from '../layout'
import { dp } from '../scale'
import { useAssetTokenEpoch } from '../hooks/useAssetTokenEpoch'

export interface PosterGridHandle {
  jumpToRow: (row: number) => void
}

interface PosterGridProps {
  items: MediaItem[]
  columns: number
  rowHeight: number
  square?: boolean | ((item: MediaItem) => boolean)
  badgeFor?: (item: MediaItem) => string | undefined
  watchedFor?: (item: MediaItem) => boolean | undefined
  progressFor?: (item: MediaItem) => number | undefined
  initialIndex?: number
  initialOffset?: number
  initialFocus?: boolean
  bleed?: number
  endPadding?: number
  header?: ReactElement
  footer?: ReactElement
  empty?: ReactElement
  onFocusIndexChange?: (index: number) => void
  onScrollOffsetChange?: (offset: number) => void
  onEndReached?: () => void
  onOpenMedia: (item: MediaItem) => void
  onLongPressMedia?: (item: MediaItem) => void
  extraData?: unknown
}

// bleed widens the list past the page padding, so a header rail can run to the screen edge
export default forwardRef<PosterGridHandle, PosterGridProps>(function PosterGrid(
  { items, columns, rowHeight, square = false, badgeFor, watchedFor, progressFor, initialIndex, initialOffset, initialFocus = true, bleed = 0, endPadding = dp(64), header, footer, empty, onFocusIndexChange, onScrollOffsetChange, onEndReached, onOpenMedia, onLongPressMedia, extraData },
  handleRef,
) {
  const [initialFocusArmed, setInitialFocusArmed] = useState(true)
  const [destinations, setDestinations] = useState<ViewInstance[]>([])
  const listRef = useRef<FlatList<MediaItem>>(null)
  const { height } = useWindowDimensions()
  // The list draws no row above its start row before the first scroll, and none ever comes when it rests at its top
  const [startRow] = useState(() => {
    const restsAtTop = initialOffset == null ? Math.ceil(items.length / columns) * rowHeight + endPadding <= height : initialOffset <= 0
    return initialIndex && !restsAtTop ? Math.floor(initialIndex / columns) : undefined
  })
  const epoch = useAssetTokenEpoch()
  const listExtra = useMemo(() => [extraData, epoch], [extraData, epoch])
  const rowRefs = useRef(new Map<number, ViewInstance>())
  const pendingDestRowRef = useRef<number | null>(null)
  const initialFocusArmedRef = useRef(true)
  const [headerHeight, setHeaderHeight] = useState(0)
  const contentOffset = useMemo(() => initialOffset == null ? undefined : { x: 0, y: initialOffset }, [initialOffset])

  useImperativeHandle(handleRef, () => ({
    jumpToRow: (row: number) => {
      listRef.current?.scrollToIndex({ index: row, viewPosition: 0, animated: true })
      const view = rowRefs.current.get(row)
      if (view) {
        pendingDestRowRef.current = null
        setDestinations([view])
      } else {
        pendingDestRowRef.current = row
      }
    },
  }))

  const registerRowRef = useCallback((row: number, view: ViewInstance | null) => {
    if (view) {
      rowRefs.current.set(row, view)
      if (pendingDestRowRef.current === row) {
        pendingDestRowRef.current = null
        setDestinations([view])
      }
    } else {
      rowRefs.current.delete(row)
    }
  }, [])

  const onCellFocus = useCallback(
    (index: number) => {
      if (initialFocusArmedRef.current) {
        initialFocusArmedRef.current = false
        setInitialFocusArmed(false)
      }
      pendingDestRowRef.current = null
      setDestinations((prev) => (prev.length > 0 ? [] : prev))
      onFocusIndexChange?.(index)
    },
    [onFocusIndexChange],
  )

  const renderItem = useCallback(
    ({ item, index }: { item: MediaItem; index: number }) => {
      const row = Math.floor(index / columns)
      const rowAnchor = index % columns === 0
      return (
        <View
          // Percent of the row keeps a cell of an incomplete last row as wide as every other cell, where a flex share grows
          style={{ width: `${100 / columns}%`, height: rowHeight, padding: gridCellPadding }}
          collapsable={false}
          // The first row scrolls no further than needed, so the header stays and Up can leave the list on Apple TV
          scrollSnapAlign={row === 0 ? 'end' : 'center'}
          ref={rowAnchor ? (view: ViewInstance | null) => registerRowRef(row, view) : undefined}
        >
          <PosterCard
            title={item.title}
            posterUrl={assetUrl(item.poster_url, 480, item.updated_at)}
            badge={badgeFor?.(item)}
            watched={watchedFor?.(item)}
            progress={progressFor?.(item)}
            width={null}
            square={typeof square === 'function' ? square(item) : square}
            hasTVPreferredFocus={initialFocus && initialFocusArmed && index === (initialIndex ?? 0)}
            onFocusChange={() => onCellFocus(index)}
            onPress={() => onOpenMedia(item)}
            onLongPress={onLongPressMedia ? () => onLongPressMedia(item) : undefined}
          />
        </View>
      )
    },
    [columns, rowHeight, square, badgeFor, watchedFor, progressFor, onOpenMedia, onLongPressMedia, initialFocus, initialFocusArmed, initialIndex, onCellFocus, registerRowRef],
  )

  return (
    <FocusGuide autoFocus destinations={destinations} style={{ flex: 1, marginHorizontal: -(bleed + gridCellPadding) }}>
      <FlatList
        ref={listRef}
        key={columns}
        data={items}
        ListHeaderComponent={header && (
          <View style={{ paddingHorizontal: gridCellPadding }} scrollSnapAlign="start" onLayout={(event) => {
            const height = event.nativeEvent.layout.height
            setHeaderHeight(height)
            // The layout callback still holds the previous height, so this scroll works from the measured one
            if (initialOffset == null && initialIndex && initialFocusArmedRef.current) {
              listRef.current?.scrollToOffset({ offset: height + rowHeight * Math.floor(initialIndex / columns), animated: false })
            }
          }}>
            {header}
          </View>
        )}
        ListFooterComponent={footer && <View style={{ paddingHorizontal: gridCellPadding }} scrollSnapAlign="end">{footer}</View>}
        ListEmptyComponent={empty}
        keyExtractor={(item) => item.id}
        numColumns={columns}
        contentContainerStyle={{ paddingBottom: endPadding, paddingHorizontal: bleed }}
        onEndReached={onEndReached}
        onEndReachedThreshold={2}
        initialScrollIndex={startRow}
        contentOffset={contentOffset}
        scrollsChildToFocus={initialOffset == null || !initialFocusArmed}
        onScroll={onScrollOffsetChange ? (event) => onScrollOffsetChange(Math.max(0, event.nativeEvent.contentOffset.y)) : undefined}
        scrollEventThrottle={16}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={5}
        removeClippedSubviews={false}
        extraData={listExtra}
        snapToAlignment="item"
        getItemLayout={(_, row) => ({ length: rowHeight, offset: (header ? headerHeight : 0) + rowHeight * row, index: row })}
        onScrollToIndexFailed={({ index }) => {
          listRef.current?.scrollToOffset({ offset: (header ? headerHeight : 0) + rowHeight * index, animated: true })
        }}
        renderItem={renderItem}
      />
    </FocusGuide>
  )
})
