// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Side sheet with one list of choices, the one in use marked and focused

import type { ReactNode } from 'react'
import { useBackHandler } from '../hooks/useBackHandler'
import MenuRow from './MenuRow'
import SideSheet, { SheetList, sheetStyles } from './SideSheet'
import Txt from './Txt'

export interface Choice<V> {
  value: V
  label: string
}

export default function ChoiceSheet<V extends string | number>({
  heading,
  choices,
  selected,
  preview,
  onSelect,
  onClose,
}: {
  heading: string
  choices: Choice<V>[]
  selected: V
  preview?: ReactNode
  onSelect: (value: V) => void
  onClose: () => void
}) {
  useBackHandler(() => {
    onClose()
    return true
  })
  const listed = choices.some((choice) => choice.value === selected)
  return (
    <SideSheet>
      <Txt variant="section" style={sheetStyles.heading}>
        {heading}
      </Txt>
      {preview}
      <SheetList>
        {choices.map((choice, index) => (
          <MenuRow
            key={choice.value}
            label={choice.label}
            active={choice.value === selected}
            hasTVPreferredFocus={listed ? choice.value === selected : index === 0}
            onPress={() => {
              onSelect(choice.value)
              onClose()
            }}
          />
        ))}
      </SheetList>
    </SideSheet>
  )
}
