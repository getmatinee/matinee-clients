// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Side sheet that ticks the lists or playlists one title or track belongs to, with a dialog that creates a new one

import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import type { Membership } from '../api'
import { useBackHandler } from '../hooks/useBackHandler'
import { useFocusPulse } from '../hooks/useFocusPulse'
import { t } from '../i18n'
import { colors, space } from '../theme'
import Dialog from './Dialog'
import FocusButton from './FocusButton'
import FocusInput from './FocusInput'
import MenuRow from './MenuRow'
import SideSheet, { SheetList, sheetStyles } from './SideSheet'
import Txt from './Txt'

// load, toggle and create are the calls of one kind of collection. A change shows at once and is taken back when the server refuses it
export default function MembershipSheet({
  heading,
  emptyText,
  newLabel,
  loadError,
  load,
  toggle,
  create,
  onClose,
}: {
  heading: string
  emptyText: string
  newLabel: string
  loadError: string
  load: () => Promise<Membership[]>
  toggle: (entry: Membership, contains: boolean) => Promise<unknown>
  create: (name: string) => Promise<Membership>
  onClose: () => void
}) {
  const [entries, setEntries] = useState<Membership[] | null>(null)
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [createError, setCreateError] = useState('')
  const [newName, setNewName] = useState('')
  const [firstEntryId, setFirstEntryId] = useState('')
  const [newRefocus, pulseNewFocus] = useFocusPulse()
  const inFooterRef = useRef(false)
  const createOpenRef = useRef(false)
  const creatingRef = useRef(false)
  createOpenRef.current = createOpen

  // Only a viewer who has not reached the footer yet gets the focus moved, since the entries can take long to load
  const startFocus = (first?: Membership) => {
    if (inFooterRef.current) return
    if (first) setFirstEntryId(first.id)
    else pulseNewFocus()
  }

  // The sheet is mounted for one title or track, so the entries are loaded once and not again when the caller renders
  useEffect(() => {
    let alive = true
    load()
      .then((all) => {
        if (!alive) return
        setEntries(all)
        startFocus(all[0])
      })
      .catch(() => {
        if (!alive) return
        setError(loadError)
        startFocus()
      })
    return () => {
      alive = false
    }
  }, [])

  useBackHandler(() => {
    if (createOpen) return false
    onClose()
    return true
  })

  const mark = (id: string, contains: boolean) =>
    setEntries((prev) => (prev ?? []).map((entry) => (entry.id === id ? { ...entry, contains } : entry)))

  const flip = async (entry: Membership) => {
    const next = !entry.contains
    mark(entry.id, next)
    try {
      await toggle(entry, next)
    } catch {
      mark(entry.id, !next)
      setError(t('common.changeSaveFailed'))
    }
  }

  const openCreate = () => {
    setCreateError('')
    setCreateOpen(true)
  }

  const closeCreate = () => {
    setCreateOpen(false)
    pulseNewFocus()
  }

  const add = async () => {
    const name = newName.trim()
    if (!name || creatingRef.current) return
    creatingRef.current = true
    setCreateError('')
    try {
      const created = await create(name)
      setEntries((prev) => [...(prev ?? []), created])
      setNewName('')
      if (createOpenRef.current) closeCreate()
    } catch {
      setCreateError(t('common.changeSaveFailed'))
    } finally {
      creatingRef.current = false
    }
  }

  const enterFooter = () => {
    inFooterRef.current = true
  }

  return (
    <SideSheet
      extra={
        createOpen ? (
          <Dialog
            title={newLabel}
            onBack={closeCreate}
            actions={
              <>
                <FocusButton label={t('common.cancel')} onPress={closeCreate} />
                <FocusButton label={t('common.create')} onPress={() => void add()} primary />
              </>
            }
          >
            <View style={styles.dialogInput}>
              <FocusInput value={newName} onChangeText={setNewName} onSubmitEditing={() => void add()} hasTVPreferredFocus accessibilityLabel={newLabel} />
            </View>
            {createError !== '' && (
              <Txt variant="caption" color="error" style={styles.error}>
                {createError}
              </Txt>
            )}
          </Dialog>
        ) : undefined
      }
    >
      <Txt variant="section" style={sheetStyles.heading}>
        {heading}
      </Txt>
      <SheetList>
        {entries == null && error === '' && <ActivityIndicator color={colors.primaryLight} />}
        {entries != null && entries.length === 0 && <Txt variant="secondary">{emptyText}</Txt>}
        {(entries ?? []).map((entry) => (
          <MenuRow key={entry.id} label={entry.name} active={entry.contains} hasTVPreferredFocus={entry.id === firstEntryId} onPress={() => void flip(entry)} />
        ))}
        {error !== '' && (
          <Txt variant="caption" color="error" style={styles.error}>
            {error}
          </Txt>
        )}
      </SheetList>
      <View style={[sheetStyles.footer, styles.footerGap]}>
        <MenuRow label={newLabel} onPress={openCreate} onFocus={enterFooter} hasTVPreferredFocus={newRefocus} />
        <MenuRow label={t('common.cancel')} onPress={onClose} onFocus={enterFooter} />
      </View>
    </SideSheet>
  )
}

const styles = StyleSheet.create({
  error: { marginTop: space.sm },
  footerGap: { gap: space.xs },
  dialogInput: { alignSelf: 'stretch', marginTop: space.lg },
})
