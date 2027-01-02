// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// D-pad text input focused through a wrapper Pressable, since the raw EditText's DPAD_CENTER toggle is unreliable

import { useRef, useState } from 'react'
import { Platform, StyleSheet, TextInput, type TextInputInstance, type TextInputProps } from 'react-native'
import { colors, inputBase, space, textStyles } from '../theme'
import FocusPressable from './FocusPressable'
import Txt from './Txt'

type FocusInputProps = TextInputProps & { hasTVPreferredFocus?: boolean }

export default function FocusInput(props: FocusInputProps) {
  return Platform.OS === 'ios' ? <KeyboardInput {...props} /> : <EditInput {...props} />
}

// The wrapper holds the focus, so a screen reader finds the name and the text there. Passwords stay unspoken
function spoken({ value, placeholder, secureTextEntry, accessibilityLabel }: FocusInputProps) {
  return { accessibilityLabel: accessibilityLabel ?? placeholder, accessibilityValue: value && !secureTextEntry ? { text: value } : undefined }
}

function EditInput({ value, onChangeText, hasTVPreferredFocus, ...inputProps }: FocusInputProps) {
  const ref = useRef<TextInputInstance>(null)
  return (
    <FocusPressable
      {...spoken({ value, ...inputProps })}
      focusable
      hasTVPreferredFocus={hasTVPreferredFocus}
      onPress={() => ref.current?.focus()}
      style={styles.wrap}
    >
      <TextInput
        ref={ref}
        focusable={false}
        style={styles.inner}
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor={colors.textMuted}
        {...inputProps}
      />
    </FocusPressable>
  )
}

// The tvOS text field draws its own look, so it only exists while the keyboard covers it
function KeyboardInput({ value, hasTVPreferredFocus, style, placeholder, secureTextEntry, ...inputProps }: FocusInputProps) {
  const [typing, setTyping] = useState(false)
  const shown = secureTextEntry ? '*'.repeat(value?.length ?? 0) : value
  return (
    <FocusPressable
      {...spoken({ value, placeholder, secureTextEntry, ...inputProps })}
      focusable
      hasTVPreferredFocus={hasTVPreferredFocus}
      onPress={() => setTyping(true)}
      style={styles.wrap}
    >
      <Txt numberOfLines={1} ellipsizeMode="head" style={[styles.inner, style, !shown && styles.placeholder]}>
        {shown || placeholder || ' '}
      </Txt>
      {typing && (
        <TextInput
          {...inputProps}
          autoFocus
          value={value}
          placeholder={placeholder}
          secureTextEntry={secureTextEntry}
          onBlur={() => setTyping(false)}
          style={[StyleSheet.absoluteFill, styles.unseen]}
        />
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  wrap: { ...inputBase, paddingVertical: 0, paddingHorizontal: 0 },
  inner: { ...textStyles.body, paddingHorizontal: space.md, paddingVertical: space.sm },
  placeholder: { color: colors.textMuted },
  unseen: { opacity: 0 },
})
