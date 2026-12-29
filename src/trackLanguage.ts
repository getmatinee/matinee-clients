// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Track language naming and preselection for the player

import { t } from './i18n'
import type { MediaFileAudioTrack, MediaFileSubtitleTrack } from './api'
import { BIBLIOGRAPHIC_TO_TERMINOLOGIC, CHANNEL_LAYOUT_LABELS, LANGUAGE_ALIASES, LANGUAGE_NAMES } from './trackLanguages.generated'

const CHANNEL_TITLE = /^(stereo|surround|5\.1|7\.1|dolby|aac|ac-?3|dts|pcm|mono)/i

function languageTag(code?: string | null): string {
  if (!code) return ''
  const trimmed = code.trim().toLowerCase().replace(/_/g, '-')
  if (!trimmed || trimmed === 'und') return ''
  const [base, ...rest] = trimmed.split('-')
  return [BIBLIOGRAPHIC_TO_TERMINOLOGIC[base] ?? base, ...rest].join('-')
}

export function languageKey(code?: string | null): string {
  const base = languageTag(code).split('-')[0] ?? ''
  if (!base) return ''
  try {
    // Canonicalizes the three-letter forms onto their two-letter equivalent. Hermes has no Intl.Locale and takes the generated aliases instead
    return new Intl.Locale(base).language || base
  } catch {
    return LANGUAGE_ALIASES[base] ?? base
  }
}

export function languageName(code?: string | null): string {
  const tag = languageTag(code)
  if (!tag) return ''
  try {
    const named = new Intl.DisplayNames([tag], { type: 'language' }).of(tag)
    if (named && named.toLowerCase() !== tag.toLowerCase()) return named
  } catch {
  }
  const own = LANGUAGE_NAMES[languageKey(tag)]
  if (own) return own
  return tag.length <= 3 ? tag.toUpperCase() : code!.trim()
}

export function channelLabel(channels?: string | null): string {
  if (!channels) return ''
  const layout = channels.trim().toLowerCase().replace(/\(.*\)$/, '')
  return CHANNEL_LAYOUT_LABELS[layout] ?? layout.toUpperCase()
}

function trackLabel(language?: string | null, channels?: string | null, title?: string | null): string {
  const layout = channelLabel(channels)
  const suffix = layout ? ` ${layout}` : ''
  const name = languageName(language)
  if (name) return name + suffix
  const plain = title?.trim() ?? ''
  return plain && !CHANNEL_TITLE.test(plain) ? plain + suffix : plain
}

export interface PlayerTrack {
  index: number
  language?: string
  title?: string
  selected?: boolean
}

// Only audio carries a selection for the native player, since both apps draw text subtitles themselves and burn bitmap ones in
export interface TrackOption {
  key: string
  label: string
  language: string
  isDefault: boolean
  forced?: boolean
  streamIndex?: number
  burnSubtitleIndex?: number
  selection?: { type: string; value?: string | number }
}

// Already filtered by the server to the direct play subtitles a player can actually show
export interface ServerSubtitle {
  index: number
  language: string
  title: string
  forced?: boolean
}

// Duplicate-language tracks require the native index to distinguish forced tracks and commentary
function selectionFor(track: PlayerTrack, siblings: PlayerTrack[]): NonNullable<TrackOption['selection']> {
  const key = languageKey(track.language)
  const unique = key !== '' && siblings.filter((other) => languageKey(other.language) === key).length === 1
  if (unique) return { type: 'language', value: track.language }
  return { type: 'index', value: track.index }
}

// Downloads often keep only the chosen language of a source with several, so the source rows pair with the file's tracks by language and not by position
function downloadedRows(tracks: PlayerTrack[], apiTracks: MediaFileAudioTrack[], audioLang?: string): Array<MediaFileAudioTrack | undefined> {
  const kept = languageKey(audioLang)
  if (tracks.length === 1 && kept && [kept, ''].includes(languageKey(tracks[0].language))) {
    // Where the source lacks the language the server renders its default track, and among several of one language it keeps the default one
    const rows = apiTracks.filter((row) => languageKey(row.language) === kept)
    if (rows.length > 0 || apiTracks.length === 0) return [rows.find((row) => row.default_track) ?? rows[0] ?? { language: audioLang }]
  }
  if (tracks.length >= apiTracks.length) return apiTracks
  const taken = new Set<MediaFileAudioTrack>()
  return tracks.map((track) => {
    const key = languageKey(track.language)
    const row = key ? apiTracks.find((candidate) => !taken.has(candidate) && languageKey(candidate.language) === key) : undefined
    if (row) taken.add(row)
    return row
  })
}

// Download is set when the player opened a file on the device rather than a stream
export function buildAudioOptions(tracks: PlayerTrack[], apiTracks?: MediaFileAudioTrack[], download?: { audioLang?: string }): TrackOption[] {
  const rows = download ? downloadedRows(tracks, apiTracks ?? [], download.audioLang) : apiTracks
  return tracks.map((track, position) => {
    const api = rows?.[position]
    // The file's own row names the language first, the way the web player reads it
    const language = api?.language ?? track.language ?? ''
    return {
      key: `audio-${track.index}`,
      label: trackLabel(language, api?.channels, track.title) || t('player.audioTrackN', { n: position + 1 }),
      language,
      isDefault: api?.default_track ?? Boolean(track.selected),
      streamIndex: api?.track_index ?? undefined,
      selection: selectionFor(track, tracks),
    }
  })
}

export function buildSubtitleOptions({ renditions, fileTracks }: { renditions?: ServerSubtitle[]; fileTracks?: MediaFileSubtitleTrack[] } = {}): TrackOption[] {
  const subtitles = renditions ?? (fileTracks ?? []).filter((track) => track.playable && !track.burn_in).map((track, index) => ({
    index: track.track_index ?? index, language: track.language ?? '', title: track.title ?? '', forced: Boolean(track.forced_track),
  }))
  const text = subtitles.map((sub, position) => ({
    key: `sub-${sub.index}`,
    label: subtitleLabel(sub.language, sub.title, position, sub.forced),
    language: sub.language,
    isDefault: false,
    forced: Boolean(sub.forced),
  }))
  const bitmap = (fileTracks ?? []).filter((track) => track.playable && track.burn_in && track.track_index != null).map((track, position) => ({
    key: `burn:${track.track_index}`,
    label: subtitleLabel(track.language, track.title, position, track.forced_track),
    language: track.language ?? '',
    isDefault: false,
    forced: Boolean(track.forced_track),
    burnSubtitleIndex: track.track_index!,
  }))
  return [...text, ...bitmap]
}

// Marks a forced track only beside a language name, as the web player does
function subtitleLabel(language: string | null | undefined, title: string | null | undefined, position: number, forced?: boolean): string {
  const name = languageName(language)
  if (name) return forced ? `${name} (${t('subtitles.forced')})` : name
  return title || t('player.subtitleTrackN', { n: position + 1 })
}

// Empty means none, which for subtitles is the real answer "off"
export function optionForLanguage(options: TrackOption[], language: string, forced?: boolean): string {
  if (!language) return ''
  const key = languageKey(language)
  return options.find((option) => languageKey(option.language) === key && Boolean(option.forced) === Boolean(forced))?.key ?? ''
}

export function fallbackAudioOption(options: TrackOption[]): string {
  if (options.length === 0) return ''
  return (options.find((option) => option.isDefault) ?? options[0]).key
}

export function languageOfKey(options: TrackOption[], key: string): string {
  return options.find((option) => option.key === key)?.language ?? ''
}
