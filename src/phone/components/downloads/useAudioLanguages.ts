// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Audio languages a file offers for a download, and the chosen one, preselected from the server default, the app language and the file's own default

import { useEffect, useState } from 'react'
import { getMediaFileTracks } from '../../../api'
import { getLanguageTag } from '../../../i18n'
import { preferredAudioLanguage, uniqueLanguages } from './downloadText'

// Languages are null while loading and load again each time active turns true. An empty list means the file names none or could not be asked
export function useAudioLanguages(mediaFileId: string | undefined, active: boolean) {
  const [languages, setLanguages] = useState<string[] | null>(null)
  const [audioLang, setAudioLang] = useState('')

  useEffect(() => {
    if (!active) return
    setLanguages(null)
    setAudioLang('')
    if (!mediaFileId) {
      setLanguages([])
      return
    }
    let cancelled = false
    getMediaFileTracks(mediaFileId)
      .then((tracks) => {
        if (cancelled) return
        const available = uniqueLanguages(tracks.audioTracks.map((track) => track.language))
        const fileDefault = tracks.audioTracks.find((track) => track.default_track)?.language
        setLanguages(available)
        setAudioLang(preferredAudioLanguage(available, [tracks.defaults.audioLanguage, getLanguageTag(), fileDefault]))
      })
      .catch(() => {
        if (!cancelled) setLanguages([])
      })
    return () => {
      cancelled = true
    }
  }, [active, mediaFileId])

  return { languages, audioLang, setAudioLang }
}
