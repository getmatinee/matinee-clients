// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Vertical A-Z jump bar next to title-sorted library grids

import { StyleSheet, View } from 'react-native'
import { colors, space } from '../theme'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'
import { t } from '../i18n'
import { JUMP_LETTERS } from '../sortLetter'
import Txt from './Txt'

export const ALPHABET_BAR_WIDTH = dp(36)

export default function AlphabetBar({
  availableLetters,
  onJump,
}: {
  availableLetters: Set<string>
  onJump: (letter: string) => void
}) {
  return (
    <View style={styles.bar}>
      {JUMP_LETTERS.map((letter) => (
        <Letter key={letter} letter={letter} enabled={availableLetters.has(letter)} onJump={onJump} />
      ))}
    </View>
  )
}

function Letter({
  letter,
  enabled,
  onJump,
}: {
  letter: string
  enabled: boolean
  onJump: (letter: string) => void
}) {
  return (
    <FocusPressable
      ring={false}
      onPress={() => onJump(letter)}
      focusable={enabled}
      disabled={!enabled}
      accessibilityLabel={`${t('alphabetJump.jumpToLetter')} ${letter}`}
      style={styles.letter}
      focusedStyle={styles.letterFocused}
    >
      {(focused) => (
        <Txt
          variant="caption"
          weight="medium"
          color={focused ? 'textOnAccent' : undefined}
          style={!enabled ? styles.letterDisabled : undefined}
        >
          {letter}
        </Txt>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  bar: {
    width: ALPHABET_BAR_WIDTH,
    alignSelf: 'stretch',
    alignItems: 'stretch',
    paddingVertical: space.xs,
  },
  letter: {
    flex: 1,
    minHeight: dp(16),
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: ALPHABET_BAR_WIDTH / 2,
  },
  letterFocused: { backgroundColor: colors.primaryLight },
  letterDisabled: { opacity: 0.35 },
})
