// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Signs the TV in with the remote on the left and through a setup page for the phone on the right, and opens a curtain once it is in

import { useEffect, useRef, useState } from 'react'
import { AppState, Image, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import SetupServer from '../../modules/setup-server'
import { connect, pollDevicePairing, resolveServer, startDevicePairing, type Connection, type KidsModeUnlock } from '../api'
import { browseServers, type DiscoveredServer, type DiscoverySource } from '../discovery'
import { serverAddress } from '../serverCheck'
import { setupPage } from '../setupPage'
import { createSetupSession } from '../setupSession'
import { colors, gradients, motion, radius, space } from '../theme'
import { dp } from '../scale'
import { getLanguageTag, t } from '../i18n'
import FocusButton from '../components/FocusButton'
import FocusGuide from '../components/FocusGuide'
import FocusInput from '../components/FocusInput'
import FocusPressable from '../components/FocusPressable'
import NearbyServers from '../components/NearbyServers'
import { useFocusPulse } from '../hooks/useFocusPulse'
import { Fade, Slide } from '../components/motion'
import PinDialog, { pinErrorText } from '../components/PinDialog'
import QRCode from '../components/QRCode'
import Txt from '../components/Txt'

const CURTAIN = require('../../assets/tv/curtain.jpg')

// Answers the page is still waiting for get this long to go out before the setup page stops
const ANSWER_GRACE_MS = 1500

type PhoneSetup = { url: string } | 'off' | null

function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal.addEventListener('abort', finish, { once: true })
  })
}

