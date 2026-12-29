// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sheets that pick one value, the sleep timer and the playback speed

import { PLAYBACK_RATES } from '../../../audio'
import { t } from '../../../i18n'
import type { SleepTimer } from '../../../audio'
import ListRow from '../ListRow'
import Sheet from '../Sheet'
import { SLEEP_MINUTES } from '../../../audio/queuePolicy'

interface Choice<T> {
  value: T
  label: string
  selected: boolean
}

function ChoiceSheet<T>({ visible, title, choices, onSelect, onClose }: {
  visible: boolean
  title: string
  choices: Choice<T>[]
  onSelect: (value: T) => void
  onClose: () => void
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {choices.map((choice) => (
        <ListRow
          key={choice.label}
          title={choice.label}
          selected={choice.selected}
          onPress={() => {
            onSelect(choice.value)
            onClose()
          }}
        />
      ))}
    </Sheet>
  )
}

export function rateLabel(rate: number): string {
  return `${rate}x`
}

export function SpeedSheet({ visible, rate, onSelect, onClose }: { visible: boolean; rate: number; onSelect: (rate: number) => void; onClose: () => void }) {
  return (
    <ChoiceSheet
      visible={visible}
      title={t('player.playbackSpeed')}
      choices={PLAYBACK_RATES.map((value) => ({ value, label: rateLabel(value), selected: value === rate }))}
      onSelect={onSelect}
      onClose={onClose}
    />
  )
}

// Minutes stay unticked even while one runs, since the sheet cannot tell which choice started it
export function SleepSheet({ visible, timer, onSelect, onClose }: {
  visible: boolean
  timer: SleepTimer
  onSelect: (setting: number | 'track' | null) => void
  onClose: () => void
}) {
  const choices: Choice<number | 'track' | null>[] = [
    { value: null, label: t('player.sleepTimerOff'), selected: timer === null },
    ...SLEEP_MINUTES.map((minutes) => ({ value: minutes, label: t('player.sleepTimerMinutes', { minutes }), selected: false })),
    { value: 'track', label: t('player.sleepTimerEndOfTrack'), selected: timer?.kind === 'track' },
  ]
  return <ChoiceSheet visible={visible} title={t('player.sleepTimer')} choices={choices} onSelect={onSelect} onClose={onClose} />
}
