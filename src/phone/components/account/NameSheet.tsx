// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sheet with one name field for creating or renaming a playlist or a watchlist

import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { space } from '../../theme'
import Button from '../Button'
import Sheet from '../Sheet'
import TextField from '../TextField'

// onSubmit resolves true when the sheet may close, false keeps the typed name for another try
export default function NameSheet({
  visible,
  title,
  label,
  initial = '',
  actionLabel,
  onSubmit,
  onClose,
}: {
  visible: boolean
  title: string
  label: string
  initial?: string
  actionLabel: string
  onSubmit: (name: string) => Promise<boolean>
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (visible) setName(initial)
  }, [visible, initial])

  const submit = async () => {
    const trimmed = name.trim()
    if (!trimmed || busy) return
    setBusy(true)
    try {
      if (await onSubmit(trimmed)) onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <View style={styles.body}>
        <TextField
          label={label}
          value={name}
          onChangeText={setName}
          autoFocus
          maxLength={200}
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
        />
        <Button label={actionLabel} onPress={() => void submit()} busy={busy} disabled={!name.trim()} />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.md },
})
