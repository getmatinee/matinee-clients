// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Large card at the top of Home for the title most likely to be resumed, its backdrop with the title, the time left and a play button

import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated from 'react-native-reanimated'
import type { ContinueItem } from '../../../api'
import { formatEpisodeSubtitle } from '../../../episodeTitle'
import { t } from '../../../i18n'
import { palettes, space, transparent, withAlpha } from '../../theme'
import { DarkBand } from '../../ThemeContext'
import Artwork from '../Artwork'
import Icon from '../Icon'
import Txt from '../Txt'
import { usePressScale } from '../usePressScale'
import { backdropHeight, minutesLeft, progressShare } from './model'

const PLAY = 48
const band = palettes.dark

export default function FeaturedCard({ item, onPlay, onOpen }: { item: ContinueItem; onPlay: () => void; onOpen: () => void }) {
  const { width, height } = useWindowDimensions()
  const press = usePressScale()
  const frame = width - space.lg * 2
  const shape = { aspectRatio: frame / backdropHeight(frame, height) }
  const episode = formatEpisodeSubtitle(item.season_number, item.episode_number, item.episode_title)
  const left = minutesLeft(item)
  const share = progressShare(item)
  const facts = [episode, left != null ? t('detailCommon.remaining', { minutes: left }) : ''].filter(Boolean).join(', ')
  return (
    <DarkBand>
      <Pressable
        onPress={onPlay}
        onLongPress={onOpen}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={[t('detailCommon.resume'), item.title, facts].filter(Boolean).join(', ')}
        style={styles.inset}
      >
        <Animated.View style={press.style}>
          <Artwork path={item.backdrop_url || item.poster_url} title={item.title} shape="still" width={frame} style={shape} placeholder="mark">
            <LinearGradient colors={[transparent(band.background), withAlpha(band.background, 0.92)]} locations={[0.3, 1]} style={StyleSheet.absoluteFill} />
            <View style={styles.foot}>
              <View style={styles.words}>
                <Txt variant="pageTitle" numberOfLines={2}>{item.title}</Txt>
                {facts ? <Txt variant="caption" color="textMuted" numberOfLines={1}>{facts}</Txt> : null}
              </View>
              <View style={[styles.play, { backgroundColor: band.primary }]}>
                <Icon name="play" size={22} color="onPrimary" />
              </View>
            </View>
            {share > 0 ? (
              <View style={[styles.track, { backgroundColor: withAlpha(band.scrim, 0.6) }]}>
                <View style={[styles.played, { width: `${share * 100}%`, backgroundColor: band.primary }]} />
              </View>
            ) : null}
          </Artwork>
        </Animated.View>
      </Pressable>
    </DarkBand>
  )
}

const styles = StyleSheet.create({
  inset: { paddingHorizontal: space.lg },
  foot: { position: 'absolute', left: space.md, right: space.md, bottom: space.md + 4, flexDirection: 'row', alignItems: 'flex-end', gap: space.md },
  words: { flex: 1, gap: space.xxs },
  play: { width: PLAY, height: PLAY, borderRadius: PLAY / 2, alignItems: 'center', justifyContent: 'center', paddingLeft: 3 },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4 },
  played: { height: '100%' },
})
