// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Hidden PIN entry of four to six digits, one slot per digit over a real secure input, so the number pad, a hardware keyboard and a screen reader all reach it

import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { AccessibilityInfo, Platform, StyleSheet, TextInput, View } from 'react-native'
import { radius, space } from '../theme'
import { useColors } from '../ThemeContext'
import { PIN_MAX, PIN_MIN, pinComplete, pinDigits } from './account/accountRules'
import Txt from './Txt'

export default function PinField({
  label,
  value,
  onChange,
  onSubmit,
  error,
  hint,
  autoFocus = false,
}: {
  label: string
  value: string
  onChange: (digits: string) => void
  onSubmit: (digits: string) => void
  error?: string | null
  hint?: string
  autoFocus?: boolean
}) {
  const colors = useColors()
  const [focused, setFocused] = useState(false)
  const input = useRef<ComponentRef<typeof TextInput>>(null)

  // Android drops a keyboard request made before a sheet's window has slid in and taken focus
  useEffect(() => {
    if (!autoFocus) return
    const timer = setTimeout(() => input.current?.focus(), 350)
    return () => clearTimeout(timer)
  }, [autoFocus])

  // After a refused PIN the slots are empty and the number pad stays up for the next try. Android reads the error through its live region, iOS has none
  useEffect(() => {
    if (!error) return
    input.current?.focus()
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(error)
  }, [error])

  const change = (raw: string) => {
    const digits = pinDigits(raw)
    onChange(digits)
    if (pinComplete(digits) && digits !== value) onSubmit(digits)
  }

  return (
    <View style={styles.field}>
      <Txt variant="label" importantForAccessibility="no" accessibilityElementsHidden>{label}</Txt>
      <View>
        <View style={styles.slots} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {Array.from({ length: PIN_MAX }, (_, index) => {
            const current = focused && index === Math.min(value.length, PIN_MAX - 1)
            return (
              <View
                key={index}
                style={[styles.slot, { backgroundColor: colors.fill, borderColor: error ? colors.danger : current ? colors.primary : colors.border }]}
              >
                {index < value.length ? <View style={[styles.dot, { backgroundColor: colors.text }]} /> : null}
              </View>
            )
          })}
        </View>
        <TextInput
          ref={input}
          value={value}
          onChangeText={change}
          onSubmitEditing={() => { if (value.length >= PIN_MIN) onSubmit(value) }}
          submitBehavior="submit"
          returnKeyType="go"
          keyboardType="number-pad"
          secureTextEntry
          maxLength={PIN_MAX}
          autoComplete="off"
          textContentType="none"
          importantForAutofill="no"
          autoCorrect={false}
          caretHidden
          contextMenuHidden
          accessibilityLabel={label}
          accessibilityHint={hint}
          keyboardAppearance={colors.scheme}
          selectionColor="transparent"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[StyleSheet.absoluteFill, styles.input]}
        />
      </View>
      {error ? (
        <Txt variant="caption" color="danger" accessibilityLiveRegion="polite">{error}</Txt>
      ) : hint ? (
        <Txt variant="caption" importantForAccessibility="no" accessibilityElementsHidden>{hint}</Txt>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  slots: { flexDirection: 'row', gap: space.sm },
  slot: { flex: 1, maxWidth: 52, height: 52, borderWidth: 1, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 12, height: 12, borderRadius: radius.pill },
  input: { color: 'transparent', backgroundColor: 'transparent' },
})
