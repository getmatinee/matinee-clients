// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sign-in with username or email and password, the second factor when the account asks, and the first admin on a fresh server

import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { StyleSheet, View, type TextInput } from 'react-native'
import { connect, connectWithTicket, type Connection, type KidsModeUnlock } from '../../api'
import { t } from '../../i18n'
import { createAdmin, getSignInStatus, type RedirectProvider, type SignInStatus } from '../api/auth'
import type { RootScreenProps } from '../navigation'
import { useLocale } from '../useLocale'
import { useSession } from '../session'
import { startProviderSignIn, type ProviderReturn } from '../ssoSignIn'
import { space } from '../theme'
import AuthFrame from '../components/browse/AuthFrame'
import Banner from '../components/browse/Banner'
import { errorMessage } from '../components/browse/model'
import Button from '../components/Button'
import ListRow from '../components/ListRow'
import TextField from '../components/TextField'
import Txt from '../components/Txt'

export default function LoginScreen({ navigation, route }: RootScreenProps<'Login'>) {
  useLocale()
  const { serverUrl, addProfile = false, notice } = route.params
  const session = useSession()
  const [status, setStatus] = useState<SignInStatus | null>(null)
  const [identifier, setIdentifier] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [needsCode, setNeedsCode] = useState(false)
  const [local, setLocal] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [kids, setKids] = useState<KidsModeUnlock | null>(null)
  const [pin, setPin] = useState('')
  const [ticket, setTicket] = useState<ProviderReturn | null>(null)
  const pending = useRef<AbortController | null>(null)
  const stopProvider = useRef<(() => void) | null>(null)
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null)
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null)

  useEffect(() => {
    const controller = new AbortController()
    getSignInStatus(serverUrl, controller.signal).then(setStatus).catch(() => {})
    return () => {
      controller.abort()
      pending.current?.abort()
      stopProvider.current?.()
    }
  }, [serverUrl])

  useEffect(() => () => kids?.cancel(), [kids])

  // An added profile is only saved, and the profile page then asks the server whether this device may switch to it
  const finishSignIn = async (connection: Connection) => {
    if (!addProfile) {
      await session.signedIn(connection)
      return
    }
    const saved = await session.profileAdded(connection)
    navigation.navigate('Profiles', { pending: saved?.key })
  }

  const setup = status?.needsSetup === true
  const directory = !setup && Boolean(status?.passwordProvider) && !local

  const submit = async () => {
    if (busy || !identifier.trim() || !password) return
    if (setup && !email.trim()) {
      setError(t('login.emailRequired'))
      return
    }
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      let connection: Connection
      if (setup) {
        connection = await createAdmin(serverUrl, { username: identifier.trim(), email: email.trim(), password })
      } else {
        const result = await connect(serverUrl, identifier.trim(), password, {
          totpCode: needsCode ? code.trim() : undefined,
          local,
          signal: controller.signal,
          activate: !addProfile,
        })
        if (controller.signal.aborted) return
        if ('twoFactorRequired' in result) {
          setNeedsCode(true)
          return
        }
        if ('kidsPinRequired' in result) {
          setKids(result)
          return
        }
        connection = result
      }
      if (controller.signal.aborted) return
      await finishSignIn(connection)
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err, t('tv.errLoginFailed')))
    } finally {
      if (pending.current === controller) setBusy(false)
    }
  }

  const redeem = async (result: ProviderReturn, totpCode?: string) => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setTicket(result)
    setBusy(true)
    setError('')
    try {
      const answer = await connectWithTicket(serverUrl, result.ticket, result.verifier, { totpCode, signal: controller.signal, activate: !addProfile })
      if (controller.signal.aborted) return
      if ('twoFactorRequired' in answer) {
        setNeedsCode(true)
        return
      }
      setTicket(null)
      if ('kidsPinRequired' in answer) {
        setKids(answer)
        return
      }
      await finishSignIn(answer)
    } catch (err) {
      if (controller.signal.aborted) return
      setTicket(null)
      setNeedsCode(false)
      setCode('')
      setError(errorMessage(err, t('tv.errLoginFailed')))
    } finally {
      if (pending.current === controller) setBusy(false)
    }
  }

  const openProvider = async (provider: RedirectProvider) => {
    stopProvider.current?.()
    setError('')
    try {
      stopProvider.current = await startProviderSignIn(provider.startUrl, (result) => void redeem(result))
    } catch {
      setError(t('phone.authBrowserFailed'))
    }
  }

  const leaveTicket = () => {
    pending.current?.abort()
    setTicket(null)
    setNeedsCode(false)
    setCode('')
    setError('')
    setBusy(false)
  }

  const unlockKids = async () => {
    if (!kids || busy || !pin.trim()) return
    setBusy(true)
    setError('')
    try {
      const connection = await kids.unlock(pin.trim())
      setKids(null)
      await finishSignIn(connection)
    } catch (err) {
      const code = (err as { code?: string } | null)?.code
      setPin('')
      setError(code === 'kids.wrongPin' ? t('kids.wrongPin') : code === 'errors.tooManyAttempts' ? t('kids.tooManyAttempts') : errorMessage(err, t('tv.errLoginFailed')))
    } finally {
      setBusy(false)
    }
  }

  const footer = !addProfile && !setup && status?.allowSelfRegistration ? (
    <View style={styles.inline}>
      <Txt variant="secondary">{t('login.noAccountPrompt')}</Txt>
      <Button label={t('login.registerLink')} kind="ghost" compact onPress={() => navigation.navigate('Register', { serverUrl })} />
    </View>
  ) : undefined

  return (
    <AuthFrame
      title={setup ? t('login.createAdminTitle') : t('login.title')}
      subtitle={setup ? t('login.setupSubtitle', { name: 'Matinee' }) : undefined}
      server={{ url: serverUrl, onChange: addProfile ? undefined : () => navigation.popTo('Connect') }}
      back={addProfile}
      footer={footer}
    >
      {error ? <Banner tone="danger" message={error} /> : notice ? <Banner tone="info" message={notice} /> : null}
      {kids ? (
        <>
          <Txt variant="secondary">{t('phone.authKidsModeOn')}</Txt>
          <TextField
            label={t('common.pin')}
            value={pin}
            onChangeText={(value) => setPin(value.replace(/\D/g, ''))}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            autoFocus
            returnKeyType="go"
            onSubmitEditing={() => void unlockKids()}
          />
          <Button label={t('kids.exitMode')} onPress={() => void unlockKids()} busy={busy} disabled={pin.trim().length < 4} />
          <Button
            label={t('common.cancel')}
            kind="ghost"
            compact
            onPress={() => {
              kids.cancel()
              setKids(null)
              setPin('')
              setError('')
            }}
          />
        </>
      ) : null}
      {ticket && !kids ? (
        <>
          {needsCode ? (
            <TextField
              label={t('login.authCode')}
              hint={t('login.authCodeHint')}
              value={code}
              onChangeText={(value) => setCode(value.replace(/\D/g, ''))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={8}
              placeholder="123456"
              autoFocus
              returnKeyType="go"
              onSubmitEditing={() => void redeem(ticket, code.trim())}
            />
          ) : null}
          <Button
            label={t('login.submit')}
            onPress={() => void redeem(ticket, code.trim())}
            busy={busy}
            disabled={!needsCode || !code.trim()}
            accessibilityLabel={busy ? t('login.pleaseWait') : undefined}
          />
          <Button label={t('common.cancel')} kind="ghost" compact onPress={leaveTicket} />
        </>
      ) : null}
      {kids || ticket ? null : (<>
      <TextField
        label={setup || directory ? t('common.username') : t('login.identifier')}
        value={identifier}
        onChangeText={setIdentifier}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => (setup ? emailRef : passwordRef).current?.focus()}
      />
      {setup ? (
        <TextField
          inputRef={emailRef}
          label={t('common.email')}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
      ) : null}
      <TextField
        inputRef={passwordRef}
        label={t('common.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={setup ? 'new-password' : 'current-password'}
        textContentType={setup ? 'newPassword' : 'password'}
        returnKeyType={needsCode ? 'next' : 'go'}
        onSubmitEditing={() => void submit()}
      />
      {!setup && status?.passwordProvider ? (
        <ListRow
          title={t('login.localAccount')}
          subtitle={t('phone.authLocalAccountHint', { name: status.passwordProvider })}
          toggle={{ value: local, onChange: setLocal }}
        />
      ) : null}
      {needsCode ? (
        <TextField
          label={t('login.authCode')}
          hint={t('login.authCodeHint')}
          value={code}
          onChangeText={(value) => setCode(value.replace(/\D/g, ''))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={8}
          placeholder="123456"
          autoFocus
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
      ) : null}
      <Button
        label={setup ? t('login.createAdmin') : t('login.submit')}
        onPress={() => void submit()}
        busy={busy}
        disabled={!identifier.trim() || !password || (needsCode && !code.trim())}
        accessibilityLabel={busy ? t('login.pleaseWait') : undefined}
      />
      {!setup && status?.passwordResetAvailable ? (
        <Button label={t('login.forgotPassword')} kind="ghost" compact style={styles.end} onPress={() => navigation.navigate('ResetPassword', { serverUrl })} />
      ) : null}
      {!setup && status && status.redirectProviders.length > 0 ? (
        <>
          <Txt variant="caption" style={styles.center}>{t('login.or')}</Txt>
          {status.redirectProviders.map((provider) => (
            <Button key={provider.startUrl} label={t('login.ssoWith', { name: provider.name })} kind="secondary" disabled={busy} onPress={() => void openProvider(provider)} />
          ))}
        </>
      ) : null}
      </>)}
    </AuthFrame>
  )
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
  center: { textAlign: 'center' },
  end: { alignSelf: 'flex-end', marginTop: -space.sm },
})
