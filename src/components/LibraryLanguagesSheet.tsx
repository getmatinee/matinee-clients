// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Audio and subtitle language of one library, each opening its own list

import { INHERIT, ORIGINAL_AUDIO, type LanguageKind } from './LanguagePicker'
import MenuRow from './MenuRow'
import SideSheet, { SheetList, sheetStyles } from './SideSheet'
import Txt from './Txt'
import { useBackHandler } from '../hooks/useBackHandler'
import { t } from '../i18n'
import { languageName } from '../trackLanguage'

function chosen(kind: LanguageKind, language: string | null): string {
  if (language == null) return ''
  if (language === INHERIT || (kind === 'audio' && language === '')) return t('userSettings.libraryInherit')
  if (language === '') return t('player.subtitlesOff')
  return language === ORIGINAL_AUDIO ? t('common.originalLanguage') : languageName(language)
}

export default function LibraryLanguagesSheet({ audio, subtitle, onOpen, onClose }: {
  audio: string | null
  subtitle: string | null
  onOpen: (kind: LanguageKind) => void
  onClose: () => void
}) {
  useBackHandler(() => {
    onClose()
    return true
  })
  return (
    <SideSheet>
      <Txt variant="section" style={sheetStyles.heading}>
        {t('userSettings.languages')}
      </Txt>
      <SheetList>
        <MenuRow label={t('userSettings.preferredAudio')} value={chosen('audio', audio)} onPress={() => onOpen('audio')} hasTVPreferredFocus />
        <MenuRow label={t('userSettings.preferredSubtitles')} value={chosen('subtitle', subtitle)} onPress={() => onOpen('subtitle')} />
      </SheetList>
    </SideSheet>
  )
}
