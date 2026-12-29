// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Rows of a list being edited, dragged by their handle into a new order and taken out by the button at the right

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Animated, FlatList, PanResponder, StyleSheet, View, type AccessibilityActionEvent, type ViewProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '../../../i18n'
import { longPressHaptic } from '../../haptics'
import { durations, useReducedMotion } from '../../motion'
import { radius, space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Icon from '../Icon'
import IconButton from '../IconButton'
import Txt from '../Txt'
import { dropIndex, edgeScroll, rowShift } from './dragOrder'

const ROW_HEIGHT = 72
const EDGE = 72
const SCROLL_PER_FRAME = 14

export interface DragRow {
  id: string
  title: string
  subtitle?: string
  art: ReactNode
}

interface Drag {
  from: number
  to: number
}

const HeldIndex = createContext(-1)

// The held row stays above the rows it passes
function Cell({ index, children, style, onLayout }: ViewProps & { index: number }) {
  return <View onLayout={onLayout} style={[style, useContext(HeldIndex) === index && styles.above]}>{children}</View>
}

function Row({ row, index, count, drag, offset, busy, onDrag, onDrop, onMove, onRemove }: {
  row: DragRow
  index: number
  count: number
  drag: Drag | null
  offset: Animated.Value
  busy: boolean
  onDrag: (index: number, dy: number, y: number) => void
  onDrop: (keep: boolean) => void
  onMove?: (from: number, to: number) => void
  onRemove: (id: string) => void
}) {
  const colors = useColors()
  const reduced = useReducedMotion()
  const held = drag?.from === index
  const shift = drag && !held ? rowShift(index, drag.from, drag.to) * ROW_HEIGHT : 0
  const room = useRef(new Animated.Value(0)).current
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging || reduced) room.setValue(shift)
    else Animated.timing(room, { toValue: shift, duration: durations.press, useNativeDriver: false }).start()
  }, [dragging, shift, reduced, room])

  const live = useRef({ index, onDrag, onDrop })
  live.current = { index, onDrag, onDrop }
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    // The list would otherwise take the touch over as its own scroll
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => live.current.onDrag(live.current.index, 0, event.nativeEvent.pageY),
    onPanResponderMove: (_event, gesture) => live.current.onDrag(live.current.index, gesture.dy, gesture.moveY),
    onPanResponderRelease: () => live.current.onDrop(true),
    onPanResponderTerminate: () => live.current.onDrop(false),
  }), [])

  const onAction = (event: AccessibilityActionEvent) => {
    const to = index + (event.nativeEvent.actionName === 'up' ? -1 : 1)
    if (to >= 0 && to < count) onMove?.(index, to)
  }

  // The style goes in the same render that brings the new order, or the rows would jump for one frame
  return (
    <Animated.View
      style={[
        styles.row,
        dragging && { transform: [{ translateY: held ? offset : room }] },
        held && { backgroundColor: colors.surface2 },
      ]}
    >
      {onMove ? (
        <View
          {...responder.panHandlers}
          accessible
          accessibilityLabel={`${row.title}, ${t('common.dragToReorder')}`}
          accessibilityActions={[{ name: 'up', label: t('common.moveUp') }, { name: 'down', label: t('common.moveDown') }]}
          onAccessibilityAction={onAction}
          style={styles.handle}
        >
          <Icon name="menu" size={20} color={held ? 'text' : 'textSubtle'} />
        </View>
      ) : null}
      {row.art}
      <View style={styles.text}>
        <Txt variant="body" numberOfLines={1}>{row.title}</Txt>
        {row.subtitle ? <Txt variant="caption" numberOfLines={1}>{row.subtitle}</Txt> : null}
      </View>
      <IconButton icon="x" size={20} color="textMuted" label={`${t('common.remove')}, ${row.title}`} disabled={busy} onPress={() => onRemove(row.id)} />
    </Animated.View>
  )
}

