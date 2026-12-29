// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Text of the phone app. Large variants stop growing at 1.3 times the system size

import { Text, type TextProps, type TextStyle } from 'react-native'
import { fonts } from '../../theme'
import { DISPLAY_SCALE_LIMIT, capsFontScale, roleColor, textStyles, type ColorRole, type TextRole } from '../theme'
import { useColors } from '../ThemeContext'

const base: TextStyle = { includeFontPadding: false }
const tabularNums: TextStyle = { fontVariant: ['tabular-nums'] }

export default function Txt({
  variant = 'body',
  weight,
  color,
  tabular = false,
  style,
  maxFontSizeMultiplier,
  ...rest
}: TextProps & {
  variant?: TextRole
  weight?: keyof typeof fonts
  color?: ColorRole
  tabular?: boolean
}) {
  const colors = useColors()
  return (
    <Text
      {...rest}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? (capsFontScale(variant) ? DISPLAY_SCALE_LIMIT : undefined)}
      style={[
        textStyles[variant],
        base,
        { color: colors[color ?? roleColor[variant]] },
        weight ? { fontFamily: fonts[weight] } : null,
        tabular ? tabularNums : null,
        style,
      ]}
    />
  )
}
