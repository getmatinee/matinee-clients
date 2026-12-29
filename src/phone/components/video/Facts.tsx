// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Facts line under a detail title as spaced words, with the boxed age rating, the star rating and the time it would end

import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { formatEndsAt, t } from '../../../i18n'
import { radius, space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Icon from '../Icon'
import Txt from '../Txt'

export function Facts({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>
}

export function Fact({ children, highlight = false }: { children: ReactNode; highlight?: boolean }) {
  return <Txt variant="secondary" color={highlight ? 'primaryText' : 'textMuted'} tabular>{children}</Txt>
}

export function AgeBadge({ age }: { age?: number | null }) {
  const colors = useColors()
  if (age == null) return null
  const text = age > 0 ? t('detailCommon.minimumAge', { age }) : t('detailCommon.noAgeRestriction')
  return (
    <View accessible accessibilityLabel={text} style={[styles.badge, { borderColor: colors.textMuted }]}>
      <Txt variant="label" weight="bold" tabular>{age}</Txt>
    </View>
  )
}

export function RatingFact({ value }: { value?: number | null }) {
  if (!value) return null
  return (
    <View style={styles.rating}>
      <Icon name="star" size={14} color="primaryText" />
      <Txt variant="secondary" weight="semibold" color="primaryText" tabular>{value.toFixed(1)}</Txt>
    </View>
  )
}

// When the title would be over if it started now. Once it has started the play button says how much is left
export function EndsAtFact({ runtimeSeconds, started, watched }: { runtimeSeconds: number; started: boolean; watched: boolean }) {
  if (watched) return <Fact highlight>{t('detailCommon.watched')}</Fact>
  if (started || runtimeSeconds <= 0) return null
  return <Fact>{t('detailCommon.endsAt', { time: formatEndsAt(runtimeSeconds) })}</Fact>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: space.xs },
  badge: { minWidth: 22, height: 20, paddingHorizontal: space.xs, borderWidth: 1.5, borderRadius: radius.badge, alignItems: 'center', justifyContent: 'center' },
  rating: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
})
