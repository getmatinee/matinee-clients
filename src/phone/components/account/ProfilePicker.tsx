// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// "Who is watching?" with the accounts saved on this device, the PIN a switch may ask for, and removing an account from the device

import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '../../../i18n'
import { profilePicture } from '../../../profilePicture'
import type { SavedProfile, UnlockOutcome } from '../../../profiles'
import { confirm, showToast } from '../../feedback'
import { useSession } from '../../session'
import { space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Button from '../Button'
import Icon from '../Icon'
import IconButton from '../IconButton'
import PinField from '../PinField'
import Sheet from '../Sheet'
import Txt from '../Txt'
import { usePressScale } from '../usePressScale'
import { PIN_MIN } from './accountRules'
import ProfileAvatar from './ProfileAvatar'

const CIRCLE = 88

function ProfileTile({ profile, editing, onPress }: { profile: SavedProfile; editing: boolean; onPress: () => void }) {
  const press = usePressScale()
  const label = profile.displayName || profile.username
  return (
    <Pressable
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole="button"
      accessibilityLabel={editing ? `${t('phone.shellRemoveProfile')}, ${label}` : label}
      accessibilityState={{ disabled: Boolean(profile.locked) }}
      style={styles.tile}
    >
      <Animated.View style={[styles.tileInner, press.style, profile.locked ? styles.dim : null]}>
        <ProfileAvatar userId={profile.userId} name={label} size={CIRCLE} picture={profilePicture(profile)} kids={profile.kidsModeActive} locked={profile.profilePinSet} />
        {editing ? (
          <View style={styles.remove}>
            <Icon name="x-circle" size={24} color="danger" />
          </View>
        ) : null}
        <Txt variant="secondary" color="text" weight="semibold" numberOfLines={1} style={styles.center}>{label}</Txt>
        {profile.locked ? <Txt variant="caption" numberOfLines={2} style={styles.center}>{t('phone.shellProfileLocked')}</Txt> : null}
      </Animated.View>
    </Pressable>
  )
}

// pending opens the switch to a profile that was just added, so adding is always followed by the server's unlock check
export default function ProfilePicker({ onAdd, onClose, pending }: { onAdd?: () => void; onClose?: () => void; pending?: string }) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const session = useSession()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState<{ profile: SavedProfile; kidsExitOnly: boolean; error: string } | null>(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const started = useRef<string | null>(null)

  const run = async (profile: SavedProfile, typed: string) => {
    if (busy) return
    setBusy(true)
    let outcome: UnlockOutcome
    try {
      outcome = await session.chooseProfile(profile, typed)
    } finally {
      setBusy(false)
    }
    setPin('')
    if (outcome.kind === 'unlocked') {
      setAsking(null)
      onClose?.()
      return
    }
    if (outcome.kind === 'pin') {
      setAsking({ profile, kidsExitOnly: outcome.kidsExitOnly, error: outcome.wrong ? t('errors.profileWrongPin') : '' })
      return
    }
    setAsking(null)
    if (outcome.kind === 'tooMany') showToast(t('errors.tooManyAttempts'), 'error')
    else if (outcome.kind === 'revoked') showToast(t('phone.shellProfileEnded', { name: profile.displayName || profile.username }), 'error')
    else if (outcome.kind === 'locked') showToast(t('phone.shellProfileLocked'), 'error')
    else showToast(outcome.message || t('phone.shellSwitchFailed'), 'error')
  }

  useEffect(() => {
    if (!pending || started.current === pending) return
    const profile = session.profiles.find((entry) => entry.key === pending)
    if (!profile) return
    started.current = pending
    void run(profile, '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, session.profiles])

  const pick = (profile: SavedProfile) => {
    if (editing) {
      void confirm({ title: t('phone.shellRemoveProfileConfirm', { name: profile.displayName || profile.username }), confirmLabel: t('phone.shellRemoveProfile'), destructive: true })
        .then((ok) => { if (ok) void session.removeProfile(profile) })
      return
    }
    if (profile.locked) return
    void run(profile, '')
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        {onClose ? <IconButton icon="chevron-left" label={t('common.back')} onPress={onClose} size={26} /> : <View style={styles.gap} />}
        <View style={styles.flex} />
        {session.profiles.length > 0 ? (
          <Button label={editing ? t('common.done') : t('phone.shellEditProfiles')} kind="ghost" compact onPress={() => setEditing((value) => !value)} />
        ) : null}
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Txt variant="pageTitle" accessibilityRole="header" style={styles.center}>{t('phone.shellWhoIsWatching')}</Txt>
        <View style={styles.grid}>
          {session.profiles.map((profile) => (
            <ProfileTile key={profile.key} profile={profile} editing={editing} onPress={() => pick(profile)} />
          ))}
        </View>
        {onAdd && !editing ? <Button label={t('phone.shellAddProfile')} icon="user-plus" kind="secondary" onPress={onAdd} style={styles.add} /> : null}
      </ScrollView>
      <Sheet visible={asking != null} onClose={() => { setAsking(null); setPin('') }} title={asking ? asking.profile.displayName || asking.profile.username : undefined}>
        {asking ? (
          <View style={styles.pin}>
            <Txt variant="secondary">{asking.kidsExitOnly ? t('phone.shellKidsExitPinNeeded') : t('errors.profilePinRequired')}</Txt>
            <PinField
              label={t('common.pin')}
              value={pin}
              onChange={(digits) => {
                setPin(digits)
                if (asking.error) setAsking({ ...asking, error: '' })
              }}
              onSubmit={(digits) => void run(asking.profile, digits)}
              error={asking.error || null}
              hint={t('kids.pinDigitsHint')}
              autoFocus
            />
            <Button label={t('phone.shellSwitchProfileAction')} busy={busy} disabled={pin.length < PIN_MIN} onPress={() => void run(asking.profile, pin)} />
          </View>
        ) : null}
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs },
  gap: { width: space.md },
  flex: { flex: 1 },
  body: { flexGrow: 1, justifyContent: 'center', gap: space.xl, padding: space.xl },
  center: { textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xl },
  tile: { width: 112 },
  tileInner: { alignItems: 'center', gap: space.sm },
  dim: { opacity: 0.45 },
  remove: { position: 'absolute', top: -4, right: 8 },
  add: { alignSelf: 'center' },
  pin: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.md },
})
