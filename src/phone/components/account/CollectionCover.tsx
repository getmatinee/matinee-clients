// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Cover of a playlist or watchlist, its chosen artwork, a mosaic of four item covers, or an icon while it has neither

import { StyleSheet, View } from 'react-native'
import { coverSelection } from '../../../coverMosaic'
import { radius } from '../../theme'
import { useColors } from '../../ThemeContext'
import Artwork from '../Artwork'
import Icon, { type IconName } from '../Icon'

export default function CollectionCover({
  urls,
  override,
  title,
  shape,
  width,
  icon,
}: {
  urls?: Array<string | null | undefined>
  override?: string | null
  title: string
  shape: 'cover' | 'poster'
  width: number
  icon: IconName
}) {
  const colors = useColors()
  const covers = coverSelection(override, urls)
  const height = shape === 'poster' ? width * 1.5 : width
  const frame = [styles.frame, { width, height, backgroundColor: colors.fill2 }]
  if (covers.length === 0) {
    return (
      <View style={frame}>
        <Icon name={icon} size={Math.round(width / 3)} color="primaryText" />
      </View>
    )
  }
  if (covers.length === 1) {
    return (
      <View style={frame}>
        <Artwork path={covers[0]} title={title} shape={shape} width={width} style={styles.flat} />
      </View>
    )
  }
  return (
    <View style={[frame, styles.grid]}>
      {covers.map((url) => (
        <Artwork key={url} path={url} title={title} shape={shape} width={width / 2} style={styles.flat} />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.card, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  flat: { borderRadius: 0 },
})
