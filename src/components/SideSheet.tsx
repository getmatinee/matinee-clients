// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Shell of the right-side option sheets with the dim overlay, the slide-in sheet and a focus trap, plus MenuTab and sheetStyles

import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Animated, ScrollView, StyleSheet, View } from 'react-native'
import FocusGuide from './FocusGuide'
import FocusPressable from './FocusPressable'
import { useReduceMotion } from './motion'
import Txt from './Txt'
import { colors, radius, space } from '../theme'
import { dp } from '../scale'

const SHEET_WIDTH = dp(420)

export default function SideSheet({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  const reduceMotion = useReduceMotion()
  const slide = useRef(new Animated.Value(reduceMotion ? 0 : SHEET_WIDTH)).current

  useEffect(() => {
    Animated.timing(slide, { toValue: 0, duration: 240, useNativeDriver: true }).start()
  }, [slide])

  return (
    <View style={styles.overlay}>
      <Animated.View style={[styles.sheet, { transform: [{ translateX: slide }] }]}>
        <FocusGuide autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={styles.sheetInner}>
          {children}
        </FocusGuide>
      </Animated.View>
      {extra}
    </View>
  )
}

export function MenuTab({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <FocusPressable onPress={onPress} focusable style={[styles.tab, active && styles.tabActive]}>
      <Txt variant="label" color={active ? 'text' : undefined}>
        {label}
      </Txt>
    </FocusPressable>
  )
}

export function SheetList({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
      {children}
    </ScrollView>
  )
}

export const sheetStyles = StyleSheet.create({
  heading: { marginBottom: space.md },
  tabs: { flexDirection: 'row', gap: space.sm, marginBottom: space.md },
  footer: { borderTopWidth: dp(1), borderTopColor: colors.border, paddingTop: space.md, marginTop: space.sm },
})

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.overlay,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    zIndex: 10,
  },
  sheet: {
    width: SHEET_WIDTH,
    height: '100%',
    backgroundColor: colors.surfaceSolid,
    borderLeftWidth: dp(1),
    borderLeftColor: colors.border,
  },
  sheetInner: { flex: 1, paddingHorizontal: space.xxl, paddingVertical: space.xxl },
  scroll: { flex: 1 },
  list: { gap: space.xs, paddingBottom: space.sm },
  tab: {
    flex: 1,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  tabActive: { backgroundColor: colors.primarySoft },
})
