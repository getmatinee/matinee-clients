// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Actions of a download with their confirmations

import { t } from '../../../i18n'
import {
  canRetryDownload,
  cancelDownload,
  cancelDownloadFiles,
  removeDownload,
  removeDownloadFiles,
  retryDownload,
  type DownloadedItem,
} from '../../../offline'
import { confirm, showToast } from '../../feedback'
import { cancelConfirmKey, itemActions, type ItemAction } from './downloadText'

type ItemKey = Pick<DownloadedItem, 'mediaId' | 'owner' | 'storageId'>

interface Question {
  title: string
  message: string
  confirmLabel: string
}

export function offeredActions(item: DownloadedItem | undefined): ItemAction[] {
  return itemActions(item, item ? canRetryDownload(item) : false)
}

export function showEnqueueFailure(error: unknown): void {
  showToast(t('offline.enqueueFailed', { error: error instanceof Error ? error.message : String(error) }), 'error')
}

// Never rejects, so a row can await it to hold its button while the retry runs
export async function retryItem(item: DownloadedItem): Promise<void> {
  await retryDownload(item).catch(showEnqueueFailure)
}

// onConfirmed runs between the answer and the work, which lets a sheet close before the download goes
async function confirmed(question: Question, run: () => Promise<void>, failed: string, onConfirmed?: () => void): Promise<void> {
  if (!(await confirm({ ...question, destructive: true }))) return
  onConfirmed?.()
  await run().catch(() => showToast(failed, 'error'))
}

export function cancelItem(item: DownloadedItem, onConfirmed?: () => void): Promise<void> {
  const question = { title: item.title, message: t(cancelConfirmKey(item.mediaType)), confirmLabel: t('offline.cancelDownload') }
  return confirmed(question, () => cancelDownload(item), t('offline.cancelFailed'), onConfirmed)
}

export function removeItem(item: DownloadedItem, onConfirmed?: () => void): Promise<void> {
  const question = { title: item.title, message: t('offline.removeConfirm'), confirmLabel: t('common.remove') }
  return confirmed(question, () => removeDownload(item), t('offline.removeFailed'), onConfirmed)
}

export function cancelEpisode(key: ItemKey, title: string, mediaFileId: string): Promise<void> {
  const question = { title, message: t('offline.cancelEpisodeConfirm'), confirmLabel: t('offline.cancelDownload') }
  return confirmed(question, () => cancelDownloadFiles(key, [mediaFileId]), t('offline.cancelFailed'))
}

export function removeEpisode(key: ItemKey, title: string, mediaFileId: string): Promise<void> {
  const question = { title, message: t('offline.removeEpisodeConfirm'), confirmLabel: t('common.remove') }
  return confirmed(question, () => removeDownloadFiles(key, [mediaFileId]), t('offline.removeFailed'))
}
