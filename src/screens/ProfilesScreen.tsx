// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// "Who is watching?" with the accounts saved on this TV, the PIN pad a switch or a removal may need, and the way to add another account

import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { t } from '../i18n'
import { profilePicture } from '../profilePicture'
import type { SavedProfile, UnlockOutcome } from '../profiles'
import { dp } from '../scale'
import { colors, focus, space } from '../theme'
import { pagePadding } from '../layout'
import { useBackHandler } from '../hooks/useBackHandler'
import { useFocusPulse } from '../hooks/useFocusPulse'
import { useFocusState } from '../hooks/useFocusState'
import Dialog from '../components/Dialog'
import FocusButton from '../components/FocusButton'
import FocusGuide from '../components/FocusGuide'
import FocusPressable from '../components/FocusPressable'
import PinPad from '../components/PinPad'
import ProfileAvatar from '../components/ProfileAvatar'
import Txt from '../components/Txt'

const AVATAR = dp(112)
const RING = AVATAR + 2 * dp(4)
const ADD = 'add'
const EDIT = 'edit'

type Step = { profile: SavedProfile; purpose: 'switch' | 'remove' }

// What the picker says after an answer that is not a switch, and whether the PIN pad stays open for another try
export function outcomeView(outcome: UnlockOutcome, profile: SavedProfile, purpose: Step['purpose'] = 'switch'): { pad: { message: string; failed: boolean } | null; notice: string } {
  switch (outcome.kind) {
    case 'pin':
      return {
        pad: {
          message: t(outcome.wrong ? 'errors.profileWrongPin' : outcome.kidsExitOnly ? 'phone.shellKidsExitPinNeeded' : purpose === 'remove' ? 'tv.profileRemovePin' : 'errors.profilePinRequired'),
          failed: outcome.wrong,
        },
        notice: '',
      }
    case 'tooMany':
      return { pad: null, notice: t('errors.tooManyAttempts') }
    case 'revoked':
      return { pad: null, notice: t('phone.shellProfileEnded', { name: profile.displayName }) }
    case 'locked':
      return { pad: null, notice: t('phone.shellProfileLocked') }
    case 'failed':
      return { pad: null, notice: outcome.message || t(purpose === 'remove' ? 'common.changeSaveFailed' : 'phone.shellSwitchFailed') }
    default:
      return { pad: null, notice: '' }
  }
}

