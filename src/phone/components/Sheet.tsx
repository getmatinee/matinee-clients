// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Bottom sheet for menus and short forms. A tap outside or the system back closes it

import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '../../i18n'
import { useKeyboardHeight } from '../keyboard'
import { palettes, radius, space } from '../theme'
import { AccountPalette, useTheme } from '../ThemeContext'
import ToastHost from './ToastHost'
import Txt from './Txt'

// footer stays in view below the scrolling children, for a confirm button under a long list
export default function Sheet({
  visible,
  onClose,
  title,
  footer,
  children,
}: {
  visible: boolean
  onClose: () => void
  title?: string
  footer?: ReactNode
  children: ReactNode
}) {
  const colors = palettes[useTheme().name]
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <AccountPalette>
        <View style={[styles.root, { paddingBottom: keyboard }]}>
          <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
          <View style={[styles.panel, { backgroundColor: colors.surface, paddingBottom: (keyboard > 0 ? 0 : insets.bottom) + space.md }]}>
            <View style={[styles.grabber, { backgroundColor: colors.fill3 }]} />
            {title ? <Txt variant="section" accessibilityRole="header" style={styles.title}>{title}</Txt> : null}
            <ScrollView bounces={false} keyboardShouldPersistTaps="handled">{children}</ScrollView>
            {footer ? <View style={styles.footer}>{footer}</View> : null}
          </View>
          <ToastHost inSheet />
        </View>
      </AccountPalette>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  panel: { maxHeight: '85%', borderTopLeftRadius: radius.dialog, borderTopRightRadius: radius.dialog, paddingTop: space.sm },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginBottom: space.sm },
  title: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  footer: { paddingHorizontal: space.lg, paddingTop: space.md },
})
