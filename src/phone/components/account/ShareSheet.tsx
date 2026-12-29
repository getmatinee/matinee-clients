// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Picks the users a playlist or a watchlist is shared with, the web share dialog on a sheet

import { useEffect, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { getShares, saveShares, type CollectionKind, type ShareUser } from '../../api/collections'
import { showToast } from '../../feedback'
import { space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Button from '../Button'
import ListRow from '../ListRow'
import Sheet from '../Sheet'
import Txt from '../Txt'

export default function ShareSheet({
  visible,
  kind,
  targetId,
  onClose,
}: {
  visible: boolean
  kind: CollectionKind
  targetId: string
  onClose: () => void
}) {
  const colors = useColors()
  const [users, setUsers] = useState<ShareUser[] | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    setUsers(null)
    getShares(kind, targetId)
      .then((list) => {
        if (!cancelled) setUsers(list)
      })
      .catch(() => {
        if (cancelled) return
        showToast(t('share.loadFailed'), 'error')
        onClose()
      })
    return () => {
      cancelled = true
    }
  }, [visible, kind, targetId])

  const toggle = (id: string) => {
    setUsers((prev) => prev?.map((user) => (user.id === id ? { ...user, shared: !user.shared } : user)) ?? null)
  }

  const save = async () => {
    if (!users) return
    setBusy(true)
    try {
      await saveShares(kind, targetId, users.filter((user) => user.shared).map((user) => user.id))
      showToast(t('share.updated'))
      onClose()
    } catch {
      showToast(t('share.saveFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={t('share.title')}>
      {users === null ? (
        <ActivityIndicator color={colors.textMuted} style={styles.spinner} />
      ) : users.length === 0 ? (
        <Txt variant="secondary" style={styles.note}>{t('share.noOtherUsers')}</Txt>
      ) : (
        users.map((user) => (
          <ListRow key={user.id} title={user.username} subtitle={user.email} toggle={{ value: user.shared, onChange: () => toggle(user.id) }} />
        ))
      )}
      <View style={styles.actions}>
        <Button label={t('common.cancel')} kind="secondary" onPress={onClose} style={styles.flex} />
        <Button label={t('common.save')} onPress={() => void save()} busy={busy} disabled={!users || users.length === 0} style={styles.flex} />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  spinner: { padding: space.xl },
  note: { paddingHorizontal: space.lg, paddingVertical: space.md },
  actions: { flexDirection: 'row', gap: space.md, padding: space.lg },
  flex: { flex: 1 },
})
