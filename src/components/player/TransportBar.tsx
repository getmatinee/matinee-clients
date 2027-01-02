// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Row of playback control buttons under the video player's seek bar

import { memo, type Ref } from 'react'
import { StyleSheet, View, type PressableInstance } from 'react-native'
import IconButton from '../IconButton'
import { t } from '../../i18n'
import { SEEK_STEP_SECONDS } from '../../playerSeek'
import { focus, space } from '../../theme'
import { dp } from '../../scale'

function TransportBar({
  paused,
  focusable,
  focusClaim = 'playPause',
  hasPrev,
  hasNext,
  canGoToSeries = false,
  onPrev,
  onNext,
  onPlayPause,
  onSeekBack,
  onSeekForward,
  onOpenSettings,
  onOpenSubtitles,
  onOpenChapters,
  onGoToSeries,
  onFocusAny,
  playPauseRef,
}: {
  paused: boolean
  focusable: boolean
  focusClaim?: 'playPause' | 'settings' | 'chapters' | null
  hasPrev: boolean
  hasNext: boolean
  canGoToSeries?: boolean
  onPrev: () => void
  onNext: () => void
  onPlayPause: () => void
  onSeekBack: () => void
  onSeekForward: () => void
  onOpenSettings: () => void
  onOpenSubtitles: () => void
  onOpenChapters?: () => void
  onGoToSeries?: () => void
  onFocusAny?: () => void
  playPauseRef?: Ref<PressableInstance>
}) {
  return (
    <View style={styles.row}>
      <View style={[styles.side, styles.left]}>
        {canGoToSeries && onGoToSeries && (
          <IconButton
            icon="video-library"
            size={dp(24)}
            focusable={focusable}
            onPress={onGoToSeries}
            onFocus={onFocusAny}
            accessibilityLabel={t('player.goToSeries')}
          />
        )}
        {onOpenChapters && (
          <IconButton
            key={focusable && focusClaim === 'chapters' ? 'chapters-focusable' : 'chapters-hidden'}
            icon="bookmarks"
            size={dp(24)}
            focusable={focusable}
            hasTVPreferredFocus={focusable && focusClaim === 'chapters'}
            onPress={onOpenChapters}
            onFocus={onFocusAny}
            accessibilityLabel={t('player.chapters')}
          />
        )}
      </View>
      <View style={styles.center}>
        {hasPrev && (
          <IconButton
            icon="skip-previous"
            focusable={focusable}
            onPress={onPrev}
            onFocus={onFocusAny}
            accessibilityLabel={t('player.previousEpisode')}
          />
        )}
        <IconButton
          icon="replay-10"
          focusable={focusable}
          onPress={onSeekBack}
          onFocus={onFocusAny}
          accessibilityLabel={t('player.seekBack', { seconds: SEEK_STEP_SECONDS })}
        />
        <IconButton
          key={focusable && focusClaim === 'playPause' ? 'playpause-focusable' : 'playpause-hidden'}
          ref={playPauseRef}
          icon={paused ? 'play-arrow' : 'pause'}
          size={dp(30)}
          diameter={dp(60)}
          focusable={focusable}
          hasTVPreferredFocus={focusable && focusClaim === 'playPause'}
          onPress={onPlayPause}
          onFocus={onFocusAny}
          accessibilityLabel={paused ? t('common.play') : t('common.pause')}
        />
        <IconButton
          icon="forward-10"
          focusable={focusable}
          onPress={onSeekForward}
          onFocus={onFocusAny}
          accessibilityLabel={t('player.seekForward', { seconds: SEEK_STEP_SECONDS })}
        />
        {hasNext && (
          <IconButton
            icon="skip-next"
            focusable={focusable}
            onPress={onNext}
            onFocus={onFocusAny}
            accessibilityLabel={t('player.nextEpisode')}
          />
        )}
      </View>
      <View style={[styles.side, styles.right]}>
        <IconButton
          icon="subtitles"
          size={dp(24)}
          focusable={focusable}
          onPress={onOpenSubtitles}
          onFocus={onFocusAny}
          accessibilityLabel={t('player.audioAndSubtitles')}
        />
        <IconButton
          key={focusable && focusClaim === 'settings' ? 'settings-focusable' : 'settings-hidden'}
          icon="settings"
          size={dp(24)}
          focusable={focusable}
          hasTVPreferredFocus={focusable && focusClaim === 'settings'}
          onPress={onOpenSettings}
          onFocus={onFocusAny}
          accessibilityLabel={t('topbar.settings')}
        />
      </View>
    </View>
  )
}

export default memo(TransportBar)

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', marginTop: space.md },
  side: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  left: { marginLeft: -focus.clearance },
  right: { justifyContent: 'flex-end', marginRight: -focus.clearance },
  center: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
})
