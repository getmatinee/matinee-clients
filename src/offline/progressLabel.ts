// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Shared phrasing of a parked or failed download for the download buttons and the downloads page

import { t } from '../i18n'
import type { DownloadFailureReason, DownloadedItem } from './types'

const WAITING_KEYS: Record<DownloadFailureReason, string> = {
  network: 'downloads.waitingNetwork',
  storage_full: 'downloads.waitingStorage',
  interrupted: 'downloads.waitingResume',
  auth: 'downloads.waitingSignIn',
  server: 'downloads.waitingServer',
  render_failed: 'downloads.waitingServer',
  metered: 'downloads.waitingWifi',
}

const FAILED_KEYS: Record<DownloadFailureReason, string> = {
  network: 'downloads.failedNetwork',
  storage_full: 'downloads.failedStorage',
  interrupted: 'downloads.failedInterrupted',
  auth: 'downloads.failedAuth',
  server: 'downloads.failedServer',
  render_failed: 'downloads.failedRender',
  metered: 'downloads.waitingWifi',
}

// Queued items with a reason wait after a failure. Anything else returns an empty text
export function downloadProgressLabel(item: Partial<Pick<DownloadedItem, 'status' | 'reason'>>): string {
  return item.status === 'queued' && item.reason && WAITING_KEYS[item.reason] ? t(WAITING_KEYS[item.reason]) : ''
}

// Falls back to the native error text when the failure came without a reason
export function downloadFailureText(item: Pick<DownloadedItem, 'reason' | 'lastError'>): string {
  if (item.reason && FAILED_KEYS[item.reason]) return t(FAILED_KEYS[item.reason])
  return item.lastError ?? ''
}
