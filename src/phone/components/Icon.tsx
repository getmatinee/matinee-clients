// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Feather glyphs, the set the web interface draws its icons from

import Feather from '@expo/vector-icons/Feather'
import type { ComponentProps } from 'react'
import type { ColorRole } from '../theme'
import { useColors } from '../ThemeContext'

export type IconName = ComponentProps<typeof Feather>['name']

// tint takes a resolved colour from a host such as the tab bar and wins over the role
export default function Icon({ name, size = 22, color = 'text', tint }: { name: IconName; size?: number; color?: ColorRole; tint?: string }) {
  const colors = useColors()
  return <Feather name={name} size={size} color={tint ?? colors[color]} />
}
