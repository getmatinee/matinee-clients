// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Labelled text input with an inline error and a focus edge, sized for thumbs and wired for password managers

import { useState, type ComponentRef, type Ref } from 'react'
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native'
import { inputText, radius, space } from '../theme'
import { useColors } from '../ThemeContext'
import FocusEdge from './FocusEdge'
import Txt from './Txt'

export default function TextField({
  label,
  error,
  hint,
  style,
  inputRef,
  onFocus,
  onBlur,
  ...rest
}: TextInputProps & { label: string; error?: string | null; hint?: string; inputRef?: Ref<ComponentRef<typeof TextInput>> }) {
  const colors = useColors()
  const [focused, setFocused] = useState(false)
  return (
    <View style={styles.field}>
      <Txt variant="label">{label}</Txt>
      <View>
        <TextInput
          ref={inputRef}
          placeholderTextColor={colors.textSubtle}
          selectionColor={colors.primary}
          keyboardAppearance={colors.scheme}
          accessibilityLabel={label}
          onFocus={(event) => {
            setFocused(true)
            onFocus?.(event)
          }}
          onBlur={(event) => {
            setFocused(false)
            onBlur?.(event)
          }}
          {...rest}
          style={[
            styles.input,
            { color: colors.text, backgroundColor: colors.fill, borderColor: error ? colors.danger : colors.border },
            style,
          ]}
        />
        <FocusEdge focused={focused && !error} />
      </View>
      {error ? <Txt variant="caption" color="danger">{error}</Txt> : hint ? <Txt variant="caption">{hint}</Txt> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...inputText,
  },
})
