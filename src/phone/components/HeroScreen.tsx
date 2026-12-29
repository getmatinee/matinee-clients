// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Page that opens on a picture, with a fixed bar whose Back stays and whose surface and title fade in once the picture has scrolled under it

import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { Platform, Pressable, RefreshControl, StatusBar, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useIsFocused, useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { t } from '../../i18n'
import { useReducedMotion } from '../motion'
import type { RootStackParamList } from '../navigation'
import { hitSlop, palettes, radius, space, touchTarget, transparent } from '../theme'
import { useColors } from '../ThemeContext'
import Icon from './Icon'
import { useRefreshColors } from './Screen'
import Txt from './Txt'

const BAR = 56
// Points of scrolling over which the bar fades in, ending when the picture's lower edge meets the bar
const FADE = 64
// Share of the scroll the picture travels, so it drifts behind the page
const PARALLAX = 0.6

const HeroScrollContext = createContext<SharedValue<number> | null>(null)

// Height of the fixed bar with the status bar above it, where a hero's content starts
export function useHeroBar(): number {
  return useSafeAreaInsets().top + BAR
}

// Scroll offsets at which the bar starts and ends its fade. A page without a picture on top has the bar solid from the start
export function barFade(heroHeight: number, barHeight: number): [number, number] {
  if (heroHeight <= 0) return [-2, -1]
  const end = Math.max(1, heroHeight - barHeight)
  return [Math.max(0, end - FADE), end]
}

// The picture drifts at a share of the scroll and stretches into an overscroll, so the page never shows a gap above it
export function heroShift(scrollY: number, height: number, drift: boolean): { translateY: number; scale: number } {
  'worklet'
  if (scrollY < 0) return { translateY: scrollY / 2, scale: 1 - scrollY / Math.max(1, height) }
  return { translateY: drift ? scrollY * PARALLAX : 0, scale: 1 }
}

export function useHeroParallax(height: number) {
  const scroll = useContext(HeroScrollContext)
  const reduced = useReducedMotion()
  const fallback = useSharedValue(0)
  const scrollY = scroll ?? fallback
  return useAnimatedStyle(() => {
    const shift = heroShift(scrollY.value, height, !reduced)
    return { transform: [{ translateY: shift.translateY }, { scale: shift.scale }] }
  })
}

// Without artwork behind it the bar keeps the page ground, and only its title and line wait until heroHeight has scrolled
export default function HeroScreen({
  title,
  heroHeight,
  artwork = true,
  refreshing,
  onRefresh,
  children,
}: {
  title: string
  heroHeight: number
  artwork?: boolean
  refreshing?: boolean
  onRefresh?: () => void
  children: ReactNode
}) {
  const colors = useColors()
  const chrome = palettes.dark
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const focused = useIsFocused()
  const scrollY = useSharedValue(0)
  const refreshColors = useRefreshColors()
  const barHeight = useHeroBar()
  const [from, to] = barFade(heroHeight, barHeight)
  const solidShared = useSharedValue(to < 0)
  const [solid, setSolid] = useState(to < 0)

  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y
    const next = event.contentOffset.y > (from + to) / 2
    if (next !== solidShared.value) {
      solidShared.value = next
      scheduleOnRN(setSolid, next)
    }
  })

  const surface = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [from, to], [0, 1], Extrapolation.CLAMP) }))
  const overArt = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [from, to], [1, 0], Extrapolation.CLAMP) }))

  // Light ink only while the bar sits over the picture, so a light palette gets dark ink once the bar turns solid
  const lightInk = (artwork && !solid) || colors.scheme === 'dark'
  useLayoutEffect(() => {
    if (Platform.OS === 'ios') navigation.setOptions({ statusBarStyle: lightInk ? 'light' : 'dark' })
  }, [lightInk, navigation])

  const canGoBack = navigation.canGoBack()
  return (
    <HeroScrollContext.Provider value={scrollY}>
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={!!refreshing}
                onRefresh={onRefresh}
                {...refreshColors}
                progressViewOffset={barHeight}
              />
            ) : undefined
          }
        >
          {children}
        </Animated.ScrollView>
        <View style={[styles.bar, { height: barHeight, paddingTop: insets.top, paddingLeft: insets.left + space.xs, paddingRight: insets.right + space.lg }]} pointerEvents="box-none">
          {artwork ? (
            <Animated.View style={[StyleSheet.absoluteFill, overArt]} pointerEvents="none">
              <LinearGradient colors={[chrome.scrim, transparent(chrome.background)]} style={StyleSheet.absoluteFill} />
            </Animated.View>
          ) : <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} pointerEvents="none" />}
          <Animated.View style={[StyleSheet.absoluteFill, styles.surface, { backgroundColor: colors.background, borderBottomColor: colors.border }, surface]} pointerEvents="none" />
          {canGoBack ? (
            <Pressable
              onPress={() => navigation.goBack()}
              hitSlop={hitSlop}
              accessibilityRole="button"
              accessibilityLabel={t('common.back')}
              android_ripple={{ color: colors.fill3, borderless: true, radius: touchTarget / 2 }}
              style={styles.back}
            >
              {artwork ? (
                <>
                  <Animated.View style={[styles.disc, { backgroundColor: chrome.scrim }, overArt]} />
                  <Animated.View style={[styles.glyph, overArt]}>
                    <Icon name="chevron-left" size={26} tint={chrome.text} />
                  </Animated.View>
                </>
              ) : null}
              <Animated.View style={[styles.glyph, artwork && surface]}>
                <Icon name="chevron-left" size={26} color="text" />
              </Animated.View>
            </Pressable>
          ) : <View style={styles.gap} />}
          <Animated.View style={[styles.title, surface]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Txt variant="heading" numberOfLines={1} maxFontSizeMultiplier={1.3}>{title}</Txt>
          </Animated.View>
        </View>
        {focused && Platform.OS === 'android' ? <StatusBar barStyle={lightInk ? 'light-content' : 'dark-content'} /> : null}
      </View>
    </HeroScrollContext.Provider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  surface: { borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: touchTarget, height: touchTarget },
  disc: { ...StyleSheet.absoluteFill, borderRadius: radius.pill },
  glyph: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  gap: { width: space.md },
  title: { flex: 1 },
})
