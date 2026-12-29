// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What this TV, phone or tablet says about itself, in the shape every Matinee client reports

export interface DeviceIdentity {
  name: string
  form_factor: string
  platform: string
  model: string
  os_version: string
  app_version: string
}

export type DeviceForm = 'tv' | 'phone' | 'tablet'

// Platforms as the server's own user agent table names them, so a device reads the same before and after it registered
const NAMES: Record<'android' | 'apple', Record<DeviceForm, { base: string; platform: string }>> = {
  android: {
    tv: { base: 'Android TV', platform: 'Android TV' },
    phone: { base: 'Android phone', platform: 'Android' },
    tablet: { base: 'Android tablet', platform: 'Android' },
  },
  apple: {
    tv: { base: 'Apple TV', platform: 'tvOS' },
    phone: { base: 'iPhone', platform: 'iOS' },
    tablet: { base: 'iPad', platform: 'iPadOS' },
  },
}

// Android reports its API level as the version, while people and the phone apps know the release, such as 14 for level 34
export function systemVersion(os: string, release: string | undefined, version: unknown): string {
  if (os === 'android' && release?.trim()) return release.trim()
  return String(version ?? '')
}

// Android's own line between phone and tablet is 600 dp on the shorter side of the screen
export function handheldForm(os: string, isPad: boolean, shortestSideDp: number): 'phone' | 'tablet' {
  if (os === 'ios') return isPad ? 'tablet' : 'phone'
  return shortestSideDp >= 600 ? 'tablet' : 'phone'
}

// Apple exposes no model, so an Apple device is named by its kind alone until someone renames it
export function deviceIdentityFrom(
  form: DeviceForm,
  os: string,
  model: string,
  systemVersion: string,
  appVersion: string,
): DeviceIdentity {
  const { base, platform } = NAMES[os === 'ios' ? 'apple' : 'android'][form]
  return {
    name: model ? `${base} (${model})` : base,
    form_factor: form,
    platform,
    model,
    os_version: systemVersion,
    app_version: appVersion,
  }
}
