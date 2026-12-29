// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The account tab with the signed-in user and server, the collections, every settings page with its state, the TV sign-in, Kids mode and sign out

import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import packageInfo from '../../../package.json'
import { activateKidsMode } from '../../api'
import { useMusicPlayer } from '../../audio'
import { t } from '../../i18n'
import { loadAccountKids, useOnline, useCachedKidsMode } from '../../offline'
import { clearScreenCaches } from '../../screenCache'
import { listDevices, loadAccount, type AccountDetails } from '../api/account'
import { confirm, showToast } from '../feedback'
import type { TabScreenProps } from '../navigation'
import { navigationRef } from '../navigationRef'
import { useSession } from '../session'
import { space } from '../theme'
import { serverLabel, showsAdultRows } from '../components/account/accountRules'
import ProfileAvatar from '../components/account/ProfileAvatar'
import KidsPinSheet from '../components/account/KidsPinSheet'
import { SETTINGS_PAGES, settingsStates } from '../components/account/settingsPages'
import { useWifiOnly } from '../components/account/useWifiOnly'
import ListRow from '../components/ListRow'
import Screen from '../components/Screen'
import Section from '../components/Section'
import Txt from '../components/Txt'
import { profilePicture } from '../../profilePicture'

export default function MoreScreen({ navigation }: TabScreenProps) {
  const { connection, signOut } = useSession()
  const online = useOnline()
  const { stop: stopMusic } = useMusicPlayer()
  const [account, setAccount] = useState<AccountDetails | null>(null)
  const [devices, setDevices] = useState<number | null>(null)
  const { wifiOnly, read: readWifiOnly } = useWifiOnly()
  const [settled, setSettled] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  const [kidsBusy, setKidsBusy] = useState(false)

  useFocusEffect(useCallback(() => {
    let cancelled = false
    readWifiOnly()
    listDevices()
      .then((list) => {
        if (!cancelled) setDevices(list.length)
      })
      .catch(() => {})
    loadAccountKids(loadAccount)
      .then((next) => {
        if (!cancelled) setAccount(next)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSettled(true)
      })
    return () => {
      cancelled = true
    }
  }, [readWifiOnly]))

  const cachedKids = useCachedKidsMode()
  const kidsActive = account ? Boolean(account.kids_mode_active) : cachedKids
  const adult = showsAdultRows(kidsActive, settled, online)

  // Every page caches what it loaded for the old access rules, so the tabs start over from Home
  const restartTabs = () => {
    clearScreenCaches()
    navigationRef.resetRoot({ index: 0, routes: [{ name: 'Tabs' }] })
  }

  const activateKids = async () => {
    if (kidsBusy) return
    setKidsBusy(true)
    try {
      await activateKidsMode()
      stopMusic()
      setAccount((prev) => (prev ? { ...prev, kids_mode_active: true } : prev))
      restartTabs()
    } catch {
      showToast(t('tv.kidsActivateFailed'), 'error')
    } finally {
      setKidsBusy(false)
    }
  }

  const unlocked = () => {
    setAccount((prev) => (prev ? { ...prev, kids_mode_active: false } : prev))
    restartTabs()
  }

  // Downloads belong to the signed-in account, so signing out offline hides them until the server is reachable again
  const leave = async () => {
    if (!online && !(await confirm({ title: t('common.signOut'), message: t('topbar.signOutOfflineConfirm'), confirmLabel: t('common.signOut') }))) return
    await signOut()
  }

  const username = account?.username ?? connection?.username ?? ''
  const states = settingsStates(t, { account, devices, wifiOnly, version: packageInfo.version })

  return (
    <Screen title={t('phone.shellMore')} back={false}>
      <View style={styles.page}>
        <View style={styles.profile}>
          <ProfileAvatar
            userId={connection?.userId ?? ''}
            name={account?.display_name || username}
            size={52}
            picture={profilePicture({ baseUrl: connection?.baseUrl ?? '', avatarUrl: account?.avatar_url ?? undefined })}
          />
          <View style={styles.identity}>
            <Txt variant="heading" numberOfLines={1}>{username}</Txt>
            <Txt variant="caption" numberOfLines={1}>
              {[account ? t(account.is_admin ? 'common.administrator' : 'topbar.user') : '', serverLabel(connection?.baseUrl)].filter(Boolean).join(', ')}
            </Txt>
          </View>
        </View>

        <Section>
          <ListRow icon="list" title={t('common.watchlists')} chevron onPress={() => navigation.navigate('Watchlist')} />
          <ListRow icon="music" title={t('common.playlists')} chevron onPress={() => navigation.navigate('Playlists')} />
        </Section>

        {online ? (
          <Section>
            {adult ? <ListRow icon="users" title={t('phone.shellSwitchProfile')} chevron onPress={() => navigation.navigate('Profiles')} /> : null}
            {adult ? <ListRow icon="tv" title={t('pairing.title')} chevron onPress={() => navigation.navigate('ConnectTv')} /> : null}
            {account?.kids_profile_enabled && !kidsActive ? (
              <ListRow icon="smile" title={t('kids.activateMode')} onPress={() => void activateKids()} disabled={kidsBusy} />
            ) : null}
            {kidsActive ? <ListRow icon="unlock" title={t('kids.exitMode')} onPress={() => setPinOpen(true)} /> : null}
          </Section>
        ) : null}

        {adult && online ? (
          <Section title={t('topbar.settings')}>
            {SETTINGS_PAGES.map(({ page, icon, labelKey }) => (
              <ListRow key={page} icon={icon} title={t(labelKey)} value={states[page]} chevron onPress={() => navigation.navigate('Settings', { page })} />
            ))}
          </Section>
        ) : null}

        {adult ? (
          <Section>
            <ListRow icon="log-out" title={t('common.signOut')} danger onPress={() => void leave()} />
          </Section>
        ) : null}
      </View>
      <KidsPinSheet visible={pinOpen} onClose={() => setPinOpen(false)} onUnlocked={unlocked} />
    </Screen>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl, paddingTop: space.sm },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  identity: { flex: 1, gap: space.xxs },
})