// onBack is missing at app start, where Back leaves the app. choose is a profile just added, which goes through the unlock check at once
export default function ProfilesScreen({
  profiles,
  activeKey,
  notice: givenNotice,
  choose,
  onChoose,
  onRemove,
  onAdd,
  onBack,
  covered = false,
}: {
  profiles: SavedProfile[]
  activeKey: string | null
  notice?: string
  choose?: SavedProfile
  onChoose: (profile: SavedProfile, pin: string) => Promise<UnlockOutcome>
  onRemove: (profile: SavedProfile, pin: string) => Promise<UnlockOutcome>
  onAdd: () => void
  onBack?: () => void
  covered?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState<SavedProfile | null>(null)
  const [step, setStep] = useState<Step | null>(null)
  const [pad, setPad] = useState<{ message: string; failed: boolean } | null>(null)
  const [notice, setNotice] = useState(givenNotice ?? '')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const busy = busyKey !== null
  // The first circle at the start, and the control a closed PIN pad or question came from afterwards
  const [focusKey, setFocusKey] = useState<string | null>(profiles[0]?.key ?? null)
  const [focusing, pulseFocus] = useFocusPulse()
  useEffect(() => pulseFocus(), [pulseFocus])
  const focusControl = (key: string | null) => {
    setFocusKey(key)
    pulseFocus()
  }
  const asksForFocus = (key: string) => focusing && key === focusKey

  // The question over this page took the focus, and Android returns it to nothing once the question is gone
  const lastFocused = useRef(focusKey)
  const wasCovered = useRef(covered)
  useEffect(() => {
    if (wasCovered.current && !covered) focusControl(lastFocused.current)
    wasCovered.current = covered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [covered])
  const noteFocus = (key: string) => {
    lastFocused.current = key
  }

  useBackHandler(() => {
    if (step || confirming) return false
    // The answer to a switch or a removal can open another page, which would take the viewer away from wherever Back had led
    if (busy) return true
    if (editing) {
      setEditing(false)
      return true
    }
    onBack?.()
    return onBack != null
  }, true)

  const run = async (next: Step, pin: string) => {
    if (busy) return
    setBusyKey(next.profile.key)
    setNotice('')
    try {
      const outcome = await (next.purpose === 'switch' ? onChoose : onRemove)(next.profile, pin).catch((): UnlockOutcome => ({ kind: 'failed', message: '' }))
      if (outcome.kind === 'unlocked') {
        setStep(null)
        setPad(null)
        if (next.purpose === 'remove' && profiles.length <= 2) setEditing(false)
        return
      }
      const view = outcomeView(outcome, next.profile, next.purpose)
      setStep(view.pad ? next : null)
      setPad(view.pad)
      setNotice(view.notice)
      if (!view.pad) focusControl(next.profile.key)
    } finally {
      setBusyKey(null)
    }
  }

  const closePad = () => {
    if (step) focusControl(step.profile.key)
    setStep(null)
    setPad(null)
  }

  const closeQuestion = () => {
    if (confirming) focusControl(confirming.key)
    setConfirming(null)
  }

  const chosen = useRef(false)
  useEffect(() => {
    if (!choose || chosen.current) return
    chosen.current = true
    void run({ profile: choose, purpose: 'switch' }, '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choose])

  return (
    <View style={styles.root}>
      <FocusGuide autoFocus focusable={!step && !confirming && !covered} style={styles.body}>
        <Txt variant="display" style={styles.title}>
          {t(editing ? 'phone.shellEditProfiles' : 'phone.shellWhoIsWatching')}
        </Txt>
        <Txt variant="secondary" color="error" style={styles.notice}>
          {notice}
        </Txt>
        <View style={styles.row}>
          {profiles.map((profile) => (
            <ProfileTile
              key={profile.key}
              profile={profile}
              active={profile.key === activeKey}
              editing={editing}
              busy={profile.key === busyKey}
              hasTVPreferredFocus={asksForFocus(profile.key)}
              disabled={busy || (!editing && profile.locked !== '')}
              onFocus={() => noteFocus(profile.key)}
              onPress={() => (editing ? setConfirming(profile) : void run({ profile, purpose: 'switch' }, ''))}
            />
          ))}
          {!editing && <AddTile disabled={busy} hasTVPreferredFocus={asksForFocus(ADD)} onFocus={() => noteFocus(ADD)} onPress={onAdd} />}
        </View>
        <FocusButton
          label={t(editing ? 'common.done' : 'phone.shellEditProfiles')}
          icon={editing ? 'check' : 'edit'}
          onPress={() => setEditing((value) => !value)}
          disabled={busy}
          hasTVPreferredFocus={asksForFocus(EDIT)}
          onFocus={() => noteFocus(EDIT)}
          style={styles.edit}
        />
      </FocusGuide>

      {confirming && (
        <Dialog
          title={t('phone.shellRemoveProfileConfirm', { name: confirming.displayName })}
          onBack={closeQuestion}
          stacked
          actions={
            <>
              <FocusButton label={t('common.cancel')} onPress={closeQuestion} hasTVPreferredFocus />
              <FocusButton
                label={t('phone.shellRemoveProfile')}
                primary
                onPress={() => {
                  const profile = confirming
                  setConfirming(null)
                  void run({ profile, purpose: 'remove' }, '')
                }}
              />
            </>
          }
        />
      )}

      {step && pad && (
        <PinPad
          title={step.profile.displayName}
          message={pad.message}
          failed={pad.failed}
          busy={busy}
          onSubmit={(pin) => void run(step, pin)}
          onClose={closePad}
        />
      )}
    </View>
  )
}

// The circle takes the focus ring, and the name below it keeps a focus flag of its own as on a poster card
function ProfileTile({
  profile,
  active,
  editing,
  busy,
  hasTVPreferredFocus,
  disabled,
  onFocus,
  onPress,
}: {
  profile: SavedProfile
  active: boolean
  editing: boolean
  busy: boolean
  hasTVPreferredFocus: boolean
  disabled: boolean
  onFocus: () => void
  onPress: () => void
}) {
  const { focused, onFocus: markFocused, onBlur } = useFocusState()
  return (
    <View style={styles.tile}>
      <FocusPressable
        scale={focus.cardScale}
        clearance={0}
        glowRadius={RING / 2}
        hasTVPreferredFocus={hasTVPreferredFocus}
        disabled={disabled}
        onPress={onPress}
        onFocus={() => {
          markFocused()
          onFocus()
        }}
        onBlur={onBlur}
        accessibilityLabel={profile.displayName}
        style={[styles.circle, active && styles.circleActive]}
      >
        <ProfileAvatar userId={profile.userId} name={profile.displayName} size={AVATAR} picture={profilePicture(profile)} kids={profile.kidsModeActive} locked={profile.locked !== ''} />
        {(busy || editing) && (
          <View style={styles.mark}>
            {busy ? <ActivityIndicator size="large" color={colors.primaryLight} /> : <MaterialIcons name="delete" size={dp(36)} color={colors.text} />}
          </View>
        )}
      </FocusPressable>
      <Txt weight="semibold" color={focused ? 'text' : 'textMuted'} numberOfLines={1} style={styles.name}>
        {profile.displayName}
      </Txt>
      {profile.locked !== '' && (
        <Txt variant="caption" numberOfLines={2} style={styles.lockedText}>
          {t('phone.shellProfileLocked')}
        </Txt>
      )}
    </View>
  )
}

function AddTile({ disabled, hasTVPreferredFocus, onFocus, onPress }: { disabled: boolean; hasTVPreferredFocus: boolean; onFocus: () => void; onPress: () => void }) {
  const { focused, onFocus: markFocused, onBlur } = useFocusState()
  return (
    <View style={styles.tile}>
      <FocusPressable
        scale={focus.cardScale}
        clearance={0}
        glowRadius={RING / 2}
        hasTVPreferredFocus={hasTVPreferredFocus}
        disabled={disabled}
        onPress={onPress}
        onFocus={() => {
          markFocused()
          onFocus()
        }}
        onBlur={onBlur}
        accessibilityLabel={t('phone.shellAddProfile')}
        style={styles.circle}
      >
        <View style={styles.addCircle}>
          <MaterialIcons name="add" size={dp(44)} color={focused ? colors.text : colors.textMuted} />
        </View>
      </FocusPressable>
      <Txt weight="semibold" color={focused ? 'text' : 'textMuted'} numberOfLines={1} style={styles.name}>
        {t('phone.shellAddProfile')}
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: pagePadding },
  title: { textAlign: 'center' },
  notice: { textAlign: 'center', minHeight: dp(24), marginTop: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xl, marginTop: space.xl },
  tile: { width: dp(150), alignItems: 'center' },
  circle: { padding: dp(4), borderRadius: RING / 2 },
  circleActive: { borderColor: colors.border },
  addCircle: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  mark: {
    ...StyleSheet.absoluteFill,
    margin: dp(4),
    borderRadius: AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.overlay,
  },
  name: { marginTop: space.sm, textAlign: 'center' },
  lockedText: { textAlign: 'center' },
  edit: { marginTop: space.xxl },
})
