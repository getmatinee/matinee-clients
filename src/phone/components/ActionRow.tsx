// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Row of equal action tiles under the Play button of a detail page. The row adds no wrapper, so each tile sets actionTile on itself

import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { space } from '../theme'

export default function ActionRow({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1 },
})

export const actionTile = styles.tile
