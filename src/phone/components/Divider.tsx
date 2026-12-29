// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Hairline between two rows of a list, indented to where the row text starts

import { StyleSheet, View } from 'react-native'
import { space } from '../theme'
import { useColors } from '../ThemeContext'

export default function Divider({ inset = space.lg }: { inset?: number }) {
  const colors = useColors()
  return <View style={[styles.line, { marginLeft: inset, backgroundColor: colors.line }]} />
}

const styles = StyleSheet.create({
  line: { height: StyleSheet.hairlineWidth },
})
