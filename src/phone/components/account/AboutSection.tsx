// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// About page of the settings with the app version, the source code, the privacy policy and the licenses of what the app ships with

import { Linking, StyleSheet, View } from 'react-native'
import packageInfo from '../../../../package.json'
import { t } from '../../../i18n'
import { PRIVACY_URL } from '../../../privacyPolicy'
import { space } from '../../theme'
import Icon from '../Icon'
import ListRow from '../ListRow'
import Section from '../Section'
import { licenses, SOURCE_URL } from './licenses'

export default function AboutSection() {
  return (
    <View style={styles.page}>
      <Section>
        <ListRow title={t('settingsAbout.version', { product: 'Matinee', version: packageInfo.version })} />
        <ListRow
          title={t('settingsAbout.source')}
          trailing={<Icon name="external-link" size={18} color="textSubtle" />}
          onPress={() => void Linking.openURL(SOURCE_URL).catch(() => {})}
        />
        <ListRow
          title={t('settingsAbout.privacy')}
          trailing={<Icon name="external-link" size={18} color="textSubtle" />}
          onPress={() => void Linking.openURL(PRIVACY_URL).catch(() => {})}
        />
      </Section>
      <Section title={t('phone.accountLicenses')}>
        {licenses.map((entry) => <ListRow key={entry.name} title={entry.name} value={entry.license} />)}
      </Section>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
})