// onConnected loads the app behind the intro and onEnter shows it. Tests pass their own discovery
export default function ConnectScreen({
  notice,
  onConnected,
  onEnter,
  adding,
  discovery,
}: {
  notice?: string
  onConnected?: () => void | Promise<void>
  onEnter?: () => void
  adding?: { server: string; onAdded: (connection: Connection) => void }
  discovery?: DiscoverySource
}) {
  const [serverUrl, setServerUrl] = useState(adding?.server ?? '')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [needsTotp, setNeedsTotp] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [kidsUnlock, setKidsUnlock] = useState<KidsModeUnlock | null>(null)
  const [pinError, setPinError] = useState('')
  const [opening, setOpening] = useState(false)
  const [servers, setServers] = useState<DiscoveredServer[]>([])
  const [phone, setPhone] = useState<PhoneSetup>(null)
  useEffect(() => browseServers(setServers, discovery), [discovery])
  const [otherServer, setOtherServer] = useState(false)
  const [touched, setTouched] = useState(false)
  const listed = servers.length > 0 && !adding && !needsTotp
  const asksAddress = !listed || otherServer
  // One server on the network needs no choice, so the remote starts at the username
  const only = servers.length === 1 ? servers[0]?.baseUrl : undefined
  useEffect(() => {
    if (only && !adding) setServerUrl((current) => current || only)
  }, [only, adding])
  const shownNotice = notice && error === '' ? notice : ''
  const [focusUser, pulseUser] = useFocusPulse()
  const [focusSubmit, pulseSubmit] = useFocusPulse()
  const requestRef = useRef<AbortController | null>(null)
  const kidsUnlockRef = useRef<KidsModeUnlock | null>(null)
  const callbacksRef = useRef({ onConnected, onEnter, onAdded: adding?.onAdded })
  callbacksRef.current = { onConnected, onEnter, onAdded: adding?.onAdded }
  const openedRef = useRef<(() => void) | null>(null)
  const serversRef = useRef(servers)
  serversRef.current = servers
  const stopPhoneRef = useRef(() => {})
  const handlersRef = useRef<{ enter: (connection: Connection) => void; askPin: (unlock: KidsModeUnlock) => void }>({ enter: () => {}, askPin: () => {} })
  const [session] = useState(() => createSetupSession({
    fixedServer: adding?.server,
    servers: () => serversRef.current.map((server) => ({ name: server.name, address: server.baseUrl, label: server.address })),
    resolve: resolveServer,
    startPairing: startDevicePairing,
    pollPairing: (pairing, signal) => pollDevicePairing(pairing, signal, adding == null),
    signIn: (baseUrl, user, pass, totp, signal) => connect(baseUrl, user, pass, { totpCode: totp, signal, activate: adding == null }),
    pinPending: () => kidsUnlockRef.current !== null,
    fail: setError,
    enter: (connection) => handlersRef.current.enter(connection),
    askPin: (unlock) => handlersRef.current.askPin(unlock),
    busy: setBusy,
    text: (key) => t(key),
    wait: waitFor,
    now: () => Date.now(),
  }))
  useEffect(() => session.serversChanged(), [session, servers])

  // The page is reachable only while this screen is in the foreground, and every start gets a new address
  useEffect(() => {
    const server = SetupServer
    if (!server) {
      setPhone('off')
      const subscription = AppState.addEventListener('change', (next) => {
        if (next === 'background') session.reset()
      })
      return () => {
        subscription.remove()
        session.close()
      }
    }
    let alive = true
    let running = false
    let finished = false
    let queue = Promise.resolve()
    const answering = new Set<Promise<void>>()
    const subscription = server.addListener('onRequest', ({ id, body }) => {
      const reply = session.handle(body)
        .then((answer) => server.respond(id, answer.status, JSON.stringify(answer.body)))
        .catch(() => {})
      answering.add(reply)
      void reply.finally(() => answering.delete(reply))
    })
    const run = (step: () => Promise<void>) => {
      queue = queue.then(step).catch(() => {})
    }
    const start = () => run(async () => {
      if (!alive || running || finished) return
      try {
        const { url } = await server.start({ page: setupPage(getLanguageTag(), t) })
        running = true
        if (alive) setPhone({ url })
      } catch {
        if (alive) setPhone('off')
      }
    })
    const stop = () => run(async () => {
      if (!running) return
      running = false
      if (alive) setPhone(null)
      await Promise.race([Promise.allSettled([...answering]), new Promise((resolve) => setTimeout(resolve, ANSWER_GRACE_MS))])
      await server.stop()
    })
    stopPhoneRef.current = () => {
      finished = true
      stop()
    }
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') start()
      if (next === 'background') {
        session.reset()
        stop()
      }
    })
    if (AppState.currentState !== 'background') start()
    return () => {
      alive = false
      appState.remove()
      session.close()
      subscription.remove()
      stop()
    }
  }, [session])

  // The login session behind the PIN step stays open on the server until it is cancelled
  const closeKidsUnlock = () => {
    kidsUnlockRef.current?.cancel()
    kidsUnlockRef.current = null
    setKidsUnlock(null)
    setPinError('')
    session.pinClosed()
  }

  const changeAccount = (update: () => void) => {
    setTouched(true)
    closeKidsUnlock()
    setNeedsTotp(false)
    setTotpCode('')
    update()
  }

  const changeServer = (value: string) => {
    session.reset()
    setError('')
    changeAccount(() => setServerUrl(value))
  }

  // The field stays once somebody types an address, also when a server shows up in the network meanwhile
  const typeServer = (value: string) => {
    setOtherServer(true)
    changeServer(value)
  }

  // Picking a server moves on to the username, since the remote signs in with a password
  const pickServer = (server: DiscoveredServer) => {
    setOtherServer(false)
    changeServer(server.baseUrl)
    pulseUser()
  }

  // Failed preparation closes the curtain again and leaves the error with the caller and the phone page
  const enter = async (connection: Connection) => {
    session.finish()
    const { onAdded } = callbacksRef.current
    if (onAdded) {
      stopPhoneRef.current()
      onAdded(connection)
      return
    }
    const opened = new Promise<void>((resolve) => {
      openedRef.current = resolve
    })
    setOpening(true)
    try {
      await Promise.all([callbacksRef.current.onConnected?.(), opened])
    } catch (err) {
      setOpening(false)
      session.reopen((err as Error)?.message || t('tv.connectFailed'))
      throw err
    }
    stopPhoneRef.current()
    callbacksRef.current.onEnter?.()
  }

  handlersRef.current = {
    enter: (connection) => {
      void enter(connection).catch((err) => setError((err as Error)?.message || t('tv.connectFailed')))
    },
    askPin: (unlock) => {
      kidsUnlockRef.current?.cancel()
      kidsUnlockRef.current = unlock
      setPinError('')
      setKidsUnlock(unlock)
    },
  }

  const runConnect = async (url: string, user: string, pass: string, totp?: string) => {
    if (!session.begin()) return
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setError('')
    try {
      const result = await connect(url, user, pass, { totpCode: totp, signal: controller.signal, activate: !adding })
      if (controller.signal.aborted) {
        if ('kidsPinRequired' in result) result.cancel()
        return
      }
      if ('twoFactorRequired' in result) {
        setNeedsTotp(true)
        return
      }
      if ('kidsPinRequired' in result) {
        kidsUnlockRef.current = result
        setPinError('')
        setKidsUnlock(result)
        return
      }
      await enter(result)
    } catch (err: any) {
      if (!controller.signal.aborted) setError(err?.message || t('tv.connectFailed'))
    } finally {
      session.end()
    }
  }

  const submit = () => void runConnect(serverUrl, username, password, needsTotp ? totpCode : undefined)

  const submitKidsPin = async (pin: string) => {
    const unlock = kidsUnlockRef.current
    if (!unlock || !session.begin()) return
    setPinError('')
    try {
      const connection = await unlock.unlock(pin)
      if (kidsUnlockRef.current === unlock) {
        kidsUnlockRef.current = null
        setKidsUnlock(null)
      }
      await enter(connection)
    } catch (err) {
      if (kidsUnlockRef.current === unlock) setPinError(pinErrorText(err))
      else setError((err as Error)?.message || t('tv.connectFailed'))
    } finally {
      session.end()
    }
  }

  useEffect(() => () => {
    requestRef.current?.abort()
    kidsUnlockRef.current?.cancel()
    kidsUnlockRef.current = null
  }, [])

  const label = (key: string) => (
    <Txt variant="label" style={styles.label}>
      {t(key)}
    </Txt>
  )

  return (
    <View style={styles.root}>
      <Curtain opening={opening} onOpened={() => openedRef.current?.()} />
      <Fade visible={!opening} duration={motion.focus} style={StyleSheet.absoluteFill}>
        <ScrollView style={styles.root} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <FocusGuide autoFocus focusable={!kidsUnlock && !opening} style={styles.card}>
            <View style={styles.phone}>
              <Image source={require('../../assets/wordmark.png')} style={styles.wordmark} accessibilityLabel="Matinee" />
              <Txt variant="title" style={styles.phoneTitle}>{t('tv.connectQrTitle')}</Txt>
              {phone === 'off' ? (
                <Txt variant="secondary">{t('tv.connectNoLocalNetwork')}</Txt>
              ) : (
                <>
                  <View style={styles.code}>{phone ? <QRCode value={phone.url} size={dp(184)} /> : null}</View>
                  <Txt variant="secondary">{t('tv.connectQrInstruction')}</Txt>
                  {phone ? (
                    <Txt variant="caption">
                      {t('tv.connectQrFallback')} <Txt variant="caption" color="text">{phone.url}</Txt>
                    </Txt>
                  ) : null}
                </>
              )}
            </View>

            <View style={styles.form}>
              <Txt variant="section">{t(adding ? 'phone.shellAddProfile' : 'connect.signInHere')}</Txt>
              {shownNotice ? <Txt variant="caption" color="error">{shownNotice}</Txt> : null}
              {listed && (
                <View>
                  <NearbyServers servers={servers} picked={serverAddress(serverUrl)} takeFocus={!asksAddress && serverUrl === ''} disabled={busy || opening} onPick={pickServer} />
                  {!otherServer && (
                    <FocusPressable ring={false} onPress={() => setOtherServer(true)} style={styles.link} focusedStyle={styles.linkFocused}>
                      <Txt variant="caption" weight="medium" color="primaryLight">{t('tv.setupOtherServer')}</Txt>
                    </FocusPressable>
                  )}
                </View>
              )}
              {asksAddress && (
                <View>
                  {label('common.server')}
                  <FocusInput value={serverUrl} onChangeText={typeServer} autoCapitalize="none" autoCorrect={false} keyboardType="url" hasTVPreferredFocus={!adding} accessibilityLabel={t('common.server')} />
                </View>
              )}
              <View>
                {label('login.identifier')}
                <FocusInput
                  value={username}
                  onChangeText={(value) => changeAccount(() => setUsername(value))}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel={t('login.identifier')}
                  hasTVPreferredFocus={focusUser || adding != null || (!asksAddress && serverUrl !== '' && !touched)}
                />
              </View>
              <View>
                {label('common.password')}
                <FocusInput value={password} onChangeText={(value) => { setTouched(true); setPassword(value) }} secureTextEntry accessibilityLabel={t('common.password')} />
              </View>
              {needsTotp && (
                <View>
                  {label('login.authCode')}
                  <FocusInput value={totpCode} onChangeText={setTotpCode} keyboardType="number-pad" accessibilityLabel={t('login.authCode')} />
                </View>
              )}
              {error !== '' ? <Txt variant="caption" color="error">{error}</Txt> : null}
              <FocusButton label={busy ? t('tv.connectConnecting') : t('login.submit')} onPress={submit} primary block disabled={busy} hasTVPreferredFocus={focusSubmit} style={styles.submit} />
            </View>
          </FocusGuide>
        </ScrollView>
      </Fade>
      {kidsUnlock && (
        <PinDialog message={t('tv.kidsModeOn')} busy={busy} error={pinError} onSubmit={(pin) => void submitKidsPin(pin)} onClose={() => { closeKidsUnlock(); pulseSubmit() }} />
      )}
    </View>
  )
}

