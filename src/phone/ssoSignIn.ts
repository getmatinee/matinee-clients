// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sign-in through a redirect provider, which runs in the browser and returns to the app over matinee://sso

import AsyncStorage from '@react-native-async-storage/async-storage'
import { Linking } from 'react-native'
import PhoneSystem from '../../modules/phone-system'

const STARTED_KEY = 'matinee.phone.providerSignIn'

export interface ProviderReturn {
  ticket: string
  verifier: string
}

// Null for every link that is not the return of a provider sign-in
export function ticketFromLink(url: string): string | null {
  const match = /^matinee:\/\/sso\/?\?(.*)$/i.exec(url)
  if (!match) return null
  return new URLSearchParams(match[1]).get('ticket') || null
}

export function providerStartUrl(startUrl: string, challenge: string): string {
  return `${startUrl}${startUrl.includes('?') ? '&' : '?'}app_challenge=${encodeURIComponent(challenge)}`
}

// Opens the provider in the browser and reports the ticket once. The returned function stops listening
export async function startProviderSignIn(startUrl: string, onReturn: (result: ProviderReturn) => void): Promise<() => void> {
  if (!PhoneSystem) throw new Error('No native module for the sign-in secret')
  const { verifier, challenge } = await PhoneSystem.signInSecret()
  const stop = () => {
    subscription.remove()
    void AsyncStorage.removeItem(STARTED_KEY).catch(() => {})
  }
  const subscription = Linking.addEventListener('url', ({ url }) => {
    const ticket = ticketFromLink(url)
    if (!ticket) return
    stop()
    onReturn({ ticket, verifier })
  })
  try {
    await AsyncStorage.setItem(STARTED_KEY, '1').catch(() => {})
    await Linking.openURL(providerStartUrl(startUrl, challenge))
  } catch (error) {
    stop()
    throw error
  }
  return stop
}

// True once when the app was closed behind the browser, since the secret for the ticket is gone then
export async function providerSignInLost(launchUrl: string | null | undefined): Promise<boolean> {
  if (!launchUrl || !ticketFromLink(launchUrl)) return false
  const started = await AsyncStorage.getItem(STARTED_KEY).catch(() => null)
  await AsyncStorage.removeItem(STARTED_KEY).catch(() => {})
  return started !== null
}
