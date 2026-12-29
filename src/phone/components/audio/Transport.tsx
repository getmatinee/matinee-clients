// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Transport row of the now playing screen. Music gets shuffle and repeat at the ends, an audiobook jumps of thirty seconds

import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import type { RepeatMode, ShuffleMode } from '../../../audio'
import { t } from '../../../i18n'
import { hitSlop, radius, space, type ColorRole } from '../../theme'
import { useColors } from '../../ThemeContext'
import Icon, { type IconName } from '../Icon'
import Txt from '../Txt'
import { NUDGE_SECONDS } from './audioRules'

function Round({ icon, label, size, iconSize, color = 'text', onPress, children }: {
  icon: IconName
  label: string
  size: number
  iconSize: number
  color?: ColorRole
  onPress: () => void
  children?: ReactNode
}) {
  const colors = useColors()
  return (
    <Pressable
      onPress={onPress}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.round, { width: size, height: size }, pressed && { backgroundColor: colors.fill2 }]}
    >
      <Icon name={icon} size={iconSize} color={color} />
      {children}
    </Pressable>
  )
}

function PlayButton({ playing, loading, onPress }: { playing: boolean; loading: boolean; onPress: () => void }) {
  const colors = useColors()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={playing ? t('common.pause') : t('common.play')}
      style={({ pressed }) => [styles.play, { backgroundColor: pressed ? colors.primaryPressed : colors.primary }]}
    >
      <View style={playing ? null : styles.playNudge}>
        <Icon name={playing ? 'pause' : 'play'} size={32} color="onPrimary" />
      </View>
      {loading ? <ActivityIndicator pointerEvents="none" style={StyleSheet.absoluteFill} size="large" color={colors.onPrimary} /> : null}
    </Pressable>
  )
}

function Badge({ text, centered = false }: { text: string; centered?: boolean }) {
  return (
    <View pointerEvents="none" style={centered ? styles.centered : styles.badge}>
      <Txt variant="caption" weight="bold" color={centered ? 'textMuted' : 'primaryText'}>{text}</Txt>
    </View>
  )
}

function Dot() {
  const colors = useColors()
  return <View pointerEvents="none" style={[styles.dot, { backgroundColor: colors.primaryText }]} />
}

const shuffleLabels: Record<ShuffleMode, string> = { off: 'player.shuffleOff', album: 'player.shuffleAlbum', all: 'player.shuffleAll' }
const repeatLabels: Record<RepeatMode, string> = { off: 'player.repeatOff', all: 'player.repeatAll', one: 'player.repeatOne' }

export default function Transport({
  book,
  playing,
  loading,
  shuffleMode,
  repeatMode,
  onToggle,
  onPrevious,
  onNext,
  onNudge,
  onShuffle,
  onRepeat,
}: {
  book: boolean
  playing: boolean
  loading: boolean
  shuffleMode: ShuffleMode
  repeatMode: RepeatMode
  onToggle: () => void
  onPrevious: () => void
  onNext: () => void
  onNudge: (seconds: number) => void
  onShuffle: () => void
  onRepeat: () => void
}) {
  return (
    <View style={styles.row}>
      {book ? (
        <Round icon="rotate-ccw" label={t('player.seekBack', { seconds: NUDGE_SECONDS })} size={52} iconSize={38} color="textMuted" onPress={() => onNudge(-NUDGE_SECONDS)}>
          <Badge text={String(NUDGE_SECONDS)} centered />
        </Round>
      ) : (
        <Round icon="shuffle" label={t(shuffleLabels[shuffleMode])} size={48} iconSize={22} color={shuffleMode === 'off' ? 'textSubtle' : 'primaryText'} onPress={onShuffle}>
          {shuffleMode === 'album' ? <Dot /> : null}
        </Round>
      )}
      <Round icon="skip-back" label={t('player.previousTrack')} size={56} iconSize={30} onPress={onPrevious} />
      <PlayButton playing={playing} loading={loading} onPress={onToggle} />
      <Round icon="skip-forward" label={t('player.nextTrack')} size={56} iconSize={30} onPress={onNext} />
      {book ? (
        <Round icon="rotate-cw" label={t('player.seekForward', { seconds: NUDGE_SECONDS })} size={52} iconSize={38} color="textMuted" onPress={() => onNudge(NUDGE_SECONDS)}>
          <Badge text={String(NUDGE_SECONDS)} centered />
        </Round>
      ) : (
        <Round icon="repeat" label={t(repeatLabels[repeatMode])} size={48} iconSize={22} color={repeatMode === 'off' ? 'textSubtle' : 'primaryText'} onPress={onRepeat}>
          {repeatMode === 'one' ? <Badge text="1" /> : null}
        </Round>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md },
  round: { borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 72, height: 72, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  playNudge: { marginLeft: 4 },
  badge: { position: 'absolute', top: 2, right: 0 },
  centered: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 8, right: 8, width: 6, height: 6, borderRadius: 3 },
})
