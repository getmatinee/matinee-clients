// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Parent PIN entry that ends Kids mode, from Settings and from the sign-in of a TV left in Kids mode

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { apiErrorStatus } from '../apiError'
import { t } from '../i18n'
import { space, textStyles } from '../theme'
import { dp } from '../scale'
import Dialog from './Dialog'
import FocusButton from './FocusButton'
import FocusInput from './FocusInput'
import Txt from './Txt'

const PIN_MIN = 4
const PIN_MAX = 6

export function pinErrorText(err: unknown): string {
  const status = apiErrorStatus(err)
  if (status === 429) return t('kids.tooManyAttempts')
  if (status === 401) return t('kids.wrongPin')
  return (err as Error | null)?.message || t('kids.wrongPin')
}

// The PIN goes out on its own once all six digits are in
export default function PinDialog({
  message,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  message?: string
  busy: boolean
  error: string
  onSubmit: (pin: string) => void
  onClose: () => void
}) {
  const [pin, setPin] = useState('')
  const submit = (value: string) => {
    if (value.length >= PIN_MIN && !busy) onSubmit(value)
  }

  return (
    <Dialog
      title={t('tv.kidsPinTitle')}
      onBack={onClose}
      actions={
        <>
          <FocusButton label={t('common.cancel')} onPress={onClose} />
          <FocusButton label={t('kids.exitMode')} onPress={() => submit(pin)} primary disabled={pin.length < PIN_MIN || busy} />
        </>
      }
    >
      {message ? (
        <Txt variant="secondary" style={styles.message}>
          {message}
        </Txt>
      ) : null}
      <View style={styles.inputWrap}>
        <FocusInput
          value={pin}
          onChangeText={(value) => {
            const digits = value.replace(/\D/g, '')
            setPin(digits)
            if (digits.length === PIN_MAX) submit(digits)
          }}
          keyboardType="number-pad"
          hasTVPreferredFocus
          secureTextEntry
          accessibilityLabel={t('tv.kidsPinTitle')}
          maxLength={PIN_MAX}
          style={styles.input}
          onSubmitEditing={() => submit(pin)}
        />
      </View>
      {error !== '' && (
        <Txt variant="caption" color="error" style={styles.error}>
          {error}
        </Txt>
      )}
    </Dialog>
  )
}

const styles = StyleSheet.create({
  message: { textAlign: 'center', marginTop: space.md },
  inputWrap: { alignSelf: 'stretch', marginTop: space.lg },
  input: {
    ...textStyles.section,
    letterSpacing: dp(12),
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    textAlign: 'center',
  },
  error: { marginTop: space.md },
})
