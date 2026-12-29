// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Trailers and extras of a film or series as 16:9 tiles on the title's backdrop, and the TMDB trailer as a tile that opens the trailer page

import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useNavigation, type NavigationProp } from '@react-navigation/native'
import Animated from 'react-native-reanimated'
import { getTitleExtras } from '../../../api'
import { NO_EXTRAS, trailerSite, type MediaExtra, type TitleExtras } from '../../../extras'
import { EXTRA_KIND_LABELS, extraPlayerParams, extraTiles } from './extraTiles'
import { formatDuration } from '../../../format'
import { t } from '../../../i18n'
import type { RootStackParamList } from '../../navigation'
import { cardWidth, palettes, radius, space, withAlpha } from '../../theme'
import Artwork from '../Artwork'
import Icon, { type IconName } from '../Icon'
import Rail from '../Rail'
import Txt from '../Txt'
import { usePressScale } from '../usePressScale'

// An extra without a name of its own is named by its kind, as the web rail does
function extraLabel(extra: MediaExtra): string {
  return extra.title.trim() || t(EXTRA_KIND_LABELS[extra.extraType])
}

const ink = palettes.dark

// The extra's own still first, the title's artwork where it has none or the still fails, and never a picture from the trailer's site
function ExtraTile({ label, detail, icon, stillPath, artworkPath, version, onPress, accessibilityRole }: {
  label: string
  detail?: string
  icon: IconName
  stillPath?: string
  artworkPath?: string | null
  version?: string
  onPress: () => void
  accessibilityRole: 'button' | 'link'
}) {
  const press = usePressScale()
  const [stillFailed, setStillFailed] = useState(false)
  const still = stillPath && !stillFailed ? stillPath : null
  return (
    <Pressable
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      style={{ width: cardWidth.still }}
    >
      <Animated.View style={[styles.tile, press.style]}>
        <Artwork
          path={still ?? artworkPath}
          title={label}
          shape="still"
          width={cardWidth.still}
          version={still ? undefined : version}
          placeholder="none"
          onError={still ? () => setStillFailed(true) : undefined}
        >
          <LinearGradient colors={[withAlpha(ink.scrim, 0.35), withAlpha(ink.scrim, 0.85)]} style={StyleSheet.absoluteFill} />
          <View style={[styles.play, { backgroundColor: withAlpha(ink.scrim, 0.6) }]}>
            <Icon name={icon} size={20} tint={ink.text} />
          </View>
          {detail ? (
            <View style={[styles.duration, { backgroundColor: withAlpha(ink.scrim, 0.8) }]}>
              <Txt variant="caption" tabular style={{ color: ink.text }}>{detail}</Txt>
            </View>
          ) : null}
        </Artwork>
        <Txt variant="secondary" color="text" weight="semibold" numberOfLines={1}>{label}</Txt>
      </Animated.View>
    </Pressable>
  )
}

export default function ExtrasRail({ mediaId, title, backdropPath, posterPath, version, enabled = true }: {
  mediaId: string
  title: string
  backdropPath?: string | null
  posterPath?: string | null
  version?: string
  enabled?: boolean
}) {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const [extras, setExtras] = useState<TitleExtras>(NO_EXTRAS)
  const artworkPath = backdropPath || posterPath

  useEffect(() => {
    setExtras(NO_EXTRAS)
    if (!enabled) return
    let alive = true
    getTitleExtras(mediaId).then((next) => { if (alive) setExtras(next) }).catch(() => {})
    return () => { alive = false }
  }, [mediaId, enabled])

  return (
    <Rail
      title={t('extras.heading')}
      items={extraTiles(extras)}
      keyOf={(tile) => (tile.kind === 'extra' ? tile.extra.id : tile.url)}
      renderItem={(tile) => tile.kind === 'extra' ? (
        <ExtraTile
          label={extraLabel(tile.extra)}
          detail={tile.extra.durationSeconds ? formatDuration(tile.extra.durationSeconds) : undefined}
          icon="play"
          stillPath={tile.extra.stillUrl}
          artworkPath={artworkPath}
          version={version}
          accessibilityRole="button"
          onPress={() => navigation.navigate('Player', extraPlayerParams(tile.extra, extraLabel(tile.extra)))}
        />
      ) : (
        <ExtraTile
          label={t('extras.type.trailer')}
          detail={trailerSite(tile.url)}
          icon="play"
          artworkPath={artworkPath}
          version={version}
          accessibilityRole="button"
          onPress={() => navigation.navigate('Trailer', { url: tile.url, title, inAppOnly: extras.trailerInAppOnly })}
        />
      )}
    />
  )
}

const styles = StyleSheet.create({
  tile: { gap: space.xs },
  play: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  duration: { position: 'absolute', right: space.sm, bottom: space.sm, paddingHorizontal: space.xs, borderRadius: radius.badge },
})
