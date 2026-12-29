// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Top of the movie and series pages, a dark band with the 16:9 backdrop and the title on it, or the poster above the title when there is no backdrop

import type { ReactNode } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { assetUrl } from '../../../api'
import { useAssetTokenEpoch } from '../../../hooks/useAssetTokenEpoch'
import { palettes, space, transparent } from '../../theme'
import { backdropHeight } from '../browse/model'
import { DarkBand, useTheme } from '../../ThemeContext'
import Artwork, { type ArtworkShape } from '../Artwork'
import FadeImage from '../FadeImage'
import { useHeroBar, useHeroParallax } from '../HeroScreen'
import Txt from '../Txt'

const POSTER_WIDTH = 140
// Height of the band's fade into a page whose ground is not the band's espresso
const BAND_FADE = 48

export function detailBackdrop(path: string | null | undefined, uri: string | null | undefined, width: number, version?: string): string | null {
  return uri ?? assetUrl(path ?? undefined, width, version) ?? null
}

export default function DetailHero({
  title,
  posterPath,
  posterUri,
  backdropPath,
  backdropUri,
  version,
  shape = 'poster',
  facts,
  children,
}: {
  title: string
  posterPath?: string | null
  posterUri?: string | null
  backdropPath?: string | null
  backdropUri?: string | null
  version?: string
  shape?: ArtworkShape
  facts?: ReactNode
  children?: ReactNode
}) {
  const { name } = useTheme()
  const insets = useSafeAreaInsets()
  const bar = useHeroBar()
  const { width, height: windowHeight } = useWindowDimensions()
  useAssetTokenEpoch()
  const height = backdropHeight(width, windowHeight)
  const parallax = useHeroParallax(height)
  const backdrop = detailBackdrop(backdropPath, backdropUri, width, version)
  const sides = { paddingLeft: insets.left + space.lg, paddingRight: insets.right + space.lg }

  if (!backdrop) {
    return (
      <View style={[styles.plain, sides, { paddingTop: bar + space.sm }]}>
        <Artwork path={posterPath} uri={posterUri} title={title} shape={shape} width={POSTER_WIDTH} version={version} />
        <View style={styles.titleBlock}>
          <Txt variant="display" accessibilityRole="header" numberOfLines={4}>{title}</Txt>
          {facts}
        </View>
        {children ? <View style={styles.body}>{children}</View> : null}
      </View>
    )
  }

  const band = palettes.dark.background
  const ground = palettes[name].background
  return (
    <DarkBand>
      <View style={{ backgroundColor: band }}>
        <View style={[styles.backdrop, { height }]}>
          <Animated.View style={[StyleSheet.absoluteFill, parallax]}>
            <FadeImage source={{ uri: backdrop }} style={StyleSheet.absoluteFill} />
          </Animated.View>
          <LinearGradient colors={[transparent(band), band]} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
          <View style={[styles.onArt, sides]}>
            <Txt variant="display" accessibilityRole="header" numberOfLines={3}>{title}</Txt>
          </View>
        </View>
        <View style={[styles.band, sides]}>
          {facts}
          {children}
        </View>
      </View>
      {ground !== band ? <LinearGradient colors={[band, ground]} style={styles.fade} /> : null}
    </DarkBand>
  )
}

const styles = StyleSheet.create({
  plain: { gap: space.lg },
  backdrop: { width: '100%', overflow: 'hidden', justifyContent: 'flex-end' },
  onArt: { paddingBottom: space.xs },
  titleBlock: { gap: space.sm },
  band: { gap: space.lg, paddingTop: space.sm, paddingBottom: space.lg },
  body: { gap: space.lg },
  fade: { height: BAND_FADE },
})
