// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The account's profile PIN, which a shared TV or phone asks for before it switches to this account, set and removed with the password

import { useRef, useState, type ComponentRef } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { t } from '../../../i18n'
import { removeProfilePin, setProfilePin } from '../../api/account'
import { showToast } from '../../feedback'
import { useSession } from '../../session'
import { space } from '../../theme'
import Button from '../Button'
import PinField from '../PinField'
import TextField from '../TextField'
import Txt from '../Txt'
import { PIN_MIN, profilePinFailureKey } from './accountRules'

type Problem = { field: 'pin' | 'password' | 'code'; key: string } | null

const FIELD_OF: Record<string, 'pin' | 'password' | 'code'> = {
  'profilePin.newPinHint': 'pin',
  'phone.accountWrongPassword': 'password',
  'errors.invalidAuthCode': 'code',
}

export default function ProfilePinForm({ pinSet, twoFactor, onChanged }: { pinSet: boolean; twoFactor: boolean; onChanged: () => Promise<void> }) {
  const { profilePinChanged } = useSession()
  const [pin, setPin] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<Problem>(null)
  const [busy, setBusy] = useState(false)
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null)

  const proofReady = password !== '' && (!twoFactor || code.length === 6)
  const totp = twoFactor ? code : null

  const run = async (work: () => Promise<{ profile_pin_set: boolean }>, doneKey: string, failedKey: string) => {
    setBusy(true)
    setProblem(null)
    try {
      const answer = await work()
      setPin('')
      setPassword('')
      setCode('')
      showToast(t(doneKey))
      await profilePinChanged(answer.profile_pin_set === true)
      await onChanged()
    } catch (error) {
      const key = profilePinFailureKey(error, failedKey)
      const field = FIELD_OF[key]
      if (field) setProblem({ field, key })
      else showToast(t(key), 'error')
    } finally {
      setBusy(false)
    }
  }

  const errorFor = (field: 'pin' | 'password' | 'code') => (problem?.field === field ? t(problem.key) : null)
  const edited = () => setProblem(null)

  return (
    <View style={styles.body}>
      <Txt variant="secondary">{t('profilePin.hint')}</Txt>
      <PinField
        label={t('common.newPin')}
        hint={t('profilePin.newPinHint')}
        value={pin}
        onChange={(digits) => {
          setPin(digits)
          edited()
        }}
        onSubmit={() => passwordField.current?.focus()}
        error={errorFor('pin')}
      />
      <TextField
        inputRef={passwordField}
        label={t('userSettings.currentPassword')}
        value={password}
        onChangeText={(value) => {
          setPassword(value)
          edited()
        }}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        error={errorFor('password')}
      />
      {twoFactor ? (
        <TextField
          label={t('login.authCode')}
          value={code}
          onChangeText={(value) => {
            setCode(value.replace(/\D/g, '').slice(0, 6))
            edited()
          }}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          error={errorFor('code')}
        />
      ) : null}
      <Button
        label={pinSet ? t('profilePin.change') : t('common.setPin')}
        busy={busy}
        disabled={pin.length < PIN_MIN || !proofReady}
        onPress={() => void run(() => setProfilePin(pin, password, totp), 'profilePin.saved', 'profilePin.saveFailed')}
      />
      {pinSet ? (
        <Button
          label={t('profilePin.remove')}
          kind="danger"
          busy={busy}
          disabled={!proofReady}
          onPress={() => void run(() => removeProfilePin(password, totp), 'profilePin.removed', 'profilePin.removeFailed')}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.lg },
})
