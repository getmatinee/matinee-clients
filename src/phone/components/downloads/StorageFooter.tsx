// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Last line of the Downloads page, the space the downloads take on the device, with the cleanup of files no saved account owns above it

import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { formatBytes, inspectDownloadStorage, removeUnassignedDownloads, type DownloadStorage } from '../../../offline'
import { confirm, showToast } from '../../feedback'
import { space } from '../../theme'
import Button from '../Button'
import Icon from '../Icon'
import Section from '../Section'
import Txt from '../Txt'

// The totals move only when a download gains or loses files, which the fingerprint tracks
export default function StorageFooter({ fingerprint }: { fingerprint: string }) {
  const [storage, setStorage] = useState<DownloadStorage | null>(null)
  const [failed, setFailed] = useState(false)
  const [epoch, setEpoch] = useState(0)
  const [removing, setRemoving] = useState(false)

  useEffect(() => {
    let cancelled = false
    inspectDownloadStorage()
      .then((next) => {
        if (cancelled) return
        setStorage(next)
        setFailed(false)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [fingerprint, epoch])

  const cleanup = async () => {
    const ok = await confirm({ title: t('downloads.removeUnassigned'), message: t('downloads.removeUnassignedConfirm'), confirmLabel: t('common.remove'), destructive: true })
    if (!ok) return
    setRemoving(true)
    try {
      await removeUnassignedDownloads()
    } catch {
      showToast(t('offline.removeFailed'), 'error')
    } finally {
      setRemoving(false)
      setEpoch((value) => value + 1)
    }
  }

  if (failed && !storage) {
    return (
      <View style={styles.failed}>
        <Txt variant="caption">{t('downloads.storageFailed')}</Txt>
        <Button label={t('common.retry')} kind="ghost" compact onPress={() => setEpoch((value) => value + 1)} />
      </View>
    )
  }
  if (!storage) return null

  return (
    <View style={styles.foot}>
      {storage.unassignedPaths.length > 0 ? (
        <Section>
          <View style={styles.body}>
            <Txt variant="secondary">{t('downloads.unassignedUsage', { size: formatBytes(storage.unassignedBytes) })}</Txt>
            <Button label={t('downloads.removeUnassigned')} kind="danger" busy={removing} onPress={() => void cleanup()} />
          </View>
        </Section>
      ) : null}
      <View style={styles.usage}>
        <Icon name="hard-drive" size={14} color="textSubtle" />
        <Txt variant="caption">{t('downloads.totalUsage', { size: formatBytes(storage.totalBytes) })}</Txt>
      </View>
    </View>
  )
}

// The auto margin takes the room a short page leaves, so the line rests at the foot of the page and follows a long list
const styles = StyleSheet.create({
  foot: { gap: space.lg, marginTop: 'auto' },
  failed: { alignItems: 'center', gap: space.xs, marginTop: 'auto' },
  usage: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs },
  body: { gap: space.md, padding: space.lg },
})
