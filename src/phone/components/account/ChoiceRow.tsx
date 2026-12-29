// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Settings row with the chosen value at the right that opens its options in a sheet

import { useState } from 'react'
import type { IconName } from '../Icon'
import ListRow from '../ListRow'
import OptionSheet, { type Option } from './OptionSheet'

// value replaces the label of the chosen option in the row, where the option carries more than the row has room for
export default function ChoiceRow({
  title,
  icon,
  options,
  selected,
  value,
  loading,
  onSelect,
}: {
  title: string
  icon?: IconName
  options: Option[]
  selected: string
  value?: string
  loading?: boolean
  onSelect: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ListRow icon={icon} title={title} value={value ?? options.find((option) => option.value === selected)?.label} chevron onPress={() => setOpen(true)} />
      <OptionSheet visible={open} title={title} options={options} selected={selected} loading={loading} onSelect={onSelect} onClose={() => setOpen(false)} />
    </>
  )
}
