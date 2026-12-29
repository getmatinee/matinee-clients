// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// First page of a signed-out phone, where the server address is checked before the sign-in page opens

import { useEffect, useRef, useState } from 'react'
import { lastingAddress, type DiscoveredServer } from '../../discovery'
import { t } from '../../i18n'
import { lastServer, rememberServer, resolveServerAddress } from '../api/auth'
import type { RootScreenProps } from '../navigation'
import { useLocale } from '../useLocale'
import AuthFrame from '../components/browse/AuthFrame'
import Banner from '../components/browse/Banner'
import NearbyServers from '../components/browse/NearbyServers'
import { errorMessage } from '../components/browse/model'
import Button from '../components/Button'
import TextField from '../components/TextField'

export default function ConnectScreen({ navigation, route }: RootScreenProps<'Connect'>) {
  useLocale()
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const notice = route.params?.notice

  useEffect(() => {
    let active = true
    void lastServer().then((stored) => {
      if (active && stored) setAddress((typed) => typed || stored)
    })
    return () => {
      active = false
      pending.current?.abort()
    }
  }, [])

  const open = async (check: (signal: AbortSignal) => Promise<{ baseUrl: string; notice?: string }>) => {
    if (busy) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      const { baseUrl, notice: reachNotice } = await check(controller.signal)
      if (controller.signal.aborted) return
      setAddress(baseUrl)
      rememberServer(baseUrl)
      navigation.navigate('Login', { serverUrl: baseUrl, notice: reachNotice })
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err, t('connect.error')))
    } finally {
      if (pending.current === controller) setBusy(false)
    }
  }

  const submit = () => {
    if (address.trim()) void open(async (signal) => ({ baseUrl: await resolveServerAddress(address, signal) }))
  }

  // Phones leave the house, so a picked server is kept under its public address where it announces one that answers
  const pick = (server: DiscoveredServer) => void open(async (signal) => {
    const { baseUrl, reach } = await lastingAddress(server, resolveServerAddress, signal)
    if (reach === 'anywhere') return { baseUrl }
    return { baseUrl, notice: reach === 'home' ? t('phone.authNearbyHomeOnly') : t('phone.authNearbyPublicSilent', { address: server.publicUrl }) }
  })

  return (
    <AuthFrame title={t('connect.title')} back={false}>
      {error ? <Banner tone="danger" message={error} /> : notice ? <Banner tone="info" message={notice} /> : null}
      <NearbyServers disabled={busy} onPick={pick} />
      <TextField
        label={t('connect.serverUrl')}
        value={address}
        onChangeText={(value) => {
          setAddress(value)
          if (error) setError('')
        }}
        placeholder="https://matinee.example.com"
        keyboardType="url"
        textContentType="URL"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button label={t('connect.connect')} onPress={submit} busy={busy} disabled={!address.trim()} accessibilityLabel={busy ? t('connect.checking') : undefined} />
    </AuthFrame>
  )
}
