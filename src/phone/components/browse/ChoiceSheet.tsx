// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Pill that names the current choice and opens a sheet of the alternatives, the touch form of the web's select fields

import { useState } from 'react'
import { StyleSheet } from 'react-native'
import ListRow from '../ListRow'
import Pill from '../Pill'
import Sheet from '../Sheet'

export interface Choice {
  value: string
  label: string
}

// label stands on the pill instead of the choice, and active marks a pill that narrows the page
export default function ChoiceSheet({
  title,
  choices,
  value,
  label,
  active = false,
  onChange,
}: {
  title: string
  choices: Choice[]
  value: string
  label?: string
  active?: boolean
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const current = choices.find((choice) => choice.value === value) ?? choices[0]
  return (
    <>
      <Pill
        label={label ?? current?.label ?? title}
        selected={active}
        trailingIcon="chevron-down"
        role="button"
        accessibilityLabel={`${title}, ${current?.label ?? ''}`}
        onPress={() => setOpen(true)}
        style={styles.chip}
      />
      <Sheet visible={open} onClose={() => setOpen(false)} title={title}>
        {choices.map((choice) => (
          <ListRow
            key={choice.value}
            title={choice.label}
            selected={choice.value === current?.value}
            onPress={() => {
              setOpen(false)
              if (choice.value !== current?.value) onChange(choice.value)
            }}
          />
        ))}
      </Sheet>
    </>
  )
}

const styles = StyleSheet.create({
  chip: { maxWidth: 220 },
})
