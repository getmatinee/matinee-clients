// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Self-registration in the web's steps, from the invite secret over the emailed PIN to the profile, which then signs the phone in

import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { StyleSheet, View, type TextInput } from 'react-native'
import { getLocale, t } from '../../i18n'
import {
  completeRegistration,
  getSignInStatus,
  startRegistration,
  validateRegistrationSecret,
  verifyRegistrationPin,
} from '../api/auth'
import type { RootScreenProps } from '../navigation'
import { useLocale } from '../useLocale'
import { useSession } from '../session'
import { radius, space } from '../theme'
import { useColors } from '../ThemeContext'
import AuthFrame from '../components/browse/AuthFrame'
import Banner from '../components/browse/Banner'
import { errorMessage } from '../components/browse/model'
import Button from '../components/Button'
import { Loading } from '../components/StateView'
import TextField from '../components/TextField'

type Step = 'secret' | 'email' | 'verify' | 'profile'

const stepHints: Record<Step, string> = {
  secret: 'register.step.secret',
  email: 'register.step.email',
  verify: 'register.step.verify',
  profile: 'register.step.profile',
}

export default function RegisterScreen({ navigation, route }: RootScreenProps<'Register'>) {
  useLocale()
  const { serverUrl } = route.params
  const colors = useColors()
  const session = useSession()
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [step, setStep] = useState<Step>('email')
  const [closed, setClosed] = useState(false)
  const [sessionId, setSessionId] = useState('')
  const [secret, setSecret] = useState('')
  const [email, setEmail] = useState('')
  const [pin, setPin] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)
  const lastNameRef = useRef<ComponentRef<typeof TextInput>>(null)
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null)

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    getSignInStatus(serverUrl, controller.signal)
      .then((status) => {
        if (!status.allowSelfRegistration || status.needsSetup) {
          setClosed(true)
          setError(t('errors.selfRegisterOff'))
        }
        const order: Step[] = status.requireRegistrationSecret ? ['secret', 'email', 'verify', 'profile'] : ['email', 'verify', 'profile']
        setSteps(order)
        setStep(order[0])
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setSteps(['email', 'verify', 'profile'])
        setError(errorMessage(err, t('register.error')))
      })
    return () => {
      mounted.current = false
      controller.abort()
    }
  }, [serverUrl])

  const run = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      if (mounted.current) setError(errorMessage(err, t('register.error')))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const submitSecret = () => run(async () => {
    setSessionId(await validateRegistrationSecret(serverUrl, secret))
    setStep('email')
  })

  const submitEmail = () => run(async () => {
    setSessionId(await startRegistration(serverUrl, { sessionId: sessionId || undefined, email: email.trim(), language: getLocale() }))
    setStep('verify')
  })

  const submitPin = () => run(async () => {
    await verifyRegistrationPin(serverUrl, sessionId, pin)
    setStep('profile')
  })

  const submitProfile = () => run(async () => {
    const connection = await completeRegistration(serverUrl, {
      sessionId,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      password,
      email: email.trim(),
    })
    await session.signedIn(connection)
  })

  const position = steps ? Math.max(0, steps.indexOf(step)) : 0
  const footer = closed ? <Button label={t('register.backToLogin')} kind="ghost" compact onPress={() => navigation.goBack()} /> : undefined

  if (!steps) {
    return (
      <AuthFrame title={t('register.title')}>
        <Loading />
      </AuthFrame>
    )
  }

  return (
    <AuthFrame title={t('register.title')} subtitle={closed ? undefined : t(stepHints[step])} footer={footer}>
      {closed ? null : (
        <View
          style={styles.dots}
          accessible
          accessibilityLabel={t('register.stepOf', { current: position + 1, total: steps.length })}
        >
          {steps.map((name, index) => (
            <View key={name} style={[styles.dot, { backgroundColor: index <= position ? colors.primary : colors.fill2 }]} />
          ))}
        </View>
      )}
      {error ? <Banner tone="danger" message={error} /> : null}
      {closed ? null : step === 'secret' ? (
        <>
          <TextField
            label={t('register.secret')}
            value={secret}
            onChangeText={setSecret}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={() => void submitSecret()}
          />
          <Button label={t('register.continue')} onPress={() => void submitSecret()} busy={busy} disabled={!secret} />
        </>
      ) : step === 'email' ? (
        <>
          <TextField
            label={t('common.email')}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="go"
            onSubmitEditing={() => void submitEmail()}
          />
          <Button label={t('register.sendVerification')} onPress={() => void submitEmail()} busy={busy} disabled={!email.trim()} />
        </>
      ) : step === 'verify' ? (
        <>
          <TextField
            label={t('common.pin')}
            hint={t('register.verifyHint')}
            value={pin}
            onChangeText={(value) => setPin(value.replace(/\D/g, ''))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={6}
            placeholder="000000"
            autoFocus
            returnKeyType="go"
            onSubmitEditing={() => void submitPin()}
          />
          <Button label={t('register.verify')} onPress={() => void submitPin()} busy={busy} disabled={pin.length < 6} />
        </>
      ) : (
        <>
          <TextField
            label={t('userSettings.firstName')}
            value={firstName}
            onChangeText={setFirstName}
            autoComplete="given-name"
            textContentType="givenName"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => lastNameRef.current?.focus()}
          />
          <TextField
            inputRef={lastNameRef}
            label={t('userSettings.lastName')}
            value={lastName}
            onChangeText={setLastName}
            autoComplete="family-name"
            textContentType="familyName"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <TextField
            inputRef={passwordRef}
            label={t('userSettings.newPassword')}
            hint={t('errors.passwordTooShort')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={() => void submitProfile()}
          />
          <Button
            label={t('register.complete')}
            onPress={() => void submitProfile()}
            busy={busy}
            disabled={!firstName.trim() || !lastName.trim() || password.length < 8}
          />
        </>
      )}
    </AuthFrame>
  )
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', justifyContent: 'center', gap: space.xs },
  dot: { width: 24, height: 6, borderRadius: radius.pill },
})
