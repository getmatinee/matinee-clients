// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Download picker of a series with quality, audio language and the seasons and episodes to fetch, as the web download dialog has it

import { useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { episodeName, formatEpisodeNumber } from '../../../episodeTitle'
import { t } from '../../../i18n'
import { downloadProgressLabel, useFileDownloadState, useOfflineItem } from '../../../offline'
import { seasonLabel } from '../../../seasons'
import type { SeriesEpisode, SeriesSeason } from '../../api/video'
import { hitSlop, space, touchTarget } from '../../theme'
import { useColors } from '../../ThemeContext'
import Button, { ripples } from '../Button'
import Icon, { type IconName } from '../Icon'
import ListRow from '../ListRow'
import Sheet from '../Sheet'
import Txt from '../Txt'
import { seriesDownloadRequest, type SeriesBaseRequest } from '../video/videoTitles'
import { cancelItem, offeredActions, removeItem, retryItem } from './downloadFlows'
import { downloadEpisodesLabel } from './downloadText'
import { startDownload } from './EpisodeDownloadRow'
import {
  heldFiles,
  heldLabel,
  initialSelection,
  languageProbe,
  offersUnwatched,
  openingQuality,
  seasonCount,
  seasonEpisodes,
  seasonSelectable,
  seasonState,
  selectedEpisodes,
  selectUnwatched,
  storedLanguage,
  storedVariant,
  toggleEpisode,
  toggleSeason,
  type SeasonState,
  type Selection,
} from './episodePicker'
import { useAudioLanguages } from './useAudioLanguages'
import VariantRows, { PickerHeading } from './VariantRows'

const NOTHING: Selection = new Set()

const BOXES: Record<SeasonState, IconName> = { none: 'square', some: 'minus-square', all: 'check-square' }

// episodeFileId is the episode whose row opened the picker, and watched reads the page's episode states
export default function SeriesDownloadSheet({
  visible,
  onClose,
  base,
  seasons,
  newestFirst,
  activeSeason,
  episodeFileId,
  watched,
}: {
  visible: boolean
  onClose: () => void
  base: SeriesBaseRequest
  seasons: SeriesSeason[]
  newestFirst?: boolean
  activeSeason: number | null
  episodeFileId?: string
  watched: (mediaFileId: string) => boolean
}) {
  const item = useOfflineItem(base.mediaId)
  const held = useMemo(() => heldFiles(item), [item])
  const variant = useMemo(() => storedVariant(item), [item])
  const offered = useMemo(() => seasons.filter((season) => seasonEpisodes(season).length > 0), [seasons])
  const [maxHeight, setMaxHeight] = useState(0)
  const [selection, setSelection] = useState<Selection>(NOTHING)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set())
  const { languages, audioLang, setAudioLang } = useAudioLanguages(languageProbe(offered, activeSeason, episodeFileId), visible)

  // Seeded once per opening, so a file that lands while the sheet is open leaves the ticks alone
  useEffect(() => {
    if (!visible) return
    setMaxHeight(openingQuality(variant))
    setSelection(initialSelection(offered, activeSeason, held, episodeFileId))
    setExpanded(new Set(activeSeason == null ? [] : [activeSeason]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, episodeFileId])

  useEffect(() => {
    const stored = storedLanguage(languages, variant)
    if (stored) setAudioLang(stored)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [languages])

  const picked = selectedEpisodes(offered, selection)
  const actions = offeredActions(item)

  const download = () => {
    const request = seriesDownloadRequest(base, picked, { maxHeight, audioLang: audioLang || undefined })
    if (!request) return
    onClose()
    startDownload(request)
  }

  const toggleExpanded = (seasonNumber: number) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (!next.delete(seasonNumber)) next.add(seasonNumber)
      return next
    })
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('offline.optionsTitle')}
      footer={
        <View style={styles.footer}>
          <Button label={downloadEpisodesLabel(t, picked.length)} icon="download" disabled={picked.length === 0} onPress={download} />
          {item && actions.length > 0 ? (
            <View style={styles.actions}>
              {actions.includes('cancel') ? (
                <Button label={t('offline.cancelDownload')} icon="x" kind="secondary" compact style={styles.action} onPress={() => void cancelItem(item, onClose)} />
              ) : null}
              {actions.includes('retry') ? (
                <Button
                  label={t('offline.retry')}
                  icon="refresh-cw"
                  kind="secondary"
                  compact
                  style={styles.action}
                  onPress={() => {
                    onClose()
                    void retryItem(item)
                  }}
                />
              ) : null}
              {actions.includes('remove') ? (
                <Button label={t('common.remove')} icon="trash-2" kind="secondary" compact style={styles.action} onPress={() => void removeItem(item, onClose)} />
              ) : null}
            </View>
          ) : null}
        </View>
      }
    >
      <Txt variant="secondary" numberOfLines={2} style={styles.subtitle}>{base.title}</Txt>
      <VariantRows maxHeight={maxHeight} onMaxHeight={setMaxHeight} languages={languages} audioLang={audioLang} onAudioLang={setAudioLang} />
      <PickerHeading>{t('offline.seasonsHeading')}</PickerHeading>
      {offered.map((season) => {
        const open = expanded.has(season.season_number)
        return (
          <View key={season.id}>
            <SeasonRow
              name={seasonLabel(t, season.season_number, newestFirst)}
              state={seasonState(season, selection, held)}
              selectable={seasonSelectable(season, held)}
              count={seasonCount(season, selection)}
              open={open}
              onToggle={() => setSelection((current) => toggleSeason(season, current, held))}
              onExpand={() => toggleExpanded(season.season_number)}
              onUnwatched={
                offersUnwatched(season, held, watched)
                  ? () => setSelection((current) => selectUnwatched(season, current, held, watched))
                  : undefined
              }
            />
            {open
              ? seasonEpisodes(season).map((episode) => {
                const fileId = episode.media_file_id!
                return (
                  <EpisodePick
                    key={episode.id}
                    mediaId={base.mediaId}
                    episode={episode}
                    held={held.has(fileId)}
                    ticked={selection.has(fileId)}
                    onToggle={() => setSelection((current) => toggleEpisode(current, fileId, held))}
                  />
                )
              })
              : null}
          </View>
        )
      })}
    </Sheet>
  )
}

