// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Playback page of the settings with the account's video options and the music settings kept on this device

import { StyleSheet, View } from 'react-native'
import { setAudioPreferences, useAudioPreferences, type AudioQuality } from '../../../audio'
import { COUNTDOWN_STEPS } from '../../../countdownSteps'
import { t } from '../../../i18n'
import { space } from '../../theme'
import ListRow from '../ListRow'
import Section from '../Section'
import { musicQualityOptions } from './accountRules'
import ChoiceRow from './ChoiceRow'
import { useUserPreferences } from './useUserPreferences'

export default function PlaybackSection() {
  const { prefs, change } = useUserPreferences()
  const audio = useAudioPreferences()
  const seconds = (value: number) => `${value} ${t('common.seconds')}`
  const wait = prefs?.autoplay_countdown_seconds ?? 0
  const waits = COUNTDOWN_STEPS.includes(wait) ? COUNTDOWN_STEPS : [...COUNTDOWN_STEPS, wait].sort((a, b) => a - b)

  return (
    <View style={styles.page}>
      {prefs ? (
        <Section title={t('mediaType.videos')}>
          <ListRow title={t('player.autoSkipIntro')} toggle={{ value: prefs.auto_skip_intro, onChange: (value) => void change({ auto_skip_intro: value }) }} />
          <ListRow title={t('player.autoplayNext')} toggle={{ value: prefs.autoplay_next, onChange: (value) => void change({ autoplay_next: value }) }} />
          {prefs.autoplay_next ? (
            <ChoiceRow
              title={t('account.autoplayCountdown')}
              options={waits.map((value) => ({ value: String(value), label: seconds(value) }))}
              selected={String(wait)}
              onSelect={(value) => void change({ autoplay_countdown_seconds: Number(value) })}
            />
          ) : null}
        </Section>
      ) : null}
      <Section title={t('account.deviceAudioHeading')}>
        <ListRow
          title={t('account.volumeLeveling')}
          subtitle={t('account.volumeLevelingHint')}
          toggle={{ value: audio.volumeLeveling, onChange: (value) => setAudioPreferences({ volumeLeveling: value }) }}
        />
        <ChoiceRow
          title={t('account.streamQuality')}
          options={musicQualityOptions(t)}
          selected={audio.streamQuality}
          onSelect={(value) => setAudioPreferences({ streamQuality: value as AudioQuality })}
        />
      </Section>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
})
