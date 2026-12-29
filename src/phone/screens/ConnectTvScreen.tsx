// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Signs in the TV whose QR code the camera reads, as the account and on the server this phone uses

import { useEffect, useRef, useState } from 'react'
import { AppState, Linking, StyleSheet, View } from 'react-native'
import { t } from '../../i18n'
import { approvePairing } from '../api/auth'
import type { RootScreenProps } from '../navigation'
import { useSession } from '../session'
import { palettes, radius, space } from '../theme'
import { signInTv } from '../tvSignIn'
import { serverLabel } from '../components/account/accountRules'
import Banner from '../components/browse/Banner'
import Button from '../components/Button'
import QrScanner, { cameraAllowed, requestCamera } from '../components/QrScanner'
import Screen from '../components/Screen'
import { Loading } from '../components/StateView'
import Txt from '../components/Txt'

type Phase = 'asking' | 'denied' | 'scanning' | 'working' | 'failed' | 'done'

export default function ConnectTvScreen({ navigation }: RootScreenProps<'ConnectTv'>) {
  const { connection } = useSession()
  const [phase, setPhase] = useState<Phase>('asking')
  const [errorKey, setErrorKey] = useState('')
  const [device, setDevice] = useState('')
  const phaseRef = useRef(phase)
  phaseRef.current = phase

  // Only looks when the app comes back from the system settings, since the question itself sends the app away and back again
  useEffect(() => {
    let alive = true
    const settle = (answer: Promise<boolean>) => void answer.catch(() => false).then((granted) => {
      if (alive) setPhase(granted ? 'scanning' : 'denied')
    })
    settle(requestCamera())
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active' && phaseRef.current === 'denied') settle(cameraAllowed())
    })
    return () => {
      alive = false
      subscription.remove()
    }
  }, [])

  const scanned = async (text: string) => {
    if (phaseRef.current !== 'scanning' || !connection) return
    phaseRef.current = 'working'
    setPhase('working')
    setErrorKey('')
    const result = await signInTv(text, connection.baseUrl, approvePairing)
    setErrorKey(result.failure ?? '')
    if (result.failure === null) setDevice(result.device)
    setPhase(result.failure ? 'failed' : 'done')
  }

  const cameraFailed = () => {
    if (phaseRef.current !== 'scanning') return
    setErrorKey('pairing.cameraFailed')
    setPhase('failed')
  }

  const scanAgain = () => {
    setErrorKey('')
    setPhase('scanning')
  }

  return (
    <Screen title={t('pairing.title')}>
      <View style={styles.page}>
        {phase === 'done' ? (
          <>
            <Banner tone="success" message={device ? t('pairing.approvedNamed', { name: device }) : t('pairing.approved')} />
            <Button label={t('common.back')} kind="secondary" onPress={() => navigation.goBack()} />
          </>
        ) : phase === 'denied' ? (
          <>
            <Banner tone="danger" message={t('pairing.cameraDenied')} />
            <Button label={t('pairing.openSettings')} kind="secondary" onPress={() => void Linking.openSettings().catch(() => {})} />
          </>
        ) : (
          <>
            <Txt variant="secondary">{t('pairing.scanHint', { user: connection?.username ?? '', server: serverLabel(connection?.baseUrl) })}</Txt>
            {errorKey ? <Banner tone="danger" message={t(errorKey)} /> : null}
            <View style={styles.camera}>
              {phase === 'scanning' ? <QrScanner style={StyleSheet.absoluteFill} onScanned={(text) => void scanned(text)} onFailed={cameraFailed} /> : null}
              {phase === 'working' ? (
                <View style={styles.working}>
                  <Loading />
                  <Txt variant="secondary" style={styles.center}>{t('pairing.working')}</Txt>
                </View>
              ) : null}
            </View>
            {phase === 'failed' ? <Button label={t('pairing.scanAgain')} onPress={scanAgain} /> : null}
          </>
        )}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.lg, paddingTop: space.sm },
  camera: { aspectRatio: 1, borderRadius: radius.card, overflow: 'hidden', backgroundColor: palettes.dark.video, justifyContent: 'center' },
  working: { gap: space.md },
  center: { textAlign: 'center' },
})
