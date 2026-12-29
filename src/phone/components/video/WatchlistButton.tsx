// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Adds or removes a title from the user's own watchlists in a sheet, with a field that creates a new one and adds the title to it

import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { t } from '../../../i18n'
import { addUserListItem, createUserListWith, getUserListsFor, removeUserListItem, type Membership } from '../../../api'
import { showToast } from '../../feedback'
import { space } from '../../theme'
import Button from '../Button'
import IconButton from '../IconButton'
import ListRow from '../ListRow'
import Sheet from '../Sheet'
import TextField from '../TextField'
import Txt from '../Txt'

export default function WatchlistButton({ mediaId, style }: { mediaId: string; style?: StyleProp<ViewStyle> }) {
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<Membership[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    let alive = true
    getUserListsFor(mediaId).then((next) => { if (alive) setEntries(next) }).catch(() => { if (alive) setEntries([]) })
    return () => { alive = false }
  }, [mediaId])

  useEffect(load, [load])
  useEffect(() => (open ? load() : undefined), [open, load])

  const toggle = async (entry: Membership) => {
    try {
      if (entry.contains) await removeUserListItem(entry.id, mediaId)
      else await addUserListItem(entry.id, mediaId)
      setEntries((current) => current.map((item) => (item.id === entry.id ? { ...item, contains: !entry.contains } : item)))
      if (!entry.contains) showToast(t('addToList.added', { name: entry.name }))
    } catch {
      showToast(t('addToList.updateFailed'), 'error')
    }
  }

  const create = async () => {
    const trimmed = name.trim()
    if (!trimmed || busy) return
    setBusy(true)
    try {
      const created = await createUserListWith(trimmed, mediaId)
      setName('')
      setEntries((current) => [...current, created])
      showToast(t('addToList.added', { name: created.name }))
    } catch {
      showToast(t('addToList.createFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const inAny = entries.some((entry) => entry.contains)
  return (
    <>
      <Button
        label={inAny ? t('addToList.inLists') : t('addToList.add')}
        icon={inAny ? 'check' : 'plus'}
        kind="secondary"
        tile
        style={style}
        onPress={() => setOpen(true)}
      />
      <Sheet visible={open} onClose={() => setOpen(false)} title={t('addToList.add')}>
        {entries.length === 0 ? <Txt variant="secondary" style={styles.empty}>{t('addToList.empty')}</Txt> : null}
        {entries.map((entry) => (
          <ListRow key={entry.id} title={entry.name} icon="list" selected={entry.contains} onPress={() => void toggle(entry)} />
        ))}
        <View style={styles.create}>
          <View style={styles.field}>
            <TextField
              label={t('addToList.newPlaceholder')}
              value={name}
              onChangeText={setName}
              onSubmitEditing={() => void create()}
              returnKeyType="done"
            />
          </View>
          <IconButton icon="plus" label={t('common.add')} onPress={() => void create()} filled disabled={!name.trim() || busy} />
        </View>
      </Sheet>
    </>
  )
}

const styles = StyleSheet.create({
  empty: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  create: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md },
  field: { flex: 1 },
})
