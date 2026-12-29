// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Columns, row height and the remembered focus that the poster grid screens set up alike

import { useCallback, useRef } from 'react'
import { useWindowDimensions } from 'react-native'
import { getCachedTVSettings } from '../appSettings'
import { gridColumns, gridRowHeight, pagePadding } from '../layout'
import type { ScreenCache } from '../screenCache'

// Reserved is the width beside the grid that it cannot use, such as the A-Z bar
export function useGridLayout(square: boolean, reserved = 0): { columns: number; rowHeight: number } {
  const { width } = useWindowDimensions()
  const columns = gridColumns(width - reserved, getCachedTVSettings().coverSizeStep)
  return { columns, rowHeight: gridRowHeight((width - 2 * pagePadding - reserved) / columns, square) }
}

// Gives a grid screen back what it showed and the cell that had focus when the viewer returns from a title
export function useGridRestore<K, V extends { focusIndex: number }>(store: { scope(): ScreenCache<K, V> }, key: K) {
  const cache = useRef(store.scope()).current
  const restored = useRef(cache.read(key)).current
  const focusIndexRef = useRef(restored?.focusIndex ?? 0)
  const onFocusIndexChange = useCallback((index: number) => {
    focusIndexRef.current = index
  }, [])
  const focusedIndex = () => focusIndexRef.current
  const remember = (value: Omit<V, 'focusIndex'>) => cache.write(key, { ...value, focusIndex: focusIndexRef.current } as V)
  return { restored, initialIndex: restored ? restored.focusIndex : undefined, focusedIndex, onFocusIndexChange, remember }
}
