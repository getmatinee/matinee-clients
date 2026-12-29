// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// On-screen number pad for a profile PIN, which the remote reaches without a keyboard and which never shows the digits

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { t } from '../i18n'
import { dp } from '../scale'
import { colors, focus, radius, space } from '../theme'
import Dialog from './Dialog'
import FocusButton from './FocusButton'
import FocusPressable from './FocusPressable'
import Txt from './Txt'

const PIN_MIN = 4
const PIN_MAX = 6
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'delete', '0', 'submit'] as const

// Submitting clears the digits, so a wrong PIN starts over at once
export default function PinPad({
  title,
  message,
  failed = false,
  busy,
  onSubmit,
  onClose,
}: {
  title: string
  message: string
  failed?: boolean
  busy: boolean
  onSubmit: (pin: string) => void
  onClose: () => void
}) {
  const [pin, setPin] = useState('')

  const press = (key: (typeof KEYS)[number]) => {
    if (busy) return
    if (key === 'delete') setPin((value) => value.slice(0, -1))
    else if (key === 'submit') {
      if (pin.length < PIN_MIN) return
      setPin('')
      onSubmit(pin)
    } else if (pin.length < PIN_MAX) setPin(pin + key)
  }

  return (
    <Dialog title={title} onBack={onClose} actions={<FocusButton label={t('common.cancel')} onPress={onClose} />}>
      <Txt variant="secondary" color={failed ? 'error' : undefined} style={styles.message}>
        {message}
      </Txt>
      <View style={styles.dots} accessibilityLabel={t('common.pin')}>
        {Array.from({ length: PIN_MAX }, (_, index) => (
          <View key={index} style={[styles.dot, index < pin.length && styles.dotFilled, index >= PIN_MIN && index >= pin.length && styles.dotOptional]} />
        ))}
      </View>
      <View style={styles.pad}>
        {KEYS.map((key) => (
          <FocusPressable
            key={key}
            scale={focus.scale}
            clearance={0}
            hasTVPreferredFocus={key === '1'}
            disabled={busy || (key === 'submit' && pin.length < PIN_MIN)}
            onPress={() => press(key)}
            accessibilityLabel={key === 'delete' ? t('common.delete') : key === 'submit' ? t('phone.shellSwitchProfileAction') : key}
            style={[styles.key, key === 'submit' && pin.length >= PIN_MIN && styles.keyReady]}
          >
            {key === 'delete' ? (
              <MaterialIcons name="backspace" size={dp(22)} color={colors.text} />
            ) : key === 'submit' ? (
              <MaterialIcons name="check" size={dp(26)} color={pin.length >= PIN_MIN ? colors.text : colors.textMuted} />
            ) : (
              <Txt variant="section" color="text">
                {key}
              </Txt>
            )}
          </FocusPressable>
        ))}
      </View>
    </Dialog>
  )
}

const styles = StyleSheet.create({
  message: { textAlign: 'center', marginTop: space.sm },
  dots: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
  dot: { width: dp(14), height: dp(14), borderRadius: dp(7), borderWidth: dp(2), borderColor: colors.textMuted },
  dotFilled: { backgroundColor: colors.primaryLight, borderColor: colors.primaryLight },
  dotOptional: { opacity: 0.4 },
  pad: { flexDirection: 'row', flexWrap: 'wrap', width: dp(240), gap: dp(12), marginTop: space.lg },
  key: {
    width: dp(72),
    height: dp(56),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  keyReady: { backgroundColor: colors.primary },
})
