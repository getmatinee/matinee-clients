// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The playing track in a browse screen's header, which opens the music player in one press and is gone while nothing plays

import { StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { t } from '../i18n'
import { colors, focus, radius, space } from '../theme'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'
import { useNowPlaying } from './MusicSession'
import Txt from './Txt'

export default function NowPlayingChip({ onFocus, hasTVPreferredFocus = false }: { onFocus?: () => void; hasTVPreferredFocus?: boolean }) {
  const music = useNowPlaying()
  const track = music.track
  if (!track) return null
  const icon = music.error ? 'error-outline' : music.paused ? 'pause' : 'graphic-eq'
  return (
    <FocusPressable
      scale={focus.controlScale}
      onPress={music.openPlayer}
      onFocus={onFocus}
      hasTVPreferredFocus={hasTVPreferredFocus}
      accessibilityLabel={`${t('player.nowPlaying')}, ${track.title}`}
      style={styles.chip}
      focusedStyle={styles.chipFocused}
    >
      {(focused) => (
        <>
          <MaterialIcons name={icon} size={dp(22)} color={focused ? colors.textOnAccent : colors.primaryLight} />
          <View style={styles.text}>
            <Txt variant="caption" weight="semibold" color={focused ? 'textOnAccent' : 'primaryLight'} numberOfLines={1}>
              {t('player.nowPlaying')}
            </Txt>
            <Txt variant="caption" color={focused ? 'textOnAccent' : 'text'} numberOfLines={1}>
              {track.title}
            </Txt>
          </View>
        </>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    maxWidth: dp(260),
    paddingVertical: space.xs,
    paddingLeft: space.md,
    paddingRight: space.lg,
    borderRadius: radius.md,
    // Dark enough to read on a white backdrop, since the chip sits on artwork on Home and the title pages
    backgroundColor: colors.panel,
  },
  chipFocused: { backgroundColor: colors.primaryLight },
  text: { flexShrink: 1 },
})
