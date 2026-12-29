// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Puts one track in or out of the user's own playlists, or into a new one named on the spot

import { useEffect, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { addPlaylistTrack, createPlaylist, getPlaylists, removePlaylistTrack, type Playlist } from '../../../api'
import { t } from '../../../i18n'
import { showToast } from '../../feedback'
import { space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Button from '../Button'
import ListRow from '../ListRow'
import Sheet from '../Sheet'
import TextField from '../TextField'
import Txt from '../Txt'

export default function PlaylistSheet({ mediaFileId, onClose }: { mediaFileId: string | null; onClose: () => void }) {
  const colors = useColors()
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!mediaFileId) return
    let cancelled = false
    setPlaylists(null)
    setFailed(false)
    setName('')
    getPlaylists(mediaFileId)
      .then((all) => {
        if (!cancelled) setPlaylists(all.filter((playlist) => playlist.owner))
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [mediaFileId])

  const toggle = async (playlist: Playlist) => {
    if (!mediaFileId || busyId) return
    setBusyId(playlist.id)
    try {
      if (playlist.contains) await removePlaylistTrack(playlist.id, mediaFileId)
      else await addPlaylistTrack(playlist.id, mediaFileId)
      setPlaylists((list) => list?.map((entry) => (entry.id === playlist.id ? { ...entry, contains: !playlist.contains } : entry)) ?? null)
      if (!playlist.contains) showToast(t('addToList.added', { name: playlist.name }))
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    } finally {
      setBusyId(null)
    }
  }

  const create = async () => {
    const trimmed = name.trim()
    if (!mediaFileId || !trimmed || creating) return
    setCreating(true)
    try {
      const created = await createPlaylist(trimmed)
      await addPlaylistTrack(created.id, mediaFileId)
      setPlaylists((list) => [...(list ?? []), { ...created, owner: true, contains: true, track_count: 1 }])
      setName('')
      showToast(t('addToList.added', { name: created.name }))
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    } finally {
      setCreating(false)
    }
  }

  return (
    <Sheet visible={mediaFileId != null} onClose={onClose} title={t('player.addToPlaylist')}>
      {failed ? (
        <Txt variant="secondary" color="danger" style={styles.message}>{t('playlists.loadFailed')}</Txt>
      ) : playlists === null ? (
        <ActivityIndicator style={styles.spinner} color={colors.textMuted} />
      ) : playlists.length === 0 ? (
        <Txt variant="secondary" style={styles.message}>{t('playlists.empty')}</Txt>
      ) : (
        playlists.map((playlist) => (
          <ListRow
            key={playlist.id}
            icon="list"
            title={playlist.name}
            selected={playlist.contains}
            disabled={busyId === playlist.id}
            onPress={() => void toggle(playlist)}
          />
        ))
      )}
      <View style={[styles.create, { borderTopColor: colors.line }]}>
        <View style={styles.field}>
          <TextField
            label={t('playlists.new')}
            placeholder={t('playlists.newPlaceholder')}
            value={name}
            onChangeText={setName}
            onSubmitEditing={() => void create()}
            returnKeyType="done"
            maxLength={200}
          />
        </View>
        <Button label={t('common.create')} icon="plus" onPress={() => void create()} busy={creating} disabled={!name.trim()} />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  message: { paddingHorizontal: space.lg, paddingVertical: space.md },
  spinner: { paddingVertical: space.xl },
  create: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  field: { flex: 1 },
})
