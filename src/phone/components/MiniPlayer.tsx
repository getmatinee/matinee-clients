// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Bar with the playing track above the tab bar. Tapping it opens now playing

import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { useMusicPlayer } from '../../audio'
import { t } from '../../i18n'
import { space } from '../theme'
import { useColors } from '../ThemeContext'
import Artwork from './Artwork'
import IconButton from './IconButton'
import Txt from './Txt'
import { nowPlayingLines } from './audio/audioRules'
import { useTrackCover } from './audio/useTrackCover'

const ART = 44

// Height above the tab bar in points, the progress line over one row of cover art
export const MINI_PLAYER_HEIGHT = 2 + ART + space.sm * 2

export default function MiniPlayer() {
  const { currentTrack, queue, isPlaying, loading, positionSeconds, durationSeconds, toggle } = useMusicPlayer()
  const navigation = useNavigation()
  const colors = useColors()
  const cover = useTrackCover(currentTrack)
  if (!currentTrack || queue.length === 0) return null
  const lines = nowPlayingLines(currentTrack)
  const duration = durationSeconds || currentTrack.durationSeconds || 0
  const share = duration > 0 ? Math.min(1, positionSeconds / duration) : 0
  return (
    <View style={[styles.bar, { backgroundColor: colors.surface2, borderTopColor: colors.border }]}>
      <View style={[styles.line, { backgroundColor: colors.fill2 }]}>
        <View style={[styles.played, { width: `${share * 100}%`, backgroundColor: colors.primary }]} />
      </View>
      <View style={styles.row}>
        <Pressable
          onPress={() => navigation.navigate('NowPlaying')}
          accessibilityRole="button"
          accessibilityLabel={[lines.title, lines.subtitle].filter(Boolean).join(', ')}
          accessibilityHint={t('player.expand')}
          style={({ pressed }) => [styles.open, pressed && styles.pressed]}
        >
          <Artwork {...cover} title={lines.title} shape="cover" width={ART} />
          <View style={styles.text}>
            <Txt variant="secondary" color="text" weight="semibold" numberOfLines={1}>{lines.title}</Txt>
            {lines.subtitle ? <Txt variant="caption" numberOfLines={1}>{lines.subtitle}</Txt> : null}
          </View>
        </Pressable>
        <View>
          <IconButton icon={isPlaying ? 'pause' : 'play'} label={isPlaying ? t('common.pause') : t('common.play')} onPress={toggle} size={24} />
          {loading && isPlaying ? <ActivityIndicator pointerEvents="none" style={StyleSheet.absoluteFill} color={colors.textSubtle} size="large" /> : null}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: StyleSheet.hairlineWidth },
  line: { height: 2 },
  played: { height: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.md, paddingRight: space.sm, paddingVertical: space.sm },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  pressed: { opacity: 0.7 },
  text: { flex: 1, gap: space.xxs },
})
