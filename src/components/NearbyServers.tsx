// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Matinee servers that announce themselves on the home network, as one row of cards above the address field that up to three of them share

import { useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import type { DiscoveredServer } from '../discovery'
import { t } from '../i18n'
import { dp } from '../scale'
import { colors, radius, space } from '../theme'
import FocusGuide from './FocusGuide'
import FocusPressable from './FocusPressable'
import Txt from './Txt'

// Up to three servers share the row, so a lone one gets the whole width for its name
const SHARED_ROW = 3

export default function NearbyServers({
  servers,
  picked,
  takeFocus,
  disabled = false,
  onPick,
}: {
  servers: DiscoveredServer[]
  picked: string
  takeFocus: boolean
  disabled?: boolean
  onPick: (server: DiscoveredServer) => void
}) {
  const [rowWidth, setRowWidth] = useState(0)
  if (servers.length === 0) return null
  // From the fourth server on the row scrolls, with each card as wide as a third of the row, so the connect card never grows taller
  const scrolls = servers.length > SHARED_ROW
  // Beside the QR pane a card of a shared row is too narrow for more than the bare name, and the heading already says what it is
  const shared = servers.length > 1
  const gutters = space.sm * (SHARED_ROW - 1)
  const thirdWidth = (rowWidth - gutters) / SHARED_ROW
  const cards = servers.map((server, index) => {
    const chosen = server.baseUrl === picked
    return (
      <FocusPressable
        key={server.id}
        disabled={disabled}
        hasTVPreferredFocus={takeFocus && index === 0}
        onPress={() => onPick(server)}
        accessibilityLabel={t('phone.authNearbyServer', { name: server.name })}
        style={[styles.card, scrolls ? { width: thirdWidth } : styles.cardShared]}
        focusedStyle={styles.cardFocused}
      >
        <View style={styles.nameLine}>
          <MaterialIcons name={chosen ? 'check-circle' : 'dns'} size={dp(18)} color={colors.primaryLight} />
          <Txt weight="semibold" color={chosen ? 'primaryLight' : 'text'} numberOfLines={1} style={styles.name}>
            {shared ? server.name : t('phone.authNearbyServer', { name: server.name })}
          </Txt>
        </View>
        <Txt variant="caption" numberOfLines={1}>
          {server.address}
        </Txt>
      </FocusPressable>
    )
  })
  let row: ReactNode = <View style={styles.row}>{cards}</View>
  if (scrolls) {
    row = rowWidth > 0 ? (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {cards}
      </ScrollView>
    ) : null
  }
  return (
    <View style={styles.list}>
      <FocusGuide autoFocus trapFocusLeft trapFocusRight onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}>
        {row}
      </FocusGuide>
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: space.xs },
  row: { flexDirection: 'row', gap: space.sm },
  cardShared: { flex: 1 },
  card: {
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  cardFocused: { backgroundColor: colors.surfaceRaised },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  name: { flexShrink: 1 },
})