// Unwatched sits beside the expanding row instead of inside it, so a screen reader reaches it on its own
function SeasonRow({ name, state, selectable, count, open, onToggle, onExpand, onUnwatched }: {
  name: string
  state: SeasonState
  selectable: boolean
  count: { selected: number; total: number }
  open: boolean
  onToggle: () => void
  onExpand: () => void
  onUnwatched?: () => void
}) {
  return (
    <View style={styles.seasonRow}>
      <Pressable
        onPress={selectable ? onToggle : undefined}
        hitSlop={hitSlop}
        accessibilityRole="checkbox"
        accessibilityLabel={name}
        accessibilityState={{ checked: state === 'some' ? 'mixed' : state === 'all', disabled: !selectable }}
        style={styles.box}
      >
        <Icon name={BOXES[state]} size={22} color={!selectable ? 'textSubtle' : state === 'none' ? 'textMuted' : 'primaryText'} />
      </Pressable>
      <View style={styles.grow}>
        <ListRow
          title={name}
          subtitle={t('offline.episodesSelected', { selected: count.selected, total: count.total })}
          trailing={<Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color="textSubtle" />}
          onPress={onExpand}
        />
      </View>
      {onUnwatched ? (
        <Button
          label={t('offline.selectUnwatched')}
          kind="ghost"
          compact
          accessibilityLabel={`${t('offline.selectUnwatched')}, ${name}`}
          onPress={onUnwatched}
        />
      ) : null}
    </View>
  )
}

// Held episodes keep their tick and show where their own download stands instead of taking a tap
function EpisodePick({ mediaId, episode, held, ticked, onToggle }: {
  mediaId: string
  episode: SeriesEpisode
  held: boolean
  ticked: boolean
  onToggle: () => void
}) {
  const colors = useColors()
  const state = useFileDownloadState(mediaId, episode.media_file_id ?? undefined)
  const reason = state.kind === 'waiting' && state.reason ? downloadProgressLabel({ status: 'queued', reason: state.reason }) : ''
  const status = heldLabel(t, state, reason)
  const number = formatEpisodeNumber(episode.episode_number)
  const name = episodeName(episode.title) ?? t('seriesDetail.episodeNumber', { number: episode.episode_number })
  const checked = held || ticked
  return (
    <Pressable
      onPress={held ? undefined : onToggle}
      accessibilityRole="checkbox"
      accessibilityLabel={[number, name, status].filter(Boolean).join(', ')}
      accessibilityState={{ checked, disabled: held }}
      android_ripple={held ? undefined : { color: colors.fill2 }}
      style={({ pressed }) => [styles.episode, pressed && !held && !ripples && { backgroundColor: colors.fill }]}
    >
      <Icon name={checked ? 'check-square' : 'square'} size={20} color={held ? 'textSubtle' : checked ? 'primaryText' : 'textMuted'} />
      <Txt variant="caption" tabular>{number}</Txt>
      <View style={styles.grow}>
        <Txt variant="body" numberOfLines={2}>{name}</Txt>
        {status ? <Txt variant="caption" color={state.kind === 'failed' ? 'danger' : undefined}>{status}</Txt> : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  subtitle: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  grow: { flex: 1 },
  seasonRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.sm, paddingRight: space.xs },
  box: { width: touchTarget, height: touchTarget, alignItems: 'center', justifyContent: 'center' },
  episode: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.xxl + space.lg, paddingRight: space.lg, paddingVertical: space.sm },
  footer: { gap: space.sm },
  actions: { flexDirection: 'row', gap: space.sm },
  action: { flex: 1 },
})
