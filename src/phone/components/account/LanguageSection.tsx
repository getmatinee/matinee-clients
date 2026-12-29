// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Language page of the settings with the preferred audio and subtitle language and the look of the subtitles

import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { getMediaLanguages, type LanguageCount } from '../../../api'
import { t } from '../../../i18n'
import { SUBTITLE_BACKGROUNDS, SUBTITLE_COLORS, SUBTITLE_SIZES, type SubtitleAppearance } from '../../../subtitleAppearance'
import { languageName } from '../../../trackLanguage'
import type { AccountDetails } from '../../api/account'
import { space } from '../../theme'
import ListRow from '../ListRow'
import Section from '../Section'
import { preferredAudioLabel } from './accountRules'
import ChoiceRow from './ChoiceRow'
import type { Option } from './OptionSheet'
import SubtitlePreview from './SubtitlePreview'
import { useUserPreferences } from './useUserPreferences'

const ORIGINAL_AUDIO = 'original'

const SIZE_LABELS: Record<SubtitleAppearance['subtitle_size'], string> = {
  medium: 'subtitleSize.medium',
  small: 'subtitleSize.small',
  large: 'subtitleSize.large',
  extra_large: 'subtitleSize.extra_large',
}

const COLOR_LABELS: Record<SubtitleAppearance['subtitle_color'], string> = {
  white: 'subtitleColor.white',
  yellow: 'subtitleColor.yellow',
  cyan: 'subtitleColor.cyan',
  green: 'subtitleColor.green',
}

const BACKGROUND_LABELS: Record<SubtitleAppearance['subtitle_background'], string> = {
  translucent: 'subtitleBackground.translucent',
  outline: 'subtitleBackground.outline',
  solid: 'subtitleBackground.solid',
}

type AppearanceField = keyof SubtitleAppearance

const appearanceChoices: Record<AppearanceField, { title: string; options: Option[] }> = {
  subtitle_size: { title: 'account.subtitleSize', options: SUBTITLE_SIZES.map((value) => ({ value, label: SIZE_LABELS[value] })) },
  subtitle_color: { title: 'account.subtitleColor', options: SUBTITLE_COLORS.map((value) => ({ value, label: COLOR_LABELS[value] })) },
  subtitle_background: { title: 'account.subtitleBackground', options: SUBTITLE_BACKGROUNDS.map((value) => ({ value, label: BACKGROUND_LABELS[value] })) },
}

function languageOptions(languages: LanguageCount[]): Option[] {
  return languages.map((entry) => ({ value: entry.language, label: `${languageName(entry.language) || entry.language} (${entry.count})` }))
}

export default function LanguageSection({ account, onCommit }: { account: AccountDetails; onCommit: (patch: Partial<AccountDetails>) => void }) {
  const [languages, setLanguages] = useState<{ audio: LanguageCount[]; subtitle: LanguageCount[] } | null>(null)
  const { prefs, change } = useUserPreferences()
  const subtitles = account.preferred_subtitle_language

  useEffect(() => {
    let cancelled = false
    getMediaLanguages()
      .then((next) => {
        if (!cancelled) setLanguages(next)
      })
      .catch(() => {
        if (!cancelled) setLanguages({ audio: [], subtitle: [] })
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <View style={styles.page}>
      <Section title={t('userSettings.languages')}>
        <ChoiceRow
          title={t('common.audio')}
          options={[
            { value: '', label: t('lang.auto') },
            { value: ORIGINAL_AUDIO, label: t('common.originalLanguage') },
            ...languageOptions(languages?.audio ?? []),
          ]}
          selected={account.preferred_audio_language ?? ''}
          value={preferredAudioLabel(account.preferred_audio_language)}
          loading={languages === null}
          onSelect={(value) => onCommit({ preferred_audio_language: value || null })}
        />
        <ChoiceRow
          title={t('common.subtitles')}
          options={[{ value: '', label: t('player.subtitlesOff') }, ...languageOptions(languages?.subtitle ?? [])]}
          selected={subtitles ?? ''}
          value={subtitles ? languageName(subtitles) || subtitles : t('player.subtitlesOff')}
          loading={languages === null}
          onSelect={(value) => onCommit({ preferred_subtitle_language: value || null })}
        />
        <ListRow
          title={t('userSettings.subtitlesForeignAudio')}
          subtitle={t('userSettings.subtitlesForeignAudioHint')}
          disabled={!account.preferred_audio_language}
          toggle={{ value: account.subtitles_when_foreign_audio, onChange: (value) => onCommit({ subtitles_when_foreign_audio: value }) }}
        />
      </Section>
      {prefs ? (
        <Section title={t('account.subtitleAppearanceHeading')} footnote={t('account.subtitleAppearanceHint')}>
          <View style={styles.preview}>
            <SubtitlePreview appearance={prefs} />
          </View>
          {(Object.keys(appearanceChoices) as AppearanceField[]).map((field) => (
            <ChoiceRow
              key={field}
              title={t(appearanceChoices[field].title)}
              options={appearanceChoices[field].options.map((option) => ({ value: option.value, label: t(option.label) }))}
              selected={prefs[field]}
              onSelect={(value) => void change({ [field]: value })}
            />
          ))}
        </Section>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
  preview: { paddingHorizontal: space.lg, paddingVertical: space.md },
})
