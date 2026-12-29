// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Detail overview paragraph that becomes a focus stop only once its text is cut off

import { useState } from 'react'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { t } from '../i18n'
import { colors, radius, space } from '../theme'
import FocusPressable from './FocusPressable'
import Txt from './Txt'

// Text blocks show focus by their background alone, since a ring would push the text off the column
export default function OverviewBlock({
  text,
  lines = 6,
  style,
  onFocus,
}: {
  text?: string
  lines?: number
  style?: StyleProp<ViewStyle>
  onFocus?: () => void
}) {
  const [lineCount, setLineCount] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)

  if (!text) return null

  const truncated = (lineCount ?? 0) > lines

  return (
    <FocusPressable
      ring={false}
      focusable={truncated}
      onPress={() => setExpanded((current) => !current)}
      onFocus={onFocus}
      style={[styles.box, style]}
      focusedStyle={styles.boxFocused}
    >
      {(focused) => (
        <>
          <Txt
            numberOfLines={lineCount == null || expanded ? undefined : lines}
            onTextLayout={(event) => {
              if (lineCount == null) setLineCount(event.nativeEvent.lines.length)
            }}
          >
            {text}
          </Txt>
          {truncated && (
            <Txt variant="caption" weight="medium" color={focused ? 'primaryLight' : undefined} style={styles.hint}>
              {expanded ? t('common.showLess') : t('common.showMore')}
            </Txt>
          )}
        </>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  box: {
    marginTop: space.lg,
    marginHorizontal: -space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.sm,
  },
  boxFocused: { backgroundColor: colors.surface },
  hint: { marginTop: space.xs },
})
