// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Short notice in the lower right corner that confirms what a remote press did, without taking the focus

import { useRef } from 'react'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { colors, radius, space } from '../theme'
import { pagePadding, safeMarginY } from '../layout'
import { dp } from '../scale'
import { Fade } from './motion'
import Txt from './Txt'

// An empty message fades the last one out instead of blanking it first
export default function Notice({ message, tone, style }: { message: string; tone?: 'error'; style?: StyleProp<ViewStyle> }) {
  const shown = useRef({ message, tone })
  if (message) shown.current = { message, tone }
  if (!shown.current.message) return null
  return (
    <Fade visible={message !== ''} appear style={[styles.notice, style]} pointerEvents="none">
      <Txt weight="semibold" color={shown.current.tone === 'error' ? 'error' : 'text'}>
        {shown.current.message}
      </Txt>
    </Fade>
  )
}

const styles = StyleSheet.create({
  notice: {
    position: 'absolute',
    right: pagePadding,
    bottom: safeMarginY,
    maxWidth: dp(520),
    paddingVertical: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: dp(1),
    borderColor: colors.border,
  },
})