// Without onMove the order is fixed and the rows have no handle
export default function DragList({ rows, busy, onMove, onRemove, empty }: {
  rows: DragRow[]
  busy: Set<string>
  onMove?: (from: number, to: number) => void
  onRemove: (id: string) => void
  empty?: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const [drag, setDrag] = useState<Drag | null>(null)
  const offset = useRef(new Animated.Value(0)).current
  const list = useRef<FlatList<DragRow>>(null)
  const frame = useRef<ComponentRef<typeof View>>(null)
  const touch = useRef({ from: 0, to: 0, dy: 0, y: 0, top: 0, bottom: 0, scrolled: 0, scrollStart: 0, contentHeight: 0, active: false })
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)
  const count = useRef(rows.length)
  count.current = rows.length

  useEffect(() => () => clearInterval(timer.current), [])

  const place = useCallback(() => {
    const now = touch.current
    const moved = now.dy + now.scrolled - now.scrollStart
    offset.setValue(Math.min((count.current - 1 - now.from) * ROW_HEIGHT, Math.max(-now.from * ROW_HEIGHT, moved)))
    const to = dropIndex(now.from, moved, ROW_HEIGHT, count.current)
    if (to === now.to) return
    now.to = to
    setDrag({ from: now.from, to })
  }, [offset])

  const onDrag = useCallback((index: number, dy: number, y: number) => {
    const now = touch.current
    now.dy = dy
    now.y = y
    if (!now.active) {
      Object.assign(now, { active: true, from: index, to: index, scrollStart: now.scrolled })
      frame.current?.measureInWindow((_x, top, _width, height) => Object.assign(now, { top, bottom: top + height }))
      longPressHaptic()
      setDrag({ from: index, to: index })
      timer.current = setInterval(() => {
        const step = now.bottom > 0 ? edgeScroll(now.y, now.top, now.bottom, EDGE, SCROLL_PER_FRAME) : 0
        const furthest = Math.max(0, now.contentHeight - (now.bottom - now.top))
        const next = Math.min(furthest, Math.max(0, now.scrolled + step))
        if (next === now.scrolled) return
        now.scrolled = next
        list.current?.scrollToOffset({ offset: next, animated: false })
        place()
      }, 16)
    }
    place()
  }, [place])

  const onDrop = useCallback((keep: boolean) => {
    const { from, to } = touch.current
    touch.current.active = false
    clearInterval(timer.current)
    setDrag(null)
    if (keep && from !== to) onMove?.(from, to)
  }, [onMove])

  return (
    <HeldIndex.Provider value={drag?.from ?? -1}>
      <View ref={frame} collapsable={false} style={styles.frame}>
        <FlatList
          ref={list}
          data={rows}
          extraData={[drag, busy]}
          keyExtractor={(row) => row.id}
          scrollEnabled={drag === null}
          removeClippedSubviews={false}
          CellRendererComponent={Cell}
          getItemLayout={(_data, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
          onScroll={(event) => {
            if (!touch.current.active) touch.current.scrolled = event.nativeEvent.contentOffset.y
          }}
          onContentSizeChange={(_width, height) => {
            touch.current.contentHeight = height
          }}
          scrollEventThrottle={16}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + space.xxl }}
          ListEmptyComponent={<View style={styles.frame}>{empty}</View>}
          renderItem={({ item, index }) => (
            <Row
              row={item}
              index={index}
              count={rows.length}
              drag={drag}
              offset={offset}
              busy={busy.has(item.id)}
              onDrag={onDrag}
              onDrop={onDrop}
              onMove={onMove}
              onRemove={onRemove}
            />
          )}
        />
      </View>
    </HeldIndex.Provider>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  above: { zIndex: 1 },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.xs, paddingRight: space.xs, borderRadius: radius.control },
  handle: { width: 44, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center', marginRight: -space.sm },
  text: { flex: 1, gap: space.xxs },
})
