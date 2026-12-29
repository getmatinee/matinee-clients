// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Top of an actor or artist page, whose picture, facts and biography scroll away while the name row stays

import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { colors, radius, space } from '../theme'
import { pagePadding } from '../layout'
import { dp } from '../scale'
import { t } from '../i18n'
import FocusButton from './FocusButton'
import FocusRow from './FocusRow'
import NowPlayingChip from './NowPlayingChip'
import { MetaRow } from './MetaRow'
import OverviewBlock from './OverviewBlock'
import Picture from './Picture'
import Txt from './Txt'

// Back appears only on a page with no titles to show, where it holds the focus because nothing else can. The row floats above the page and takes no room from the header
export function ProfileTitleRow({ onBack, empty = false }: { onBack: () => void; empty?: boolean }) {
  return (
    <FocusRow style={styles.titleRow}>
      <NowPlayingChip />
      {empty && <FocusButton label={t('common.back')} onPress={onBack} hasTVPreferredFocus />}
    </FocusRow>
  )
}

export default function ProfileHeader({
  name,
  imageUrl,
  square = false,
  biography,
  heading,
  count,
  children,
}: {
  name: string
  imageUrl?: string
  square?: boolean
  biography?: string
  heading: string
  count: number
  children: ReactNode
}) {
  return (
    <View style={styles.header}>
      <View style={styles.row}>
        {imageUrl ? (
          <View style={[styles.picture, square ? styles.square : styles.portrait]}>
            <Picture uri={imageUrl} fallback={name.charAt(0) || '?'} />
          </View>
        ) : null}
        <View style={styles.facts}>
          <Txt variant="hero" numberOfLines={1}>{name}</Txt>
          <MetaRow>{children}</MetaRow>
          <OverviewBlock text={biography} lines={4} />
        </View>
      </View>
      <Txt variant="section">
        {heading} <Txt variant="secondary" tabular>{count}</Txt>
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  titleRow: { position: 'absolute', top: space.xl, right: pagePadding, zIndex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  header: { gap: space.xl, marginBottom: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xl },
  picture: {
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portrait: { width: dp(120), height: dp(180) },
  square: { width: dp(160), height: dp(160) },
  facts: { flex: 1 },
})
