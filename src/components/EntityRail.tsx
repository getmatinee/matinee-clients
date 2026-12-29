// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Rail of picture cards for people, artists and tracks, which focuses the card a viewer comes back to once

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { assetUrl } from '../api'
import { useFocusState } from '../hooks/useFocusState'
import { colors, focus, innerRadius, radius, space } from '../theme'
import { cardTitleGap } from '../layout'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'
import Picture from './Picture'
import Rail from './Rail'
import Txt from './Txt'

// The picture is a server path, resolved at render so a renewed asset token reaches it
export interface EntityCard {
  key: string
  name: string
  picture?: string
  caption?: string
}

type Shape = 'portrait' | 'square' | 'still'

const CARD_WIDTH: Record<Shape, number> = { portrait: dp(110), square: dp(150), still: dp(256) }

// Track and episode rails pass covers, since a card without its picture shows the cover placeholder instead of the initial
export default function EntityRail({
  title,
  cards,
  shape,
  covers = false,
  initialKey,
  onOpen,
  onLongPress,
  onItemFocus,
}: {
  title: string
  cards: EntityCard[]
  shape: Shape
  covers?: boolean
  initialKey?: string
  onOpen: (key: string) => void
  onLongPress?: (key: string) => void
  onItemFocus?: () => void
}) {
  const [focusArmed, setFocusArmed] = useState(true)
  const initialIndex = cards.findIndex((card) => card.key === initialKey)
  return (
    <Rail
      title={title}
      data={cards}
      itemWidth={CARD_WIDTH[shape] + space.md}
      initialIndex={initialIndex >= 0 ? initialIndex : undefined}
      initialFocus={initialIndex >= 0 && focusArmed}
      keyExtractor={(card) => card.key}
      renderItem={(card, _index, preferredFocus) => (
        <EntityCardView
          card={card}
          shape={shape}
          cover={covers}
          hasTVPreferredFocus={preferredFocus}
          onFocusChange={() => {
            setFocusArmed(false)
            onItemFocus?.()
          }}
          onPress={() => onOpen(card.key)}
          onLongPress={onLongPress ? () => onLongPress(card.key) : undefined}
        />
      )}
    />
  )
}

// The picture is the focus target and the name below it keeps a focus flag of its own, as on a poster card
function EntityCardView({ card, shape, cover, onPress, onLongPress, hasTVPreferredFocus, onFocusChange }: {
  card: EntityCard
  shape: Shape
  cover: boolean
  onPress: () => void
  onLongPress?: () => void
  hasTVPreferredFocus?: boolean
  onFocusChange?: () => void
}) {
  const { focused, onFocus, onBlur } = useFocusState()
  return (
    <View style={{ width: CARD_WIDTH[shape], marginRight: space.md }}>
      <FocusPressable
        scale={focus.cardScale}
        glowRadius={radius.sm}
        clearance={0}
        onPress={onPress}
        onLongPress={onLongPress}
        hasTVPreferredFocus={hasTVPreferredFocus}
        onFocus={() => { onFocus(); onFocusChange?.() }}
        onBlur={onBlur}
        accessibilityLabel={card.name}
        style={[styles.picture, styles[shape]]}
      >
        <Picture uri={assetUrl(card.picture, shape === 'still' ? 480 : 240)} fallback={cover ? undefined : card.name.charAt(0)} radius={innerRadius(radius.sm)} />
      </FocusPressable>
      <Txt variant="caption" color={focused ? 'primaryLight' : 'text'} numberOfLines={1} style={styles.name}>
        {card.name}
      </Txt>
      {card.caption ? (
        <Txt variant="caption" numberOfLines={1}>
          {card.caption}
        </Txt>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  picture: {
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portrait: { width: dp(96), height: dp(144) },
  square: { width: CARD_WIDTH.square - space.md, height: CARD_WIDTH.square - space.md },
  still: { width: CARD_WIDTH.still, height: Math.round((CARD_WIDTH.still * 9) / 16) },
  name: { marginTop: cardTitleGap },
})
