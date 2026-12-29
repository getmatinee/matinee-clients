// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode page of the settings with its switch, the maximum age, the visible libraries and the exit PIN

import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { getLibraries, type Library } from '../../../api'
import { t } from '../../../i18n'
import { saveKids, type KidsSettings } from '../../api/account'
import { showToast } from '../../feedback'
import { space } from '../../theme'
import Button from '../Button'
import IconButton from '../IconButton'
import ListRow from '../ListRow'
import Section from '../Section'
import TextField from '../TextField'
import Txt from '../Txt'
import { clampAge, failureText, KIDS_AGE_MAX, PIN_MAX, kidsPinProblem, pinDigits, selectedLibraryCount, toggleId } from './accountRules'

export default function KidsProfileSection({
  settings,
  allowed,
  onAllowed,
  onSaved,
}: {
  settings: KidsSettings
  allowed: boolean
  onAllowed: (allowed: boolean) => void
  onSaved: (settings: KidsSettings) => void
}) {
  const [libraries, setLibraries] = useState<Library[] | null>(null)
  const [librariesFailed, setLibrariesFailed] = useState(false)
  const [libraryIds, setLibraryIds] = useState(settings.library_ids)
  const [maxAge, setMaxAge] = useState(settings.max_age)
  const [pin, setPin] = useState('')
  const [pinConfirm, setPinConfirm] = useState('')
  const [busy, setBusy] = useState(false)

  const loadLibraries = useCallback(async () => {
    try {
      setLibraries((await getLibraries()) || [])
      setLibrariesFailed(false)
    } catch {
      setLibrariesFailed(true)
    }
  }, [])

  useEffect(() => {
    void loadLibraries()
  }, [loadLibraries])

  const submit = async (payload: Parameters<typeof saveKids>[0]) => {
    setBusy(true)
    try {
      const saved = await saveKids(payload)
      setPin('')
      setPinConfirm('')
      onSaved(saved)
      showToast(t('userSettings.saved'))
    } catch (error) {
      showToast(failureText(error, t('common.saveFailed')), 'error')
    } finally {
      setBusy(false)
    }
  }

  const save = () => {
    const problem = kidsPinProblem(pin, pinConfirm, settings.pin_set)
    if (problem) {
      showToast(t(problem), 'error')
      return
    }
    void submit({ kids_profile_enabled: true, max_age: maxAge, library_ids: libraryIds, pin: pin || undefined })
  }

  // The PUT rewrites the whole profile, so a clear echoes the saved values and leaves unsaved edits out
  const clearPin = () => submit({
    kids_profile_enabled: settings.kids_profile_enabled,
    max_age: settings.max_age,
    library_ids: settings.library_ids,
    pin: null,
  })

  const shown = libraries ?? []

  return (
    <View style={styles.page}>
      <Section>
        <ListRow title={t('userSettings.parentMode')} subtitle={t('phone.kidsAllowHint')} toggle={{ value: allowed, onChange: onAllowed }} />
        {settings.pin_set && !allowed ? <ListRow title={t('profilePin.remove')} disabled={busy} onPress={() => void clearPin()} /> : null}
      </Section>

      {allowed ? (
        <>
          <Section title={t('kids.childSees')}>
            <ListRow
              title={t('kids.maxAge')}
              subtitle={t('kids.maxAgeHint')}
              trailing={
                <View style={styles.stepper}>
                  <IconButton icon="minus" label={t('phone.accountAgeMinus')} disabled={maxAge <= 0} size={20} onPress={() => setMaxAge((age) => clampAge(age - 1))} />
                  <Txt variant="body" weight="semibold" tabular style={styles.age} accessibilityLiveRegion="polite">{maxAge}</Txt>
                  <IconButton icon="plus" label={t('phone.accountAgePlus')} disabled={maxAge >= KIDS_AGE_MAX} size={20} onPress={() => setMaxAge((age) => clampAge(age + 1))} />
                </View>
              }
            />
          </Section>

          <Section
            title={t('kids.allowedLibraries')}
            aside={libraries && shown.length > 0 ? t('kids.librariesSelected', { selected: selectedLibraryCount(libraryIds, shown), total: shown.length }) : undefined}
            footnote={shown.length > 0 && selectedLibraryCount(libraryIds, shown) === 0 ? t('kids.allowedLibrariesHint') : undefined}
          >
            {librariesFailed ? (
              <ListRow title={t('libraryActions.loadFailed')} trailing={<Button label={t('common.retry')} kind="secondary" compact onPress={() => void loadLibraries()} />} />
            ) : libraries === null ? null : shown.length === 0 ? (
              <ListRow title={t('profilesAccess.noLibraries')} disabled />
            ) : (
              shown.map((library) => (
                <ListRow
                  key={library.id}
                  title={library.name}
                  toggle={{ value: libraryIds.includes(library.id), onChange: () => setLibraryIds((prev) => toggleId(prev, library.id)) }}
                />
              ))
            )}
          </Section>

          <Section title={t('common.pin')}>
            <View style={styles.body}>
              <TextField
                label={t(settings.pin_set ? 'common.newPin' : 'common.setPin')}
                hint={t('kids.pinHint')}
                value={pin}
                onChangeText={(value) => setPin(pinDigits(value))}
                placeholder={settings.pin_set ? t('common.secretStored') : undefined}
                secureTextEntry
                keyboardType="number-pad"
                maxLength={PIN_MAX}
                autoComplete="off"
                textContentType="oneTimeCode"
              />
              {pin ? (
                <TextField
                  label={t('kids.pinConfirm')}
                  value={pinConfirm}
                  onChangeText={(value) => setPinConfirm(pinDigits(value))}
                  secureTextEntry
                  keyboardType="number-pad"
                  maxLength={PIN_MAX}
                  autoComplete="off"
                  textContentType="oneTimeCode"
                />
              ) : null}
            </View>
          </Section>

          <Button label={t('common.save')} busy={busy} onPress={save} />
        </>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
  stepper: { flexDirection: 'row', alignItems: 'center', marginRight: -space.md },
  age: { minWidth: 24, textAlign: 'center' },
  body: { gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
})
