// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Server picture that fades in, or a letter or the placeholder when there is none

import type { ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { assetUrl } from '../../api'
import { useAssetTokenEpoch } from '../../hooks/useAssetTokenEpoch'
import { usePictureRetry } from '../../hooks/usePictureRetry'
import { radius } from '../theme'
import { useColors } from '../ThemeContext'
import CoverPlaceholder from './CoverPlaceholder'
import FadeImage from './FadeImage'
import Txt from './Txt'

export type ArtworkShape = 'poster' | 'still' | 'cover' | 'round'

const aspect: Record<ArtworkShape, number> = { poster: 2 / 3, still: 16 / 9, cover: 1, round: 1 }

// Small covers in a row keep the control corner, since the card corner would turn them into pills
export function artworkCorner(shape: ArtworkShape, width?: number): number {
  if (shape === 'round') return radius.pill
  return width != null && width < 80 ? radius.control : radius.card
}

export function letterOf(title: string): string {
  return title.trim().charAt(0).toUpperCase()
}

// The placeholder drops its label for a card that writes its own text over the frame, and stays out of a tile that draws its own symbol in the middle
export default function Artwork({
  path,
  uri,
  title,
  shape = 'poster',
  width,
  version,
  style,
  children,
  placeholder = 'full',
  onError,
}: {
  path?: string | null
  uri?: string | null
  title: string
  shape?: ArtworkShape
  width?: number
  version?: string
  style?: StyleProp<ViewStyle>
  children?: ReactNode
  placeholder?: 'full' | 'mark' | 'none'
  onError?: () => void
}) {
  const colors = useColors()
  useAssetTokenEpoch()
  const source = uri ?? assetUrl(path ?? undefined, width, version)
  const retry = usePictureRetry(source)
  const corner = artworkCorner(shape, width)
  return (
    <View
      style={[styles.frame, { aspectRatio: aspect[shape], borderRadius: corner, backgroundColor: colors.fill2 }, width ? { width } : null, style]}
      accessibilityIgnoresInvertColors
    >
      {source && !retry.failed ? (
        <FadeImage source={{ uri: source }} style={styles.fill} onError={() => { retry.onError(); onError?.() }} />
      ) : shape === 'round' ? (
        <Txt variant="title" color="textSubtle">{letterOf(title)}</Txt>
      ) : placeholder !== 'none' ? (
        <CoverPlaceholder width={width} height={width ? width / aspect[shape] : undefined} markOnly={placeholder === 'mark'} />
      ) : null}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  fill: StyleSheet.absoluteFill,
})