// The curtain photo in two halves that slide apart
function Curtain({ opening, onOpened }: { opening: boolean; onOpened: () => void }) {
  const { width, height } = useWindowDimensions()
  const half = Math.ceil(width / 2)
  const arrivedRef = useRef(0)
  useEffect(() => {
    arrivedRef.current = 0
  }, [opening])
  const arrive = () => {
    arrivedRef.current += 1
    if (arrivedRef.current === 2) onOpened()
  }
  const photo = { width, height }
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Slide active={opening} to={-half} onDone={arrive} style={[styles.half, { left: 0, width: half }]}>
        <Image source={CURTAIN} style={[styles.photoLeft, photo]} resizeMode="cover" />
        <LinearGradient colors={gradients.curtain} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
      </Slide>
      <Slide active={opening} to={half} onDone={arrive} style={[styles.half, { right: 0, width: half }]}>
        <Image source={CURTAIN} style={[styles.photoRight, photo]} resizeMode="cover" />
        <LinearGradient colors={gradients.curtain} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
      </Slide>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: space.xl },
  card: { width: dp(864), flexDirection: 'row', alignItems: 'center', gap: dp(72) },
  phone: { flex: 1, gap: space.md },
  phoneTitle: { marginTop: space.md },
  code: { width: dp(208), height: dp(208), padding: dp(12), borderRadius: radius.md, backgroundColor: '#ffffff' },
  form: { width: dp(400), gap: space.md, padding: space.xl, borderRadius: radius.lg, backgroundColor: colors.panel, borderWidth: dp(1), borderColor: colors.border },
  wordmark: { width: dp(133), height: dp(42) },
  label: { marginBottom: space.xs },
  link: { alignSelf: 'flex-start', marginTop: space.xs, marginLeft: -space.sm, paddingHorizontal: space.sm, paddingVertical: dp(2), borderRadius: radius.sm },
  linkFocused: { backgroundColor: colors.surfaceRaised },
  submit: { marginTop: space.xs },
  half: { position: 'absolute', top: 0, bottom: 0, overflow: 'hidden' },
  photoLeft: { position: 'absolute', top: 0, left: 0 },
  photoRight: { position: 'absolute', top: 0, right: 0 },
})
