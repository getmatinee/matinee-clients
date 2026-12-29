// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Single choice from a list in a bottom sheet, the phone's version of a settings select

import { ActivityIndicator, StyleSheet } from 'react-native'
import { space } from '../../theme'
import { useColors } from '../../ThemeContext'
import ListRow from '../ListRow'
import Sheet from '../Sheet'

export interface Option {
  value: string
  label: string
}

export default function OptionSheet({
  visible,
  title,
  options,
  selected,
  loading = false,
  onSelect,
  onClose,
}: {
  visible: boolean
  title: string
  options: Option[]
  selected: string
  loading?: boolean
  onSelect: (value: string) => void
  onClose: () => void
}) {
  const colors = useColors()
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {options.map((option) => (
        <ListRow
          key={option.value || 'none'}
          title={option.label}
          selected={option.value === selected}
          onPress={() => {
            onClose()
            if (option.value !== selected) onSelect(option.value)
          }}
        />
      ))}
      {loading ? <ActivityIndicator color={colors.textMuted} style={styles.spinner} /> : null}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  spinner: { padding: space.lg },
})
