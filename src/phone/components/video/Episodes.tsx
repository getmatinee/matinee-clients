// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Season line and episode rows of the series page

import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { countText } from '../../../countText'
import { episodeName } from '../../../episodeTitle'
import { t } from '../../../i18n'
import { fileUnavailable } from '../../../mediaFiles'
import { downloadProgressLabel, useFileDownloadState, useLocalArtwork } from '../../../offline'
import { seasonLabel } from '../../../seasons'
import type { SeriesEpisode, SeriesSeason } from '../../api/video'
import { radius, space, touchTarget } from '../../theme'
import { useColors } from '../../ThemeContext'
import OptionSheet from '../account/OptionSheet'
import Artwork from '../Artwork'
import { heldLabel } from '../downloads/episodePicker'
import Icon from '../Icon'
import IconButton from '../IconButton'
import Pill from '../Pill'
import ProgressBar from '../ProgressBar'
import Txt from '../Txt'
import Overview from './Overview'

const STILL_WIDTH = 112

export function SeasonBar({ seasons, newestFirst, season, enabled, onSelect, onMenu }: {
  seasons: SeriesSeason[]
  newestFirst?: boolean
  season: SeriesSeason
  enabled: (season: SeriesSeason) => boolean
  onSelect: (seasonNumber: number) => void
  onMenu?: () => void
}) {
  const [open, setOpen] = useState(false)
  const label = seasonLabel(t, season.season_number, newestFirst)
  const count = countText(t, 'episodes', season.episodes?.length ?? 0)
  return (
    <View style={styles.bar}>
      {seasons.length > 1 ? (
        <>
          <Pill label={label} trailingIcon="chevron-down" role="button" onPress={() => setOpen(true)} />
          <Txt variant="caption" style={styles.count}>{count}</Txt>
        </>
      ) : <Txt variant="section" accessibilityRole="header" style={styles.count}>{count}</Txt>}
      {onMenu ? <IconButton icon="more-vertical" label={t('seriesDetail.seasonActions')} color="textMuted" onPress={onMenu} /> : null}
      <OptionSheet
        visible={open}
        title={t(newestFirst ? 'metadataEditor.yearPlaceholder' : 'common.season')}
        options={seasons.filter(enabled).map((item) => ({ value: String(item.season_number), label: seasonLabel(t, item.season_number, newestFirst) }))}
        selected={String(season.season_number)}
        onSelect={(value) => onSelect(Number(value))}
        onClose={() => setOpen(false)}
      />
    </View>
  )
}

export interface EpisodeState {
  watched: boolean
  progress: number
}

// Where the download of one episode stands, in words, and nothing for an episode that is not on this device
function DownloadState({ mediaId, mediaFileId }: { mediaId: string; mediaFileId: string }) {
  const state = useFileDownloadState(mediaId, mediaFileId)
  const reason = state.kind === 'waiting' && state.reason ? downloadProgressLabel({ status: 'queued', reason: state.reason }) : ''
  const text = heldLabel(t, state, reason)
  return text ? <Txt variant="caption" color={state.kind === 'failed' ? 'danger' : 'primaryText'} tabular>{text}</Txt> : null
}

export function EpisodeRow({
  seriesId,
  episode,
  state,
  online,
  downloaded,
  localStill,
  onPlay,
  onMenu,
}: {
  seriesId: string
  episode: SeriesEpisode
  state?: EpisodeState
  online: boolean
  downloaded: boolean
  localStill?: string
  onPlay: () => void
  onMenu: () => void
}) {
  const colors = useColors()
  const still = useLocalArtwork(online ? undefined : localStill)
  const name = episodeName(episode.title)
  const numberLabel = t('seriesDetail.episodeNumber', { number: episode.episode_number ?? 0 })
  const watched = Boolean(state?.watched)
  const progress = state?.progress ?? 0
  const unavailable = online && fileUnavailable(episode)
  const playable = Boolean(episode.media_file_id) && !unavailable && (online || downloaded)
  const minutes = episode.duration_minutes ? t('detailCommon.minutes', { count: episode.duration_minutes }) : null
  return (
    <Pressable
      onPress={playable ? onPlay : undefined}
      onLongPress={episode.media_file_id ? onMenu : undefined}
      accessibilityRole="button"
      accessibilityState={{ disabled: !playable }}
      accessibilityLabel={[
        numberLabel,
        name,
        minutes,
        watched ? t('detailCommon.watched') : null,
        downloaded ? t('offline.downloaded') : null,
        unavailable ? t('detailCommon.fileUnavailable') : null,
      ].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }, !playable && styles.dim]}
    >
      <View style={styles.top}>
        <View style={styles.still}>
          <Artwork path={still ? undefined : episode.still_url} uri={still} title={String(episode.episode_number ?? '')} shape="still" width={STILL_WIDTH} />
          {!watched && progress > 0 ? (
            <View style={styles.stillProgress}>
              <ProgressBar value={progress / 100} />
            </View>
          ) : null}
          {watched ? (
            <View style={[styles.check, { backgroundColor: colors.primary }]}>
              <Icon name="check" size={13} color="onPrimary" />
            </View>
          ) : null}
          {playable ? (
            <View style={[styles.playBadge, { backgroundColor: colors.scrim }]}>
              {/* The visual middle of a triangle sits left of its box, so the glyph moves right to look centered */}
              <View style={styles.playGlyph}>
                <Icon name="play" size={14} tint={colors.onPrimary} />
              </View>
            </View>
          ) : null}
        </View>
        <View style={styles.text}>
          <Txt variant="body" weight="semibold" numberOfLines={2}>{name ? `${episode.episode_number}. ${name}` : numberLabel}</Txt>
          <View style={styles.flags}>
            {minutes ? <Txt variant="caption" tabular>{minutes}</Txt> : null}
            {episode.media_file_id ? <DownloadState mediaId={seriesId} mediaFileId={episode.media_file_id} /> : null}
            {unavailable ? <Txt variant="caption" color="warning">{t('detailCommon.fileUnavailable')}</Txt> : null}
          </View>
        </View>
        {episode.media_file_id ? (
          <View style={styles.trailing}>
            <IconButton icon="more-vertical" label={t('seriesDetail.episodeActions', { episode: numberLabel })} color="textMuted" size={20} onPress={onMenu} />
          </View>
        ) : null}
      </View>
      {episode.overview ? (
        <View style={styles.overview}>
          <Overview text={episode.overview} lines={2} variant="secondary" toggleLabel={false} onLongPress={episode.media_file_id ? onMenu : undefined} />
        </View>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  bar: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.xs },
  count: { flex: 1 },
  row: { paddingLeft: space.lg, paddingRight: space.xs, paddingVertical: space.md, gap: space.sm },
  dim: { opacity: 0.45 },
  top: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  still: { width: STILL_WIDTH },
  stillProgress: { position: 'absolute', left: space.xs, right: space.xs, bottom: space.xs },
  playGlyph: { marginLeft: 2 },
  playBadge: { position: 'absolute', top: space.xs, left: space.xs, width: 24, height: 24, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: space.xxs },
  flags: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md },
  check: { position: 'absolute', top: space.xs, right: space.xs, width: 20, height: 20, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  trailing: { alignSelf: 'center' },
  overview: { paddingRight: space.md },
})
