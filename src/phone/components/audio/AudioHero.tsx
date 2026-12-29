// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Head of the album, artist, audiobook and book series pages, a centered square cover over the title block on a blurred band of the same cover

import type { ReactNode } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated from 'react-native-reanimated'
import { assetUrl } from '../../../api'
import { useAssetTokenEpoch } from '../../../hooks/useAssetTokenEpoch'
import { space, transparent } from '../../theme'
import { useColors } from '../../ThemeContext'
import Artwork from '../Artwork'
import FadeImage from '../FadeImage'
import { useHeroBar, useHeroParallax } from '../HeroScreen'
import Txt from '../Txt'
import Overview from '../video/Overview'

const COVER_MAX = 280
// The blur needs only a thumbnail, so the band loads a small copy of the cover
const BLUR_SOURCE_WIDTH = 160
// Points the blurred band reaches below the cover, behind the title
const BAND_BELOW_COVER = 96

function audioCoverSize(width: number): number {
  return Math.min(COVER_MAX, Math.round(width * 0.62))
}

// Scroll position where the cover's lower edge sits, which is where the page's bar turns solid
export function audioHeroHeight(width: number, barHeight: number): number {
  return barHeight + space.sm + audioCoverSize(width)
}

export default function AudioHero({
  title,
  coverPath,
  coverUri,
  coverVersion,
  round = false,
  children,
}: {
  title: string
  coverPath?: string | null
  coverUri?: string | null
  coverVersion?: string
  round?: boolean
  children?: ReactNode
}) {
  const colors = useColors()
  const { width } = useWindowDimensions()
  const bar = useHeroBar()
  useAssetTokenEpoch()
  const size = audioCoverSize(width)
  const bandHeight = audioHeroHeight(width, bar) + BAND_BELOW_COVER
  const parallax = useHeroParallax(bandHeight)
  const blurred = coverUri ?? assetUrl(coverPath ?? undefined, BLUR_SOURCE_WIDTH, coverVersion)
  return (
    <View>
      {blurred ? (
        <View style={[styles.band, { height: bandHeight }]} pointerEvents="none">
          <Animated.View style={[StyleSheet.absoluteFill, styles.dim, parallax]}>
            <FadeImage source={{ uri: blurred }} blurRadius={40} style={StyleSheet.absoluteFill} />
          </Animated.View>
          <LinearGradient colors={[transparent(colors.background), colors.background]} locations={[0.55, 1]} style={StyleSheet.absoluteFill} />
        </View>
      ) : null}
      <View style={[styles.hero, { paddingTop: bar + space.sm }]}>
        <Artwork path={coverPath} uri={coverUri} title={title} shape={round ? 'round' : 'cover'} width={size} version={coverVersion} />
        <Txt variant="displayCompact" accessibilityRole="header" style={[styles.center, styles.title]}>{title}</Txt>
        {children}
      </View>
    </View>
  )
}

export function HeroLine({ children, onPress }: { children: string; onPress?: () => void }) {
  if (!onPress) return <Txt variant="secondary" numberOfLines={2} style={styles.center}>{children}</Txt>
  return (
    <Pressable onPress={onPress} accessibilityRole="link" style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <Txt variant="secondary" color="primaryText" weight="semibold" numberOfLines={2} style={styles.center}>{children}</Txt>
    </Pressable>
  )
}

export function HeroFacts({ facts }: { facts: Array<string | null | undefined | false> }) {
  const shown = facts.filter((fact): fact is string => Boolean(fact))
  if (shown.length === 0) return null
  return <Txt variant="caption" tabular style={styles.center}>{shown.join(', ')}</Txt>
}

// The hero centers its lines, so the Play button and the tile row get a block of their own that ends at a normal button width on a tablet
export function HeroActions({ children }: { children: ReactNode }) {
  return <View style={styles.actions}>{children}</View>
}

// The overview of the movie pages, which measures an unclamped copy so the toggle only appears when text was cut
export function ExpandableText({ text }: { text: string }) {
  return (
    <View style={styles.overview}>
      <Overview text={text} />
    </View>
  )
}

const styles = StyleSheet.create({
  band: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  dim: { opacity: 0.5 },
  hero: { alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  title: { marginTop: space.sm },
  center: { textAlign: 'center' },
  link: { paddingVertical: space.md, marginVertical: -space.md },
  pressed: { opacity: 0.6 },
  actions: { width: '100%', maxWidth: 440, gap: space.lg, marginTop: space.sm },
  overview: { paddingHorizontal: space.lg, paddingTop: space.lg },
})
