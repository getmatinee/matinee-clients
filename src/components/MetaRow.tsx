// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The meta line under a detail title, shared by the movie and series screens

import type { ReactNode } from 'react'
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { t } from '../i18n'
import { colors, focus, space, textStyles } from '../theme'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'
import FocusRow from './FocusRow'
import Txt from './Txt'

export function MetaRow({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return <View style={[styles.row, style]}>{children}</View>
}

export function MetaText({ children }: { children: ReactNode }) {
  return <Txt variant="secondary">{children}</Txt>
}

export function MetaPair({ children }: { children: ReactNode }) {
  return <View style={styles.pair}>{children}</View>
}

export function RatingBadge({ value }: { value: number }) {
  return (
    <MetaPair>
      <MaterialIcons name="star" size={textStyles.secondary.fontSize} color={colors.primaryLight} />
      <Txt variant="secondary" weight="semibold" color="primaryLight" tabular>
        {Number(value).toFixed(1)}
      </Txt>
    </MetaPair>
  )
}

// Boxed minimum age like the print on a disc case. A rating with no known age, such as "NR", shows no box
export function CertificationBadge({ age }: { age?: number | null }) {
  if (age == null) return null
  return (
    <Txt
      variant="caption"
      weight="bold"
      tabular
      accessibilityLabel={age > 0 ? t('detailCommon.minimumAge', { age }) : t('detailCommon.noAgeRestriction')}
      style={styles.certification}
    >
      {age}
    </Txt>
  )
}

// Links on the facts line once the library is known, and plain text before
export function GenreLinks({ genres, onOpenGenre, onFocus }: {
  genres?: { id: string; name: string }[] | null
  onOpenGenre?: (genre: string) => void
  onFocus?: () => void
}) {
  if (!genres || genres.length === 0) return null
  if (!onOpenGenre) return <MetaText>{genres.map((genre) => genre.name).join(', ')}</MetaText>
  return (
    <FocusRow style={styles.links}>
      {genres.map((genre) => (
        <FocusPressable key={genre.id} onPress={() => onOpenGenre(genre.name)} onFocus={onFocus} style={styles.link} focusedStyle={styles.linkFocused}>
          {(focused) => (
            <Txt variant="secondary" color={focused ? 'primaryLight' : undefined}>
              {genre.name}
            </Txt>
          )}
        </FocusPressable>
      ))}
    </FocusRow>
  )
}

const styles = StyleSheet.create({
  // The links stand on the facts line with the spacing of its plain text, and their focus frame reaches into it
  links: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space.sm },
  link: { paddingHorizontal: space.sm - focus.borderWidth, borderRadius: space.xs },
  linkFocused: { backgroundColor: colors.surfaceRaised },
  row: { flexDirection: 'row', gap: space.lg, alignItems: 'center', flexWrap: 'wrap' },
  pair: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  certification: {
    borderWidth: dp(2),
    borderColor: colors.text,
    borderRadius: space.xs,
    minWidth: dp(30),
    paddingHorizontal: space.xs,
    paddingVertical: dp(1),
    textAlign: 'center',
    color: colors.text,
  },
})
