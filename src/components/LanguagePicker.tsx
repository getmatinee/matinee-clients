// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sheet for choosing a preferred audio or subtitle language

import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet } from 'react-native'
import { getMediaLanguages, LanguageCount } from '../api'
import { t } from '../i18n'
import { colors, space } from '../theme'
import { languageName } from '../trackLanguage'
import { useBackHandler } from '../hooks/useBackHandler'
import MenuRow from './MenuRow'
import SideSheet, { SheetList, sheetStyles } from './SideSheet'
import Txt from './Txt'

export type LanguageKind = 'audio' | 'subtitle'
export const ORIGINAL_AUDIO = 'original'
export const INHERIT = 'inherit'

// Selected is null while the caller still loads the choice in use
export default function LanguagePicker({
  kind,
  variant = 'account',
  selected,
  onSelect,
  onClose,
}: {
  kind: LanguageKind
  variant?: 'account' | 'library'
  selected: string | null
  onSelect: (language: string) => void
  onClose: () => void
}) {
  const [languages, setLanguages] = useState<LanguageCount[] | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const inListRef = useRef(false)

  useEffect(() => {
    let alive = true
    inListRef.current = false
    setLanguages(null)
    setError('')
    getMediaLanguages()
      .then((all) => {
        if (alive) setLanguages(kind === 'audio' ? all.audio : all.subtitle)
      })
      .catch((err: any) => {
        if (!alive) return
        setLanguages([])
        setError(err?.message || t('common.error'))
      })
    return () => {
      alive = false
    }
  }, [kind, attempt])

  useBackHandler(() => {
    onClose()
    return true
  })

  const choose = (language: string) => {
    onSelect(language)
    onClose()
  }

  const fixedRows: { value: string; label: string }[] = []
  if (variant === 'library') fixedRows.push({ value: kind === 'audio' ? '' : INHERIT, label: t('userSettings.libraryInherit') })
  if (kind === 'subtitle') fixedRows.push({ value: '', label: t('player.subtitlesOff') })
  else if (variant === 'account') fixedRows.push({ value: '', label: t('lang.auto') })
  if (kind === 'audio') fixedRows.push({ value: ORIGINAL_AUDIO, label: t('common.originalLanguage') })
  const chosen = kind === 'audio' && selected === INHERIT ? '' : selected
  const choiceLoading = chosen == null || (languages == null && !fixedRows.some((row) => row.value === chosen))

  // The row in use takes the focus even when it loads late, unless the viewer already moved into the list
  const choiceRow = (value: string, label: string) => (
    <MenuRow
      key={value}
      label={label}
      active={chosen === value}
      hasTVPreferredFocus={chosen === value && !inListRef.current}
      onFocus={() => {
        inListRef.current = true
      }}
      onPress={() => choose(value)}
    />
  )

  return (
    <SideSheet>
      <Txt variant="section" style={sheetStyles.heading}>
        {t(kind === 'audio' ? 'userSettings.preferredAudio' : 'userSettings.preferredSubtitles')}
      </Txt>
      <SheetList>
        {fixedRows.map((row) => choiceRow(row.value, row.label))}
        {languages == null && <ActivityIndicator color={colors.primaryLight} />}
        {error !== '' && (
          <>
            <Txt variant="caption" color="error" style={styles.error}>
              {error}
            </Txt>
            <MenuRow label={t('common.retry')} onPress={() => setAttempt((n) => n + 1)} />
          </>
        )}
        {(languages ?? []).map((entry) => choiceRow(entry.language, `${languageName(entry.language)} (${entry.count})`))}
      </SheetList>
      <MenuRow label={t('common.cancel')} onPress={onClose} hasTVPreferredFocus={choiceLoading} />
    </SideSheet>
  )
}

const styles = StyleSheet.create({
  error: { paddingHorizontal: space.md, paddingVertical: space.sm },
})
