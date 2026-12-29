// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The settings pages in the order of the web account dialog, with the icon and name each row on the More tab shows

import type { t } from '../../../i18n'
import type { AccountDetails } from '../../api/account'
import type { SettingsPage } from '../../navigation'
import type { IconName } from '../Icon'
import { preferredAudioLabel } from './accountRules'

export const SETTINGS_PAGES: Array<{ page: SettingsPage; icon: IconName; labelKey: string }> = [
  { page: 'account', icon: 'user', labelKey: 'common.account' },
  { page: 'playback', icon: 'play-circle', labelKey: 'common.playback' },
  { page: 'languages', icon: 'message-square', labelKey: 'userSettings.languagesTab' },
  { page: 'downloads', icon: 'download', labelKey: 'common.downloads' },
  { page: 'security', icon: 'shield', labelKey: 'userSettings.security' },
  { page: 'devices', icon: 'smartphone', labelKey: 'userSettings.devices' },
  { page: 'kids', icon: 'smile', labelKey: 'kids.mode' },
  { page: 'about', icon: 'info', labelKey: 'phone.accountAbout' },
]

interface KnownSettings {
  account: AccountDetails | null
  devices: number | null
  wifiOnly: boolean | null
  version: string
}

// What each row says at its right. A page without one plain state and a value that has not loaded yet stay blank
export function settingsStates(translate: typeof t, { account, devices, wifiOnly, version }: KnownSettings): Partial<Record<SettingsPage, string>> {
  return {
    languages: account ? preferredAudioLabel(account.preferred_audio_language) : undefined,
    downloads: wifiOnly ? translate('downloads.wifiOnlyState') : undefined,
    devices: devices === null ? undefined : String(devices),
    kids: account ? translate(account.kids_profile_enabled ? 'kids.allowedState' : 'common.off') : undefined,
    about: version,
  }
}
