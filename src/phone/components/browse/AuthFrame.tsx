// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Page frame of the connect and sign-in screens, always dark

import { useLayoutEffect, useState, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, StatusBar, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useIsFocused, useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fillImage } from '../../../fillImage'
import { getLocale, setLocale, t } from '../../../i18n'
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '../../../locales'
import { useKeyboardHeight } from '../../keyboard'
import type { RootStackParamList } from '../../navigation'
import { lineSlop, palettes, radius, space, withAlpha } from '../../theme'
import { DarkBand } from '../../ThemeContext'
import OptionSheet from '../account/OptionSheet'
import { loginPhoto } from '../Ambiance'
import Button from '../Button'
import Divider from '../Divider'
import FadeImage from '../FadeImage'
import Icon from '../Icon'
import IconButton from '../IconButton'
import Txt from '../Txt'
import Wordmark from '../Wordmark'

const ink = palettes.dark
const veil = [withAlpha(ink.scrim, 0.7), withAlpha(ink.scrim, 0.5), withAlpha(ink.scrim, 0.8)] as const

// Without onChange the server is only named, as when a profile is added on the one in use
function ServerLine({ url, onChange }: { url: string; onChange?: () => void }) {
  return (
    <View style={styles.server}>
      <Icon name="server" size={16} color="textSubtle" />
      <Txt variant="secondary" selectable numberOfLines={1} style={styles.address}>{url.replace(/^https:\/\//i, '')}</Txt>
      {onChange ? (
        <Pressable onPress={onChange} accessibilityRole="button" accessibilityLabel={t('login.changeServer')} hitSlop={lineSlop('secondary')}>
          <Txt variant="secondary" color="primaryText" weight="semibold">{t('common.change')}</Txt>
        </Pressable>
      ) : null}
    </View>
  )
}

export default function AuthFrame({
  title,
  subtitle,
  server,
  back = true,
  children,
  footer,
}: {
  title: string
  subtitle?: string
  server?: { url: string; onChange?: () => void }
  back?: boolean
  children: ReactNode
  footer?: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight()
  const focused = useIsFocused()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const canGoBack = back && navigation.canGoBack()
  const [choosing, setChoosing] = useState(false)

  useLayoutEffect(() => {
    if (Platform.OS === 'ios') navigation.setOptions({ statusBarStyle: 'light' })
  }, [navigation])

  return (
    <DarkBand>
      <View style={[styles.root, { backgroundColor: ink.background }]}>
        <FadeImage source={loginPhoto()} style={styles.photo} duration={600} />
        <LinearGradient colors={veil} style={StyleSheet.absoluteFill} />
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingTop: insets.top + space.sm, paddingBottom: (Platform.OS === 'android' && keyboard > 0 ? keyboard : insets.bottom) + space.xl },
          ]}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.top}>
            {canGoBack ? <IconButton icon="chevron-left" label={t('common.back')} onPress={() => navigation.goBack()} size={26} /> : null}
          </View>
          <View style={styles.column}>
            <Wordmark height={48} style={styles.mark} />
            <View style={[styles.card, { backgroundColor: withAlpha(ink.scrim, 0.8), borderColor: ink.line }]}>
              <View style={styles.heading}>
                <Txt variant="title" accessibilityRole="header" style={styles.center}>{title}</Txt>
                {subtitle ? <Txt variant="secondary" style={styles.center}>{subtitle}</Txt> : null}
                {server ? <ServerLine {...server} /> : null}
              </View>
              <View style={styles.body}>{children}</View>
              {footer ? (
                <>
                  <Divider inset={0} />
                  <View style={styles.footer}>{footer}</View>
                </>
              ) : null}
            </View>
            <Button label={LOCALE_LABELS[getLocale()]} icon="globe" kind="ghost" compact style={styles.language} accessibilityLabel={t('common.language')} onPress={() => setChoosing(true)} />
          </View>
        </ScrollView>
        <OptionSheet
          visible={choosing}
          title={t('common.language')}
          options={SUPPORTED_LOCALES.map((code) => ({ value: code, label: LOCALE_LABELS[code] }))}
          selected={getLocale()}
          onSelect={setLocale}
          onClose={() => setChoosing(false)}
        />
        {focused && Platform.OS === 'android' ? <StatusBar barStyle="light-content" /> : null}
      </View>
    </DarkBand>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  photo: { ...fillImage, transform: [{ scale: 1.05 }] },
  scroll: { flexGrow: 1, paddingHorizontal: space.lg },
  top: { minHeight: 44, alignItems: 'flex-start' },
  column: { flex: 1, width: '100%', maxWidth: 440, alignSelf: 'center', justifyContent: 'center', gap: space.xl, paddingBottom: space.xxl },
  mark: { alignSelf: 'center' },
  card: { gap: space.xl, padding: space.xl, borderRadius: radius.dialog, borderWidth: StyleSheet.hairlineWidth },
  heading: { gap: space.sm },
  center: { textAlign: 'center' },
  server: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  address: { flexShrink: 1 },
  body: { gap: space.lg },
  footer: { alignItems: 'center', gap: space.xs },
  language: { alignSelf: 'center' },
})
