// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sets up two-factor sign-in from a QR code and a first code, or turns it off with the password

import { useState } from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import QRCode from '../../../components/QRCode'
import { disableTotp, setupTotp, verifyTotp, type TotpSetup } from '../../api/account'
import { showToast } from '../../feedback'
import { space } from '../../theme'
import Button from '../Button'
import TextField from '../TextField'
import Txt from '../Txt'
import { failureText } from './accountRules'

const QR_SIZE = 200

export default function TwoFactorForm({ enabled, onChanged }: { enabled: boolean; onChanged: () => Promise<void> }) {
  const [setup, setSetup] = useState<TotpSetup | null>(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (work: () => Promise<void>, fallbackKey: string) => {
    setBusy(true)
    try {
      await work()
    } catch (error) {
      showToast(failureText(error, t(fallbackKey)), 'error')
    } finally {
      setBusy(false)
    }
  }

  const start = () => run(async () => {
    setSetup(await setupTotp())
  }, 'userSettings.twoFactorSetupFailed')

  const confirmCode = () => run(async () => {
    await verifyTotp(code.trim())
    setSetup(null)
    setCode('')
    await onChanged()
    showToast(t('userSettings.twoFactorEnabledToast'))
  }, 'userSettings.twoFactorInvalidCode')

  // The authenticator usually lives on this same phone, where a QR code cannot be scanned
  const openAuthenticator = (url: string) => {
    Linking.openURL(url).catch(() => showToast(t('phone.accountNoAuthenticator'), 'error'))
  }

  const disable = () => run(async () => {
    await disableTotp(password)
    setPassword('')
    await onChanged()
    showToast(t('userSettings.twoFactorDisabledToast'))
  }, 'userSettings.twoFactorDisableFailed')

  return (
    <View style={styles.body}>
      <Txt variant="secondary">{t('userSettings.twoFactorHint')}</Txt>
      {!enabled && !setup ? (
        <Button label={t('common.setUp')} busy={busy} onPress={() => void start()} />
      ) : null}
      {!enabled && setup ? (
        <>
          <Txt variant="secondary">{t('userSettings.twoFactorScanHint')}</Txt>
          {setup.otpauth_url ? (
            <>
              <Button label={t('phone.accountOpenAuthenticator')} icon="external-link" kind="secondary" onPress={() => openAuthenticator(setup.otpauth_url)} />
              <View style={styles.qr}>
                <QRCode value={setup.otpauth_url} size={QR_SIZE} />
              </View>
            </>
          ) : null}
          <Txt variant="caption">{t('userSettings.twoFactorManualKey')}</Txt>
          <Txt variant="body" selectable tabular>{setup.secret}</Txt>
          <TextField
            label={t('login.authCode')}
            value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={6}
            onSubmitEditing={() => void confirmCode()}
          />
          <View style={styles.actions}>
            <Button
              label={t('common.cancel')}
              kind="secondary"
              onPress={() => {
                setSetup(null)
                setCode('')
              }}
              style={styles.flex}
            />
            <Button label={t('common.confirm')} busy={busy} disabled={code.trim().length < 6} onPress={() => void confirmCode()} style={styles.flex} />
          </View>
        </>
      ) : null}
      {enabled ? (
        <>
          <TextField
            label={t('userSettings.currentPassword')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
          />
          <Button label={t('common.turnOff')} kind="danger" busy={busy} disabled={!password} onPress={() => void disable()} />
        </>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.lg },
  qr: { alignSelf: 'center' },
  actions: { flexDirection: 'row', gap: space.md },
  flex: { flex: 1 },
})
