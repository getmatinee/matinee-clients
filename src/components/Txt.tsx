// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The one Text of the app. A variant bundles family, size, line height and colour, so no screen sets them itself

import { Text, type TextProps, type TextStyle } from 'react-native'
import { colors, fonts, textStyles, type TextRole } from '../theme'

const base: TextStyle = { includeFontPadding: false }
const tabularNums: TextStyle = { fontVariant: ['tabular-nums'] }

export default function Txt({
  variant = 'body',
  weight,
  color,
  tabular = false,
  style,
  ...rest
}: TextProps & {
  variant?: TextRole
  weight?: keyof typeof fonts
  color?: keyof typeof colors
  tabular?: boolean
}) {
  return (
    <Text
      {...rest}
      style={[
        textStyles[variant],
        base,
        weight ? { fontFamily: fonts[weight] } : null,
        color ? { color: colors[color] } : null,
        tabular ? tabularNums : null,
        style,
      ]}
    />
  )
}
