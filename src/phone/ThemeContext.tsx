// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Selected theme of the phone app, also used for system dialogs, keyboard and navigation bar

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Appearance, Platform } from 'react-native'
import PhoneSystem from '../../modules/phone-system'
import durable from '../durableStorage'
import { palettes, type Palette, type ThemeName } from './theme'

const THEME_KEY = 'matinee.phone.theme'

interface ThemeValue {
  name: ThemeName
  colors: Palette
  setTheme: (name: ThemeName) => void
}

const ThemeContext = createContext<ThemeValue>({ name: 'dark', colors: palettes.dark, setTheme: () => {} })

export function isThemeName(value: unknown): value is ThemeName {
  return value === 'dark' || value === 'light' || value === 'classic'
}

// Children render only once the stored palette is known, so a light theme never opens on a dark frame
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState<ThemeName | null>(null)
  const chosen = useRef(false)

  useEffect(() => {
    void durable.get(THEME_KEY).then((stored) => {
      if (!chosen.current) setName(isThemeName(stored) ? stored : 'dark')
    }).catch(() => {
      if (!chosen.current) setName('dark')
    })
  }, [])

  const setTheme = useCallback((next: ThemeName) => {
    chosen.current = true
    setName(next)
    void durable.set(THEME_KEY, next).catch(() => {})
  }, [])

  const scheme = name ? palettes[name].scheme : null
  useEffect(() => {
    if (!scheme) return
    Appearance.setColorScheme(scheme)
    if (Platform.OS === 'android') void PhoneSystem?.setNavigationBarStyle(scheme === 'dark').catch(() => {})
  }, [scheme])

  const value = useMemo<ThemeValue | null>(() => (name ? { name, colors: palettes[name], setTheme } : null), [name, setTheme])

  if (!value) return null
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

// The web's theme-dark band, dark ink over a picture in every palette while name keeps the account's theme
export function DarkBand({ children }: { children: ReactNode }) {
  const outer = useContext(ThemeContext)
  const value = useMemo(() => ({ ...outer, colors: palettes.dark }), [outer])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

// Sheets opened from inside a dark band draw in the account's palette again
export function AccountPalette({ children }: { children: ReactNode }) {
  const outer = useContext(ThemeContext)
  const value = useMemo(() => ({ ...outer, colors: palettes[outer.name] }), [outer])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext)
}

export function useColors(): Palette {
  return useContext(ThemeContext).colors
}
