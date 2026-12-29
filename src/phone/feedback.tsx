// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Toasts and confirm dialogs. The audio provider imports this file, so it must not import the music player

import { useEffect, useState, useSyncExternalStore } from 'react'
import { AccessibilityInfo, Alert, Platform } from 'react-native'
import { t } from '../i18n'
import { space } from './theme'

export type Toast = { message: string; kind: 'info' | 'error' }

// What sits at the foot of the page in front, the tab bar with the music bar above it, or nothing
export type FootChrome = 'tabs' | 'bare'

// Height of the bottom tab bar above the home indicator, as react-navigation lays it out in portrait
const TAB_BAR_HEIGHT = 49

export function toastBottom({ chrome, inset, keyboard, miniPlayer }: { chrome: FootChrome; inset: number; keyboard: number; miniPlayer: number }): number {
  const foot = chrome === 'tabs' ? TAB_BAR_HEIGHT + miniPlayer : 0
  return Math.max(inset + foot, keyboard) + space.sm
}

// The route in front of the root stack decides, and before the first state the tabs are in front
export function footChromeOf(rootRoute: string | undefined): FootChrome {
  return !rootRoute || rootRoute === 'Tabs' ? 'tabs' : 'bare'
}

let foot: FootChrome = 'tabs'
const footListeners = new Set<() => void>()

export function setFootChrome(next: FootChrome): void {
  if (next === foot) return
  foot = next
  footListeners.forEach((listener) => listener())
}

function subscribeFoot(listener: () => void): () => void {
  footListeners.add(listener)
  return () => {
    footListeners.delete(listener)
  }
}

export function useFootChrome(): FootChrome {
  return useSyncExternalStore(subscribeFoot, () => foot)
}

let current: Toast | null = null
let expiry: ReturnType<typeof setTimeout> | null = null
let hostCount = 0
const hosts: number[] = []
const subscribers = new Set<() => void>()

function emit(): void {
  subscribers.forEach((subscriber) => subscriber())
}

function subscribe(subscriber: () => void): () => void {
  subscribers.add(subscriber)
  return () => {
    subscribers.delete(subscriber)
  }
}

export function showToast(message: string, kind: Toast['kind'] = 'info'): void {
  if (expiry) clearTimeout(expiry)
  current = { message, kind }
  expiry = setTimeout(() => {
    current = null
    expiry = null
    emit()
  }, kind === 'error' ? 5000 : 3000)
  emit()
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message)
}

// Only the host mounted last shows the toast. That is the one inside an open sheet, whose Modal covers every host mounted before it
export function useShownToast(): Toast | null {
  const [id] = useState(() => ++hostCount)
  useEffect(() => {
    hosts.push(id)
    emit()
    return () => {
      hosts.splice(hosts.indexOf(id), 1)
      emit()
    }
  }, [id])
  return useSyncExternalStore(subscribe, () => (hosts[hosts.length - 1] === id ? current : null))
}

// Resolves true only on the confirm button. Back, a tap outside on Android and cancel all resolve false
export function confirm({ title, message, confirmLabel, destructive = false }: { title: string; message?: string; confirmLabel: string; destructive?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) })
  })
}
