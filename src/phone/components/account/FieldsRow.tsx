// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Settings row with its text at the right that opens the fields behind it in a sheet

import { useEffect, useState } from 'react'
import { StyleSheet, View, type TextInputProps } from 'react-native'
import { t } from '../../../i18n'
import { space } from '../../theme'
import Button from '../Button'
import ListRow from '../ListRow'
import Sheet from '../Sheet'
import TextField from '../TextField'

export interface FieldSpec<Key extends string> {
  key: Key
  label: string
  value: string
  input?: Omit<TextInputProps, 'value' | 'onChangeText'>
}

export default function FieldsRow<Key extends string>({
  title,
  fields,
  onSave,
}: {
  title: string
  fields: Array<FieldSpec<Key>>
  onSave: (values: Record<Key, string>) => void
}) {
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState({} as Record<Key, string>)

  useEffect(() => {
    if (open) setValues(Object.fromEntries(fields.map((field) => [field.key, field.value])) as Record<Key, string>)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const changed = fields.some((field) => (values[field.key] ?? '').trim() !== field.value)
  const save = () => {
    setOpen(false)
    if (changed) onSave(Object.fromEntries(fields.map((field) => [field.key, (values[field.key] ?? '').trim()])) as Record<Key, string>)
  }

  return (
    <>
      <ListRow title={title} value={fields.map((field) => field.value).filter(Boolean).join(' ')} chevron onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title={title}>
        <View style={styles.body}>
          {fields.map((field, index) => (
            <TextField
              key={field.key}
              label={field.label}
              value={values[field.key] ?? ''}
              onChangeText={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
              autoFocus={index === 0}
              returnKeyType="done"
              onSubmitEditing={save}
              {...field.input}
            />
          ))}
          <Button label={t('common.save')} disabled={!changed} onPress={save} style={styles.save} />
        </View>
      </Sheet>
    </>
  )
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.md },
  save: { marginTop: space.xs },
})
