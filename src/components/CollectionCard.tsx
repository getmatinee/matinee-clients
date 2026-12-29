// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Playlist or watchlist as a card, with the covers it holds as its picture

import { Image, StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { assetUrl } from '../api'
import { coverSelection } from '../coverMosaic'
import { useFocusState } from '../hooks/useFocusState'
import { cardTitleGap } from '../layout'
import { dp } from '../scale'
import { colors, focus, innerRadius, radius } from '../theme'
import FocusPressable from './FocusPressable'
import type { IconName } from './IconButton'
import Txt from './Txt'

export default function CollectionCard({ name, detail, covers, icon, width, hasTVPreferredFocus, onPress }: {
  name: string
  detail: string
  covers?: string[]
  icon: IconName
  width: number
  hasTVPreferredFocus?: boolean
  onPress: () => void
}) {
  const { focused, onFocus, onBlur } = useFocusState()
  const shown = coverSelection(null, covers)
  const side = shown.length > 1 ? '50%' : '100%'
  return (
    <View style={{ width }}>
      <FocusPressable
        scale={focus.cardScale}
        glowRadius={radius.sm}
        clearance={0}
        onPress={onPress}
        onFocus={onFocus}
        onBlur={onBlur}
        hasTVPreferredFocus={hasTVPreferredFocus}
        accessibilityLabel={`${name}, ${detail}`}
        style={[styles.frame, { width, height: width }]}
      >
        <View style={styles.art}>
          {shown.length === 0 ? <MaterialIcons name={icon} size={dp(44)} color={colors.primaryLight} /> : null}
          {shown.map((url) => (
            <Image key={url} source={{ uri: assetUrl(url, 240) }} style={{ width: side, height: side }} resizeMode="cover" />
          ))}
        </View>
      </FocusPressable>
      <Txt variant="caption" color={focused ? 'primaryLight' : 'text'} numberOfLines={1} style={styles.name}>
        {name}
      </Txt>
      <Txt variant="caption" numberOfLines={1}>
        {detail}
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surface },
  art: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    justifyContent: 'center',
    borderRadius: innerRadius(radius.sm),
    overflow: 'hidden',
  },
  name: { marginTop: cardTitleGap },
})
