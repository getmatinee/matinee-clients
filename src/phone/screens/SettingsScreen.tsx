// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One page of the user's own settings, named after its row on the More tab. Server administration stays in the web interface

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { t } from '../../i18n'
import { loadKids, saveKids, type KidsSettings } from '../api/account'
import { showToast } from '../feedback'
import type { RootScreenProps, SettingsPage } from '../navigation'
import { useLocale } from '../useLocale'
import { useSession } from '../session'
import { space } from '../theme'
import AboutSection from '../components/account/AboutSection'
import { failureText } from '../components/account/accountRules'
import DeleteAccountSection from '../components/account/DeleteAccountSection'
import DevicesSection from '../components/account/DevicesSection'
import DownloadSection from '../components/account/DownloadSection'
import KidsProfileSection from '../components/account/KidsProfileSection'
import LanguageSection from '../components/account/LanguageSection'
import PlaybackSection from '../components/account/PlaybackSection'
import ProfileSection from '../components/account/ProfileSection'
import { SETTINGS_PAGES } from '../components/account/settingsPages'
import SignInSection from '../components/account/SignInSection'
import SignInsSection from '../components/account/SignInsSection'
import { useAccountSettings } from '../components/account/useAccountSettings'
import Screen from '../components/Screen'
import { ErrorState, Loading } from '../components/StateView'

function KidsPage({ onChanged }: { onChanged: () => Promise<void> }) {
  const [kids, setKids] = useState<KidsSettings | null>(null)
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)

  const load = useCallback(async () => {
    try {
      setKids(await loadKids())
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Without a stored PIN the switch only opens the form, and saving it with a PIN allows the mode
  const allow = async (allowed: boolean) => {
    if (!kids) return
    setPending(allowed && !kids.pin_set)
    if (allowed ? !kids.pin_set : !kids.kids_profile_enabled) return
    try {
      setKids(await saveKids({ kids_profile_enabled: allowed, max_age: kids.max_age, library_ids: kids.library_ids }))
      void onChanged()
    } catch (error) {
      showToast(failureText(error, t('common.saveFailed')), 'error')
    }
  }

  if (!kids) return failed ? <ErrorState message={t('toast.accountLoadFailed')} onRetry={() => void load()} /> : <Loading />
  return (
    <KidsProfileSection
      settings={kids}
      allowed={kids.kids_profile_enabled || pending}
      onAllowed={(allowed) => void allow(allowed)}
      onSaved={(next) => {
        setKids(next)
        setPending(false)
        void onChanged()
      }}
    />
  )
}

export default function SettingsScreen({ route }: RootScreenProps<'Settings'>) {
  const { connection } = useSession()
  const { account, failed, load, commit, reload } = useAccountSettings()

  useLocale()

  const pages: Record<SettingsPage, () => ReactNode> = {
    account: () => (account ? (
      <>
        <ProfileSection account={account} onCommit={commit} onPictureChanged={reload} />
        <DeleteAccountSection />
      </>
    ) : null),
    playback: () => <PlaybackSection />,
    languages: () => (account ? <LanguageSection account={account} onCommit={commit} /> : null),
    downloads: () => <DownloadSection />,
    security: () => (account ? (
      <>
        <SignInSection account={account} onChanged={reload} />
        <SignInsSection />
      </>
    ) : null),
    devices: () => <DevicesSection currentDeviceId={connection?.deviceRowId} />,
    kids: () => <KidsPage onChanged={reload} />,
    about: () => <AboutSection />,
  }

  const { page } = route.params
  const body = pages[page]()
  const label = SETTINGS_PAGES.find((entry) => entry.page === page)?.labelKey ?? ''
  const retry = useCallback(() => void load(), [load])
  return (
    <Screen title={t(label)}>
      <View style={styles.page}>
        {body ?? (failed ? <ErrorState message={t('toast.accountLoadFailed')} onRetry={retry} /> : <Loading />)}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl, paddingTop: space.md },
})
