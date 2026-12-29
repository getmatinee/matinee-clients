// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Download page of the settings. The Wi-Fi switch belongs to the native downloader and is absent where the app runs without it

import { StyleSheet, View } from 'react-native'
import { setAudioPreferences, useAudioPreferences, type AudioQuality } from '../../../audio'
import { t } from '../../../i18n'
import { space } from '../../theme'
import ListRow from '../ListRow'
import Section from '../Section'
import { musicQualityOptions } from './accountRules'
import ChoiceRow from './ChoiceRow'
import { useWifiOnly } from './useWifiOnly'

export default function DownloadSection() {
  const { wifiOnly, changeWifiOnly } = useWifiOnly()
  const audio = useAudioPreferences()
  return (
    <View style={styles.page}>
      {wifiOnly === null ? null : (
        <Section>
          <ListRow
            title={t('account.downloadWifiOnly')}
            subtitle={t('account.downloadWifiOnlyHint')}
            toggle={{ value: wifiOnly, onChange: (value) => void changeWifiOnly(value) }}
          />
        </Section>
      )}
      <Section title={t('mediaType.music')}>
        <ChoiceRow
          title={t('common.quality')}
          options={musicQualityOptions(t)}
          selected={audio.downloadQuality}
          onSelect={(value) => setAudioPreferences({ downloadQuality: value as AudioQuality })}
        />
      </Section>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
})
