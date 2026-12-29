// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Video player sheet for audio track, subtitle and quality selection, the subtitle timing and the autoplay toggle

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import MenuRow from '../MenuRow'
import SideSheet, { MenuTab, SheetList, sheetStyles } from '../SideSheet'
import { t } from '../../i18n'
import { qualityCeiling, rungsBelow } from '../../qualityRungs'
import { formatSubtitleOffset } from '../../subtitleCues'
import type { TrackOption } from '../../trackLanguage'
import { colors, space } from '../../theme'
import { dp } from '../../scale'
import Txt from '../Txt'

export type TrackMenuSection = 'audio' | 'subtitles' | 'quality'

const sectionLabels: Record<TrackMenuSection, string> = { audio: 'common.audio', subtitles: 'common.subtitles', quality: 'common.quality' }

export default function TrackMenu({
  initialSection,
  quality,
  serverHeight,
  trackHeight,
  playingHeight,
  directPlay,
  onSelectQuality,
  audioOptions,
  selectedAudioKey,
  onSelectAudio,
  textOptions,
  selectedTextKey,
  onSelectText,
  timing,
  subtitleOffsetMs,
  onStepOffset,
  onResetOffset,
  autoplay,
  onToggleAutoplay,
}: {
  initialSection: TrackMenuSection
  quality: string
  serverHeight: number | null
  trackHeight: number | null
  playingHeight: number | null
  directPlay: boolean
  onSelectQuality: (quality: string) => void
  audioOptions: TrackOption[]
  selectedAudioKey: string
  onSelectAudio: (key: string) => void
  textOptions: TrackOption[]
  selectedTextKey: string
  onSelectText: (key: string) => void
  timing: 'text' | 'bitmap' | null
  subtitleOffsetMs: number
  onStepOffset: (steps: number) => void
  onResetOffset: () => void
  autoplay: boolean
  onToggleAutoplay?: () => void
}) {
  const [section, setSection] = useState<TrackMenuSection>(initialSection)
  const rungs = rungsBelow(qualityCeiling({ serverHeight, trackHeight, playingHeight, quality, directPlay }))
  // Focus starts on the choice in use, or on the first row when the list does not hold it
  const listed = (key: string, options: TrackOption[]) => options.some((option) => option.key === key)

  return (
    <SideSheet>
      <View style={sheetStyles.tabs}>
        {(['audio', 'subtitles', 'quality'] as TrackMenuSection[]).map((tab) => (
          <MenuTab key={tab} label={t(sectionLabels[tab])} active={section === tab} onPress={() => setSection(tab)} />
        ))}
      </View>

      <SheetList>
        {section === 'quality' && (
          <>
            {playingHeight != null && (
              <Txt variant="caption" style={styles.nowPlaying}>
                {t(directPlay ? 'quality.direct' : 'quality.transcoded', {
                  height: String(playingHeight),
                })}
              </Txt>
            )}
            {/* No "auto" row, because a session quality only ever meant the original */}
            <MenuRow
              label={t('quality.original')}
              active={quality === 'original'}
              hasTVPreferredFocus={!rungs.some((rung) => rung.value === quality)}
              onPress={() => onSelectQuality('original')}
            />
            {rungs.map((rung) => (
              <MenuRow
                key={rung.value}
                label={rung.value}
                active={quality === rung.value}
                hasTVPreferredFocus={quality === rung.value}
                onPress={() => onSelectQuality(rung.value)}
              />
            ))}
            {onToggleAutoplay && (
              <>
                <View style={styles.divider} />
                <MenuRow label={t('tv.playerAutoplay')} active={autoplay} onPress={onToggleAutoplay} />
              </>
            )}
          </>
        )}

        {/* No "auto" row, since on a given file it resolves to one concrete track and would hide which language plays */}
        {section === 'audio' &&
          audioOptions.map((option, listIndex) => (
            <MenuRow
              key={option.key}
              label={option.label}
              active={selectedAudioKey === option.key}
              hasTVPreferredFocus={listed(selectedAudioKey, audioOptions) ? selectedAudioKey === option.key : listIndex === 0}
              onPress={() => onSelectAudio(option.key)}
            />
          ))}

        {section === 'subtitles' && (
          <>
            <MenuRow
              label={t('player.subtitlesOff')}
              active={selectedTextKey === ''}
              hasTVPreferredFocus={!listed(selectedTextKey, textOptions)}
              onPress={() => onSelectText('')}
            />
            {textOptions.map((option) => (
              <MenuRow
                key={option.key}
                label={option.label}
                active={selectedTextKey === option.key}
                hasTVPreferredFocus={selectedTextKey === option.key}
                onPress={() => onSelectText(option.key)}
              />
            ))}
            {timing && <View style={styles.divider} />}
            {timing === 'text' && (
              <>
                <View style={styles.timingHeading}>
                  <Txt variant="caption">{t('player.subtitleTiming')}</Txt>
                  <Txt weight="semibold" color="text" tabular>
                    {formatSubtitleOffset(subtitleOffsetMs)}
                  </Txt>
                </View>
                <MenuRow label={t('player.subtitlesEarlier')} onPress={() => onStepOffset(-1)} />
                <MenuRow label={t('player.subtitlesLater')} onPress={() => onStepOffset(1)} />
                <MenuRow label={t('player.subtitleTimingReset')} onPress={onResetOffset} />
              </>
            )}
            {timing === 'bitmap' && (
              <Txt variant="caption" style={styles.timingHeading}>
                {t('player.subtitleTimingBitmap')}
              </Txt>
            )}
          </>
        )}
      </SheetList>

    </SideSheet>
  )
}

const styles = StyleSheet.create({
  nowPlaying: { marginBottom: space.sm },
  divider: { height: dp(1), backgroundColor: colors.border, marginVertical: space.sm },
  timingHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.md, paddingVertical: space.xs },
})
