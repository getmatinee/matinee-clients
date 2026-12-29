// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Rounded search input with a leading glass, a focus edge and a clear button once there is text

import { useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { t } from '../../../i18n'
import { inputText, radius, space } from '../../theme'
import { useColors } from '../../ThemeContext'
import FocusEdge from '../FocusEdge'
import Icon from '../Icon'
import IconButton from '../IconButton'

export default function SearchField({
  value,
  onChangeText,
  placeholder,
  onSubmit,
}: {
  value: string
  onChangeText: (value: string) => void
  placeholder: string
  onSubmit?: () => void
}) {
  const colors = useColors()
  const [focused, setFocused] = useState(false)
  return (
    <View style={[styles.field, { backgroundColor: colors.fill2 }]}>
      <Icon name="search" size={18} color="textSubtle" />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textSubtle}
        selectionColor={colors.primary}
        keyboardAppearance={colors.scheme}
        style={[styles.input, { color: colors.text }]}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        enterKeyHint="search"
        clearButtonMode="never"
        accessibilityLabel={placeholder}
        onSubmitEditing={onSubmit}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {value ? <IconButton icon="x" label={t('phone.browseClearSearch')} size={18} color="textMuted" onPress={() => onChangeText('')} /> : null}
      <FocusEdge focused={focused} />
    </View>
  )
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44, paddingLeft: space.md, borderRadius: radius.control },
  input: { flex: 1, minHeight: 44, paddingVertical: space.sm, ...inputText },
})
