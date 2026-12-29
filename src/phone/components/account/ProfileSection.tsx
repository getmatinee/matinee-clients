// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Account page of the settings with the picture, the name and address, the interface language and the theme

import { StyleSheet, View } from 'react-native'
import { getLocale, t } from '../../../i18n'
import { LOCALE_LABELS, normalizeLocale, SUPPORTED_LOCALES } from '../../../locales'
import type { AccountDetails } from '../../api/account'
import { space } from '../../theme'
import { useTheme } from '../../ThemeContext'
import Section from '../Section'
import { THEME_OPTIONS } from './accountRules'
import ChoiceRow from './ChoiceRow'
import FieldsRow from './FieldsRow'
import ProfilePictureRow from './ProfilePictureRow'

export default function ProfileSection({
  account,
  onCommit,
  onPictureChanged,
}: {
  account: AccountDetails
  onCommit: (patch: Partial<AccountDetails>) => void
  onPictureChanged: () => Promise<void>
}) {
  const { name: theme, setTheme } = useTheme()
  const language = account.ui_language ? normalizeLocale(account.ui_language) : getLocale()

  return (
    <View style={styles.page}>
      <ProfilePictureRow account={account} onChanged={onPictureChanged} />
      <Section>
        <FieldsRow
          title={t('common.name')}
          fields={[
            { key: 'first_name', label: t('userSettings.firstName'), value: account.first_name ?? '', input: { autoComplete: 'given-name', textContentType: 'givenName' } },
            { key: 'last_name', label: t('userSettings.lastName'), value: account.last_name ?? '', input: { autoComplete: 'family-name', textContentType: 'familyName' } },
          ]}
          onSave={onCommit}
        />
        <FieldsRow
          title={t('common.email')}
          fields={[
            {
              key: 'email',
              label: t('common.email'),
              value: account.email,
              input: { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false, autoComplete: 'email', textContentType: 'emailAddress' },
            },
          ]}
          onSave={onCommit}
        />
      </Section>
      <Section title={t('common.appearance')}>
        <ChoiceRow
          title={t('common.language')}
          options={SUPPORTED_LOCALES.map((code) => ({ value: code, label: LOCALE_LABELS[code] }))}
          selected={language}
          onSelect={(value) => onCommit({ ui_language: value })}
        />
        <ChoiceRow
          title={t('userSettings.theme')}
          options={THEME_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
          selected={theme}
          onSelect={(value) => {
            const chosen = THEME_OPTIONS.find((option) => option.value === value)
            if (!chosen) return
            setTheme(chosen.value)
            onCommit({ ui_theme: chosen.value })
          }}
        />
      </Section>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
})
