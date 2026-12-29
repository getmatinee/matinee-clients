// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Download row in the sheet of one episode, which starts, cancels, removes or retries that episode alone inside the download of its series

import { t } from '../../../i18n'
import {
  downloadFailureText,
  downloadProgressLabel,
  enqueueDownload,
  useFileDownloadState,
  useOfflineItem,
  type DownloadRequest,
  type FileDownloadState,
} from '../../../offline'
import { afterClose } from '../account/MenuSheet'
import ListRow from '../ListRow'
import { cancelEpisode, removeEpisode, showEnqueueFailure } from './downloadFlows'
import { fileControl, fileControlLabel, retryRequest } from './downloadText'

// Fire and forget, a refusal reaches the user as a toast
export function startDownload(request: DownloadRequest): void {
  enqueueDownload(request).catch(showEnqueueFailure)
}

function reasonText(state: FileDownloadState, lastError: string | undefined): string {
  if (state.kind === 'waiting' && state.reason) return downloadProgressLabel({ status: 'queued', reason: state.reason })
  if (state.kind === 'failed') return downloadFailureText({ reason: state.reason, lastError })
  return ''
}

// request is the series request for this one episode, as episodeDownloadRequest builds it
export default function EpisodeDownloadRow({ request, mediaFileId, onClose }: { request: DownloadRequest; mediaFileId: string; onClose: () => void }) {
  const state = useFileDownloadState(request.mediaId, mediaFileId)
  const owner = useOfflineItem(request.mediaId, (item) => item?.owner)
  const storageId = useOfflineItem(request.mediaId, (item) => item?.storageId)
  const pending = useOfflineItem(request.mediaId, (item) => item?.pendingRequest)
  const lastError = useOfflineItem(request.mediaId, (item) => item?.lastError)
  const control = fileControl(state)
  const title = request.files.find((file) => file.mediaFileId === mediaFileId)?.title || request.title

  const press = () => {
    if (control.action === 'start') {
      startDownload(state.kind === 'failed' ? retryRequest(pending, request, mediaFileId) : request)
      return
    }
    if (!owner || !storageId) return
    const key = { mediaId: request.mediaId, owner, storageId }
    void (control.action === 'cancel' ? cancelEpisode(key, title, mediaFileId) : removeEpisode(key, title, mediaFileId))
  }

  return (
    <ListRow
      icon={control.action === 'remove' ? 'trash-2' : control.icon}
      title={fileControlLabel(t, state, reasonText(state, lastError))}
      onPress={() => {
        onClose()
        afterClose(press)
      }}
    />
  )
}
