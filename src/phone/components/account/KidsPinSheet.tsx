// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// PIN prompt that leaves Kids mode, sent on its own once all six digits are in

import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { deactivateKidsMode } from '../../../api'
import { apiErrorStatus } from '../../../apiError'
import { t } from '../../../i18n'
import { space } from '../../theme'
import Button from '../Button'
import PinField from '../PinField'
import Sheet from '../Sheet'
import Txt from '../Txt'
import { failureText, PIN_MIN } from './accountRules'

export default function KidsPinSheet({ visible, onClose, onUnlocked }: { visible: boolean; onClose: () => void; onUnlocked: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!visible) return
    setPin('')
    setError(null)
  }, [visible])

  const submit = async (value: string) => {
    if (value.length < PIN_MIN || busy) return
    setBusy(true)
    setError(null)
    try {
      await deactivateKidsMode(value)
      onClose()
      onUnlocked()
    } catch (err) {
      setError(apiErrorStatus(err) === 429 ? t('kids.tooManyAttempts') : failureText(err, t('downloads.failedNetwork')))
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={t('kids.exitMode')}>
      <View style={styles.body}>
        <Txt variant="secondary">{t('kids.exitPinHint')}</Txt>
        <PinField
          label={t('common.pin')}
          value={pin}
          onChange={(digits) => {
            setPin(digits)
            setError(null)
          }}
          onSubmit={(digits) => void submit(digits)}
          error={error}
          hint={t('kids.pinDigitsHint')}
          autoFocus
        />
        <View style={styles.actions}>
          <Button
            label={t('kids.exitMode')}
            icon="unlock"
            busy={busy}
            disabled={pin.length < PIN_MIN}
            onPress={() => void submit(pin)}
          />
          <Button label={t('common.cancel')} kind="secondary" onPress={onClose} />
        </View>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.md },
  actions: { gap: space.sm },
})
