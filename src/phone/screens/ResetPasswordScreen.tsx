// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Password reset by email. Without a token the page sends the link, with one it sets the new password

import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n'
import { completePasswordReset, requestPasswordReset } from '../api/auth'
import type { RootScreenProps } from '../navigation'
import { useLocale } from '../useLocale'
import AuthFrame from '../components/browse/AuthFrame'
import Banner from '../components/browse/Banner'
import { errorMessage } from '../components/browse/model'
import Button from '../components/Button'
import TextField from '../components/TextField'

export default function ResetPasswordScreen({ navigation, route }: RootScreenProps<'ResetPassword'>) {
  useLocale()
  const { serverUrl, token } = route.params
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const submit = async () => {
    if (busy) return
    setError('')
    if (token && password !== confirmation) {
      setError(t('toast.passwordMismatch'))
      return
    }
    setBusy(true)
    try {
      if (token) await completePasswordReset(serverUrl, token, password)
      else await requestPasswordReset(serverUrl, identifier.trim())
      if (mounted.current) setDone(true)
    } catch (err) {
      if (mounted.current) setError(errorMessage(err, t('reset.error')))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const footer = done ? <Button label={t('register.backToLogin')} kind="ghost" compact onPress={() => navigation.goBack()} /> : undefined

  return (
    <AuthFrame title={t('reset.title')} subtitle={done ? undefined : t(token ? 'reset.setHint' : 'reset.requestHint')} footer={footer}>
      {error ? <Banner tone="danger" message={error} /> : null}
      {done ? (
        <Banner tone="success" message={t(token ? 'reset.done' : 'reset.sent')} />
      ) : token ? (
        <>
          <TextField
            label={t('userSettings.newPassword')}
            hint={t('errors.passwordTooShort')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <TextField
            label={t('userSettings.confirmPassword')}
            value={confirmation}
            onChangeText={setConfirmation}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
          />
          <Button label={t('reset.submit')} onPress={() => void submit()} busy={busy} disabled={password.length < 8 || confirmation.length < 8} />
        </>
      ) : (
        <>
          <TextField
            label={t('login.identifier')}
            value={identifier}
            onChangeText={setIdentifier}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
          />
          <Button label={t('reset.send')} onPress={() => void submit()} busy={busy} disabled={!identifier.trim()} />
        </>
      )}
    </AuthFrame>
  )
}
