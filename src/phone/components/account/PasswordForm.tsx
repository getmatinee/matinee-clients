// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Changes the account's password, which signs every device out

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { changePassword } from '../../api/account'
import { showToast } from '../../feedback'
import { useSession } from '../../session'
import { space } from '../../theme'
import Button from '../Button'
import TextField from '../TextField'
import Txt from '../Txt'
import { failureText, passwordChangeReady } from './accountRules'

export default function PasswordForm() {
  const { signOut } = useSession()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const [busy, setBusy] = useState(false)

  const change = async () => {
    if (next !== confirmation) {
      setMismatch(true)
      return
    }
    setBusy(true)
    try {
      await changePassword(current, next)
      setBusy(false)
      showToast(t('userSettings.passwordChanged'))
      await signOut(t('userSettings.passwordChanged'))
    } catch (error) {
      setBusy(false)
      showToast(failureText(error, t('toast.passwordChangeFailed')), 'error')
    }
  }

  return (
    <View style={styles.body}>
      <TextField label={t('userSettings.currentPassword')} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" textContentType="password" />
      <TextField
        label={t('userSettings.newPassword')}
        value={next}
        onChangeText={(value) => {
          setNext(value)
          setMismatch(false)
        }}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        hint={t('errors.passwordTooShort')}
      />
      <TextField
        label={t('userSettings.confirmPassword')}
        value={confirmation}
        onChangeText={(value) => {
          setConfirmation(value)
          setMismatch(false)
        }}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        error={mismatch ? t('toast.passwordMismatch') : null}
      />
      <Txt variant="secondary">{t('userSettings.passwordSignsOut')}</Txt>
      <Button
        label={t('userSettings.changePassword')}
        busy={busy}
        disabled={!passwordChangeReady(current, next, confirmation)}
        onPress={() => void change()}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.lg },
})
