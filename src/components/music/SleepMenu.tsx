// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sleep timer choices of the music player, with Off only while a timer runs and what is left of it in the title

import { SLEEP_MINUTES, sleepMinutesLeft } from '../../audio/queuePolicy'
import type { SleepTimer } from '../../audio/types'
import { t } from '../../i18n'
import EntryMenu from '../EntryMenu'

function timerText(timer: SleepTimer): string {
  if (!timer) return t('player.sleepTimer')
  const left = timer.kind === 'track' ? t('player.sleepTimerEndOfTrack') : t('detailCommon.remaining', { minutes: sleepMinutesLeft(timer.endsAt, Date.now()) })
  return `${t('player.sleepTimer')}, ${left}`
}

export default function SleepMenu({
  timer,
  onSelect,
  onClose,
}: {
  timer: SleepTimer
  onSelect: (setting: number | 'track' | null) => void
  onClose: () => void
}) {
  const choice = (label: string, setting: number | 'track' | null) => ({
    label,
    onPress: () => {
      onSelect(setting)
      onClose()
    },
  })
  return (
    <EntryMenu
      title={timerText(timer)}
      actions={[
        ...(timer ? [choice(t('player.sleepTimerOff'), null)] : []),
        ...SLEEP_MINUTES.map((minutes) => choice(t('player.sleepTimerMinutes', { minutes }), minutes)),
        choice(t('player.sleepTimerEndOfTrack'), 'track'),
      ]}
      onClose={onClose}
    />
  )
}
