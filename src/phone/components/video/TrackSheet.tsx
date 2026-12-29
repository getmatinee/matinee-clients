// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Audio, subtitle and quality choice of the video player as a panel inside the player, since a modal would turn a landscape player upright on iOS

import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { formatDuration } from '../../../format'
import { t } from '../../../i18n'
import { qualityCeiling, rungsBelow } from '../../../qualityRungs'
import type { TrickplayPreview } from '../../../trickplay'
import type { TrackOption } from '../../../trackLanguage'
import { radius, space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Button from '../Button'
import IconButton from '../IconButton'
import ListRow from '../ListRow'
import Pill from '../Pill'
import Txt from '../Txt'
import SpriteFrame from './SpriteFrame'

export type TrackSection = 'chapters' | 'audio' | 'subtitles' | 'quality'

const sectionLabels: Record<TrackSection, string> = {
  chapters: 'player.chapters',
  audio: 'common.audio',
  subtitles: 'common.subtitles',
  quality: 'common.quality',
}

const CHAPTER_FRAME = 96

export interface ChapterEntry {
  title: string
  start: number
  thumbnail: TrickplayPreview | null
}

export default function TrackSheet({
  section,
  onSection,
  onClose,
  quality,
  serverHeight,
  trackHeight,
  playingHeight,
  directPlay,
  local,
  onSelectQuality,
  audioOptions,
  selectedAudioKey,
  onSelectAudio,
  textOptions,
  selectedTextKey,
  onSelectText,
  autoplay,
  onToggleAutoplay,
  subtitleTiming,
  onShiftSubtitles,
  chapters,
  currentChapter,
  onSelectChapter,
}: {
  section: TrackSection
  onSection: (section: TrackSection) => void
  onClose: () => void
  quality: string
  serverHeight: number | null
  trackHeight: number | null
  playingHeight: number | null
  directPlay: boolean
  local: boolean
  onSelectQuality: (quality: string) => void
  audioOptions: TrackOption[]
  selectedAudioKey: string
  onSelectAudio: (key: string) => void
  textOptions: TrackOption[]
  selectedTextKey: string
  onSelectText: (key: string) => void
  autoplay: boolean
  onToggleAutoplay?: () => void
  subtitleTiming: string | null
  onShiftSubtitles: (steps: number) => void
  chapters: ChapterEntry[]
  currentChapter: number
  onSelectChapter: (index: number) => void
}) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const landscape = width > height
  const ceiling = qualityCeiling({ serverHeight, trackHeight, playingHeight, quality, directPlay })
  const panel = landscape
    ? [styles.side, { width: Math.min(380, width * 0.5), paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md, paddingRight: insets.right }]
    : [styles.bottom, { maxHeight: height * 0.6, paddingBottom: insets.bottom + space.md }]

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.dismiss')} />
      <View style={[panel, { backgroundColor: colors.surface }]}>
        <View style={styles.tabs} accessibilityRole="tablist">
          {(Object.keys(sectionLabels) as TrackSection[]).filter((tab) => tab !== 'chapters' || chapters.length > 1).map((tab) => (
            <Pill key={tab} label={t(sectionLabels[tab])} selected={section === tab} onPress={() => onSection(tab)} />
          ))}
        </View>
        <ScrollView bounces={false}>
          {section === 'chapters' && chapters.map((chapter, index) => (
            <ListRow
              key={`${chapter.start}-${index}`}
              title={chapter.title}
              subtitle={formatDuration(chapter.start)}
              leading={<SpriteFrame preview={chapter.thumbnail} width={CHAPTER_FRAME} />}
              selected={index === currentChapter}
              onPress={() => onSelectChapter(index)}
            />
          ))}
          {section === 'audio' && audioOptions.map((option) => (
            <ListRow key={option.key} title={option.label} selected={selectedAudioKey === option.key} onPress={() => onSelectAudio(option.key)} />
          ))}
          {section === 'subtitles' ? (
            <>
              <ListRow title={t('player.subtitlesOff')} selected={selectedTextKey === ''} onPress={() => onSelectText('')} />
              {textOptions.map((option) => (
                <ListRow key={option.key} title={option.label} selected={selectedTextKey === option.key} onPress={() => onSelectText(option.key)} />
              ))}
              {subtitleTiming === 'bitmap' ? (
                <Txt variant="caption" style={styles.timingNote}>{t('player.subtitleTimingBitmap')}</Txt>
              ) : subtitleTiming != null ? (
                <View style={[styles.timing, { borderTopColor: colors.border }]}>
                  <Txt variant="label">{t('player.subtitleTiming')}</Txt>
                  <View style={styles.timingRow}>
                    <IconButton icon="minus" label={t('player.subtitlesEarlier')} filled onPress={() => onShiftSubtitles(-1)} />
                    <Txt variant="body" tabular style={styles.timingValue} accessibilityLiveRegion="polite">{subtitleTiming}</Txt>
                    <IconButton icon="plus" label={t('player.subtitlesLater')} filled onPress={() => onShiftSubtitles(1)} />
                    <Button label={t('player.subtitleTimingReset')} kind="ghost" compact onPress={() => onShiftSubtitles(0)} />
                  </View>
                </View>
              ) : null}
            </>
          ) : null}
          {section === 'quality' ? (
            <>
              {playingHeight != null ? (
                <Txt variant="caption" style={styles.note}>
                  {t(directPlay ? 'quality.direct' : 'quality.transcoded', { height: playingHeight })}
                </Txt>
              ) : null}
              {local ? null : (
                <>
                  <ListRow title={t('quality.original')} selected={quality === 'original'} onPress={() => onSelectQuality('original')} />
                  {rungsBelow(ceiling).map((rung) => (
                    <ListRow key={rung.value} title={rung.value} selected={quality === rung.value} onPress={() => onSelectQuality(rung.value)} />
                  ))}
                </>
              )}
              {onToggleAutoplay ? (
                <View style={[styles.divider, { borderTopColor: colors.border }]}>
                  <ListRow title={t('player.autoplayNext')} toggle={{ value: autoplay, onChange: onToggleAutoplay }} />
                </View>
              ) : null}
            </>
          ) : null}
        </ScrollView>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  side: { position: 'absolute', top: 0, right: 0, bottom: 0, borderTopLeftRadius: radius.dialog, borderBottomLeftRadius: radius.dialog },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: radius.dialog, borderTopRightRadius: radius.dialog, paddingTop: space.md },
  tabs: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  note: { paddingHorizontal: space.lg, paddingBottom: space.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: space.sm },
  timing: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: space.sm, paddingTop: space.md, paddingHorizontal: space.lg, gap: space.xs },
  timingRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  timingValue: { minWidth: 72, textAlign: 'center' },
  timingNote: { paddingHorizontal: space.lg, paddingTop: space.md },
})
