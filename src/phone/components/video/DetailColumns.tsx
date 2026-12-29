// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Two columns below the picture of a movie or series page on a tablet, and one after the other on a phone

import type { ReactNode } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { space } from '../../theme'

const TWO_COLUMNS_FROM = 700
const LEAD_WIDTH = 340

export function useTwoColumns(): boolean {
  return useWindowDimensions().width >= TWO_COLUMNS_FROM
}

export default function DetailColumns({ lead, children }: { lead: ReactNode; children: ReactNode }) {
  const wide = useTwoColumns()
  if (!wide) return <>{lead}{children}</>
  return (
    <View style={styles.row}>
      <View style={styles.lead}>{lead}</View>
      <View style={styles.rest}>{children}</View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.lg },
  lead: { width: LEAD_WIDTH + space.lg, gap: space.lg },
  rest: { flex: 1 },
})
