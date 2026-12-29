// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Focusable "Skip Intro" and "Skip Outro" button, mounted only while playback is inside a detected segment

import { StyleSheet } from 'react-native'
import FocusPressable from '../FocusPressable'
import { pagePadding } from '../../layout'
import { colors, focus, radius, space } from '../../theme'
import { dp } from '../../scale'
import Txt from '../Txt'

export default function SkipButton({
  label,
  takeFocus = true,
  onPress,
  onFocusAny,
  onBlurAny,
}: {
  label: string
  takeFocus?: boolean
  onPress: () => void
  onFocusAny?: () => void
  onBlurAny?: () => void
}) {
  return (
    <FocusPressable
      scale={focus.scale}
      clearance={0}
      frameStyle={styles.anchor}
      onPress={onPress}
      hasTVPreferredFocus={takeFocus}
      onFocus={onFocusAny}
      onBlur={onBlurAny}
      style={styles.button}
      focusedStyle={styles.buttonFocused}
    >
      {(focused) => (
        <Txt weight="semibold" color={focused ? 'onPrimary' : 'text'}>
          {label}
        </Txt>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    right: pagePadding,
    bottom: dp(170),
  },
  button: {
    paddingVertical: space.md,
    paddingHorizontal: space.xl,
    borderRadius: radius.md,
    backgroundColor: colors.scrim,
    borderColor: colors.border,
  },
  buttonFocused: { backgroundColor: colors.primary },
})
