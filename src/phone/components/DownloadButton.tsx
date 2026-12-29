// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Download action of the detail pages. It shows the transfer with cancel, a finished download with remove, or a failure with retry and its reason

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { t } from '../../i18n'
import {
  downloadFailureText,
  downloadProgressLabel,
  useFileDownloadState,
  useItemTransfer,
  useOfflineItem,
  type DownloadRequest,
} from '../../offline'
import { space } from '../theme'
import { actionTile } from './ActionRow'
import Button from './Button'
import ProgressBar from './ProgressBar'
import Txt from './Txt'
import DownloadOptionsSheet from './downloads/DownloadOptionsSheet'
import { cancelItem, offeredActions, removeItem } from './downloads/downloadFlows'
import { startDownload } from './downloads/EpisodeDownloadRow'
import { hasAllFiles, isWaiting, tileTap, transferLook, type DownloadPicker, type TransferLook } from './downloads/downloadText'
import { usePop } from './usePop'

// tile takes an equal share of an action row
export default function DownloadButton({
  request,
  picker = 'none',
  onOpenPicker,
  tile = false,
}: {
  request: DownloadRequest | null
  picker?: DownloadPicker
  onOpenPicker?: () => void
  tile?: boolean
}) {
  const item = useOfflineItem(request?.mediaId)
  const transfer = useItemTransfer(request?.mediaId)
  const single = useFileDownloadState(request?.mediaId, request?.files.length === 1 ? request.files[0].mediaFileId : undefined)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const done = Boolean(request && item?.status === 'ready' && hasAllFiles(request, item))
  const popped = usePop(done)

  if (!request) return null
  if (picker === 'none' && request.files.length === 0) return null
  const share = tile ? actionTile : undefined
  const tap = tileTap(picker, offeredActions(item), done)

  const press = () => {
    if (tap === 'picker') onOpenPicker?.()
    else if (tap === 'options') setOptionsOpen(true)
    else if (tap === 'cancel' && item) void cancelItem(item)
    else if (tap === 'remove' && item) void removeItem(item)
    else if (tap === 'start') startDownload(request)
  }

  const options = picker === 'video' ? (
    <DownloadOptionsSheet visible={optionsOpen} request={request} onConfirm={(choice) => startDownload({ ...request, ...choice })} onClose={() => setOptionsOpen(false)} />
  ) : null

  if (item && (item.status === 'queued' || item.status === 'downloading')) {
    const waiting = isWaiting(item)
    const look: TransferLook = waiting ? { label: downloadProgressLabel(item), bar: null } : transferLook(t, item.status, transfer, single)
    const cancels = tap === 'cancel'
    return (
      <View style={[styles.stack, share]}>
        <Button
          label={look.label}
          icon={waiting ? 'clock' : cancels ? 'x' : 'download'}
          kind="secondary"
          tile={tile}
          onPress={press}
          accessibilityLabel={cancels ? `${t('offline.cancelDownload')}, ${look.label}` : look.label}
        />
        {look.bar === null ? null : <ProgressBar value={look.bar} />}
      </View>
    )
  }

  if (item?.status === 'error') {
    const reason = downloadFailureText(item)
    return (
      <View style={[styles.stack, share]}>
        <Button label={t('offline.retry')} icon="alert-circle" kind="danger" tile={tile} onPress={press} />
        {reason ? <Txt variant="caption" color="danger" numberOfLines={2} style={tile ? styles.centered : null}>{reason}</Txt> : null}
        {options}
      </View>
    )
  }

  if (item && done) {
    return (
      <Animated.View style={[share, popped]}>
        <Button label={t('offline.downloaded')} icon="check-circle" kind="secondary" tile={tile} onPress={press} />
      </Animated.View>
    )
  }

  return (
    <>
      <Button label={t('common.download')} icon="download" kind="secondary" tile={tile} style={share} onPress={press} />
      {options}
    </>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.xs },
  centered: { textAlign: 'center' },
})
