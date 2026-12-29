// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Page frame of every stack screen, a header with back, the page title and actions over a scrolling or fixed body inside the safe area

import { useLayoutEffect, type ReactNode } from 'react'
import { Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '../../i18n'
import { useKeyboardHeight } from '../keyboard'
import type { RootStackParamList } from '../navigation'
import { space } from '../theme'
import { useColors } from '../ThemeContext'
import Ambiance from './Ambiance'
import IconButton from './IconButton'
import Txt from './Txt'

export const HEADER_HEIGHT = 56

// aside follows the title in small text, such as how much the page lists. fill lets the scrolling body reach the foot of the page, for a page that pins something there
export default function Screen({
  title,
  aside,
  heading,
  back = true,
  actions,
  scroll = true,
  refreshing,
  onRefresh,
  padded = true,
  fill = false,
  ambiance = false,
  children,
}: {
  title?: string
  aside?: string
  heading?: ReactNode
  back?: boolean
  actions?: ReactNode
  scroll?: boolean
  refreshing?: boolean
  onRefresh?: () => void
  padded?: boolean
  fill?: boolean
  ambiance?: boolean
  children: ReactNode
}) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const refreshColors = useRefreshColors()
  const canGoBack = back && navigation.canGoBack()
  const body = padded ? styles.padded : null

  useLayoutEffect(() => {
    if (Platform.OS === 'ios') navigation.setOptions({ statusBarStyle: colors.scheme === 'dark' ? 'light' : 'dark' })
  }, [navigation, colors.scheme])

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      {ambiance ? <Ambiance /> : null}
      <View style={styles.header}>
        {canGoBack ? <IconButton icon="chevron-left" label={t('common.back')} onPress={() => navigation.goBack()} size={26} /> : <View style={styles.gap} />}
        {heading ? <View style={styles.title}>{heading}</View> : (
          <View style={[styles.title, styles.named]}>
            <Txt variant="pageTitle" numberOfLines={1} style={styles.name} accessibilityRole="header">{title ?? ''}</Txt>
            {aside ? <Txt variant="secondary" tabular>{aside}</Txt> : null}
          </View>
        )}
        <View style={styles.actions}>{actions}</View>
      </View>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[body, fill ? styles.fill : null, { paddingBottom: (Platform.OS === 'android' && keyboard > 0 ? keyboard : insets.bottom) + space.xxl }]}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} {...refreshColors} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fixed, body]}>{children}</View>
      )}
    </View>
  )
}

// Pull to refresh in the palette, since Android draws its own grey and blue circle otherwise
export function useRefreshColors() {
  const colors = useColors()
  return { tintColor: colors.textMuted, colors: [colors.primary], progressBackgroundColor: colors.surface2 }
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { height: HEADER_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs },
  gap: { width: space.md },
  title: { flex: 1 },
  named: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  name: { flexShrink: 1 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  padded: { paddingHorizontal: space.lg },
  fixed: { flex: 1 },
  fill: { flexGrow: 1 },
})
