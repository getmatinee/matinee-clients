// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One track line, shared by the album and playlist screens

import { StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import type { MediaFilePlaybackState } from '../api'
import type { QueueTrack } from '../queueTrack'
import { formatDuration } from '../format'
import { t } from '../i18n'
import { colors, radius, space } from '../theme'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'
import Txt from './Txt'

export const TRACK_ROW_HEIGHT = dp(60)

// The long press runs the secondary action and its label is what the row announces. Audiobook rows show an empty circle while unlistened
export default function TrackRow({
  track,
  number,
  state,
  albumArtist,
  book = false,
  unavailable = false,
  hasTVPreferredFocus = false,
  onPress,
  secondary,
}: {
  track: QueueTrack
  number: number
  state?: MediaFilePlaybackState
  albumArtist?: string
  book?: boolean
  unavailable?: boolean
  hasTVPreferredFocus?: boolean
  onPress: () => void
  secondary?: { label: string; onPress: () => void }
}) {
  const showArtist = Boolean(track.artist && track.artist !== albumArtist)
  const progress = state?.progress_percent ?? 0
  const showProgress = Boolean(state && !state.watched && progress > 0)
  return (
    <FocusPressable
      onPress={unavailable ? undefined : onPress}
      onLongPress={secondary?.onPress}
      accessibilityHint={secondary?.label}
      hasTVPreferredFocus={hasTVPreferredFocus}
      style={[styles.track, unavailable && styles.trackUnavailable]}
      focusedStyle={styles.trackFocused}
    >
      {(focused) => (
        <>
          <Txt variant="secondary" tabular style={styles.trackNumber}>
            {number}
          </Txt>
          <View style={styles.trackMiddle}>
            <Txt color={focused ? 'primaryLight' : undefined} numberOfLines={1}>
              {track.title}
            </Txt>
            {showArtist && (
              <Txt variant="caption" numberOfLines={1} style={styles.trackArtist}>
                {track.artist}
              </Txt>
            )}
            {showProgress && (
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${Math.min(progress, 100)}%` }]} />
              </View>
            )}
          </View>
          {book && (
            <MaterialIcons
              name={state?.watched ? 'check-circle' : 'radio-button-unchecked'}
              size={dp(16)}
              color={state?.watched ? colors.primaryLight : colors.textMuted}
              style={{ marginLeft: space.lg }}
            />
          )}
          {unavailable ? (
            <Txt variant="secondary" color="error" style={[styles.trackDuration, book && styles.bookDuration]}>
              {t('detailCommon.fileUnavailable')}
            </Txt>
          ) : (
            track.durationSeconds > 0 && (
              <Txt variant="secondary" tabular style={[styles.trackDuration, book && styles.bookDuration]}>
                {formatDuration(track.durationSeconds)}
              </Txt>
            )
          )}
        </>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  track: {
    height: TRACK_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.sm,
  },
  trackFocused: { backgroundColor: colors.surface },
  trackUnavailable: { opacity: 0.5 },
  trackNumber: { width: dp(40) },
  trackMiddle: { flex: 1 },
  trackArtist: { marginTop: dp(2) },
  progressTrack: {
    height: dp(3),
    borderRadius: dp(2),
    backgroundColor: colors.surfaceStrong,
    marginTop: space.xs,
    maxWidth: dp(360),
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: colors.primary },
  trackDuration: { marginLeft: space.lg },
  // Wide enough for 00:00:00, so the circle before it stands in one column whatever the chapter length
  bookDuration: { minWidth: dp(64), textAlign: 'right' },
})
