// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Texts of the notifications the native downloader posts by itself, and the one-time question for the permission to post them

import Downloads from '../../modules/downloads'
import durable from '../durableStorage'
import { t } from '../i18n'

const PROMPTED_KEY = 'matinee.notifPermissionPrompted'

// Each name is the key the Android and iOS downloaders look their text up by
const NATIVE_STRINGS: Record<string, string> = {
  channelName: 'common.downloads',
  channelDesc: 'notifications.downloadChannelDesc',
  downloadingTitle: 'offline.downloading',
  starting: 'notifications.downloadStarting',
  filePrefix: 'notifications.downloadFilePrefix',
  preparingPrefix: 'notifications.downloadPreparingPrefix',
  cancel: 'common.cancel',
  doneTitle: 'notifications.downloadsFinishedTitle',
  doneBody: 'notifications.downloadsFinishedBody',
  incompleteTitle: 'notifications.downloadsIncompleteTitle',
  incompleteBodyOne: 'notifications.downloadsIncompleteBodyOne',
  incompleteBody: 'notifications.downloadsIncompleteBody',
  storageFull: 'notifications.downloadStorageFull',
  storageError: 'notifications.downloadStorageError',
  waitingTitle: 'notifications.downloadsWaitingTitle',
  waitingBody: 'notifications.downloadsWaitingBody',
  moveFailed: 'notifications.downloadMoveFailed',
  serverRejected: 'notifications.downloadServerRejected',
  renderFailed: 'notifications.downloadRenderFailed',
  renderGone: 'notifications.downloadRenderGone',
  renderTimeout: 'notifications.downloadRenderTimeout',
  unexpectedStatus: 'notifications.downloadUnexpectedStatus',
  closedEarly: 'notifications.downloadClosedEarly',
  statusEndpoint: 'notifications.downloadStatusEndpoint',
  networkUnavailable: 'notifications.downloadNetworkUnavailable',
}

// Placeholders stay in their braces, since the native side fills them in
function nativeStrings(): Record<string, string> {
  return Object.fromEntries(Object.entries(NATIVE_STRINGS).map(([name, key]) => [name, t(key)]))
}

export async function syncNativeStrings(): Promise<void> {
  try {
    await Downloads?.setStrings(nativeStrings())
  } catch {}
}

// Once only, since a user who declined can still allow notifications in the system settings
export async function requestNotificationPermissionOnce(): Promise<void> {
  if (!Downloads) return
  try {
    if (await durable.get(PROMPTED_KEY)) return
    await Downloads.requestNotificationPermission()
    await durable.set(PROMPTED_KEY, '1')
  } catch {}
}
