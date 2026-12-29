// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Two or three segments for switching a page between views, such as albums and artists

import { StyleSheet, View } from 'react-native'
import { space } from '../../theme'
import Pill from '../Pill'

export default function Segments<V extends string>({
  segments,
  value,
  onChange,
}: {
  segments: { value: V; label: string }[]
  value: V
  onChange: (value: V) => void
}) {
  return (
    <View style={styles.row} accessibilityRole="tablist">
      {segments.map((segment) => (
        <Pill key={segment.value} label={segment.label} selected={segment.value === value} onPress={() => onChange(segment.value)} />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm },
})
