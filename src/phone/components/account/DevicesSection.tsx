// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The devices signed in to the account with their last use, each of which can be signed out

import { useCallback, useEffect, useState } from 'react'
import { t } from '../../../i18n'
import { listDevices, revokeDevice, type DeviceEntry } from '../../api/account'
import { confirm, showToast } from '../../feedback'
import Button from '../Button'
import type { IconName } from '../Icon'
import ListRow from '../ListRow'
import Section from '../Section'
import { formatShortDateTime } from './accountRules'

const PAGE = 8

const FORM_FACTOR_ICONS: Record<string, IconName> = {
  browser: 'globe',
  desktop: 'monitor',
  phone: 'smartphone',
  tablet: 'tablet',
  tv: 'tv',
  car: 'navigation',
}

function deviceTitle(device: DeviceEntry): string {
  return device.label?.trim() || device.name?.trim() || t('common.unknownDevice')
}

function deviceUsage(device: DeviceEntry, current: boolean): string {
  if (current) return t('phone.accountThisDevice')
  return device.last_used_at ? t('userSettings.deviceLastUsed', { date: formatShortDateTime(device.last_used_at) }) : t('userSettings.deviceNeverUsed')
}

// The device this app runs on gets no button, since the app has its own way to sign out
export default function DevicesSection({ currentDeviceId }: { currentDeviceId?: string }) {
  const [devices, setDevices] = useState<DeviceEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(PAGE)

  const load = useCallback(async () => {
    try {
      setDevices(await listDevices())
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const revoke = async (device: DeviceEntry) => {
    const ok = await confirm({ title: t('userSettings.deviceRevokeConfirm', { name: device.name }), confirmLabel: t('common.signOut'), destructive: true })
    if (!ok) return
    try {
      await revokeDevice(device.id)
      await load()
    } catch {
      showToast(t('common.saveFailed'), 'error')
    }
  }

  const shown = [...(devices ?? [])].sort((a, b) => Number(b.id === currentDeviceId) - Number(a.id === currentDeviceId))
  return (
    <Section>
      {failed && !devices ? (
        <ListRow title={t('userSettings.devicesLoadFailed')} trailing={<Button label={t('common.retry')} kind="secondary" compact onPress={() => void load()} />} />
      ) : devices && devices.length === 0 ? (
        <ListRow title={t('userSettings.noDevices')} disabled />
      ) : (
        shown.slice(0, visible).map((device) => {
          const current = device.id === currentDeviceId
          return (
            <ListRow
              key={device.id}
              icon={FORM_FACTOR_ICONS[device.form_factor ?? ''] ?? 'globe'}
              title={deviceTitle(device)}
              subtitle={[device.detail, deviceUsage(device, current)].filter(Boolean).join('\n')}
              trailing={current ? null : <Button label={t('common.signOut')} kind="ghost" compact onPress={() => void revoke(device)} />}
            />
          )
        })
      )}
      {devices && devices.length > visible ? (
        <ListRow title={t('common.showMore')} icon="chevron-down" onPress={() => setVisible((count) => count + PAGE)} />
      ) : null}
    </Section>
  )
}
