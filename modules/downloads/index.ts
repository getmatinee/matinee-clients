// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Background downloads and the offline documents of the phone app. Android runs them in a dataSync foreground service, iOS in a background URLSession

import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core'

export interface NativeDownloadJob {
  id: string
  mediaId: string
  owner: string
  itemTitle: string
  fileIndex: number
  totalFiles: number
  statusUrl: string
  downloadUrl: string
  cancelUrl: string
  cancelBody: string
  prepareUrl: string
  prepareBody: string
  headers: Record<string, string>
  destDir: string
  container: string
  needsPolling: boolean
  artwork: boolean
}

type DownloadFailureReason = 'storage_full' | 'network' | 'interrupted' | 'auth' | 'server' | 'render_failed' | 'metered'

export interface NativeJobState extends NativeDownloadJob {
  state: 'queued' | 'preparing' | 'transferring' | 'deferred' | 'completed' | 'failed' | 'cancelled'
  phase: 'preparing' | 'transferring'
  progress: number
  bytesDownloaded: number
  totalBytes: number
  error?: string
  reason?: DownloadFailureReason
  retryable: boolean
  finalPath?: string
  sizeBytes: number
}

export interface DownloadProgressEvent {
  id: string
  mediaId: string
  phase: 'preparing' | 'transferring'
  progress: number
  bytes: number
  total: number
}

export interface DownloadCompletedEvent {
  id: string
  mediaId: string
  finalPath: string
  sizeBytes: number
  container: string
}

export interface DownloadFailedEvent {
  id: string
  mediaId: string
  error: string
  reason?: DownloadFailureReason
  retryable: boolean
}

interface DownloadCancelledEvent {
  id: string
  mediaId: string
  retryable?: boolean
}

interface DownloadResumedEvent {
  id: string
  mediaId: string
}

interface DocumentInfo {
  exists: boolean
  isDirectory: boolean
  sizeBytes: number
}

type DownloadsEvents = {
  downloadProgress: (event: DownloadProgressEvent) => void
  downloadCompleted: (event: DownloadCompletedEvent) => void
  downloadFailed: (event: DownloadFailedEvent) => void
  downloadCancelled: (event: DownloadCancelledEvent) => void
  downloadResumed: (event: DownloadResumedEvent) => void
  openDownloads: () => void
}

// Paths are relative to the data root, the directory the Capacitor app called Directory.Data, so an update finds the files it left there
declare class DownloadsModule extends NativeModule<DownloadsEvents> {
  enqueue(jobs: NativeDownloadJob[]): Promise<{ deferred?: boolean }>
  refreshHeaders(owner: string, headers: Record<string, string>): Promise<{ deferred?: boolean }>
  getFreeSpace(path: string): Promise<number>
  cancel(id: string, keepPartial: boolean): Promise<void>
  getState(): Promise<{ running: boolean; jobs: NativeJobState[] }>
  acknowledge(ids: string[]): Promise<void>
  setStrings(strings: Record<string, string>): Promise<void>
  setUnmeteredOnly(enabled: boolean): Promise<void>
  isUnmeteredOnly(): Promise<boolean>
  requestNotificationPermission(): Promise<boolean>
  readDocument(path: string): Promise<string | null>
  writeDocument(path: string, data: string): Promise<void>
  deleteDocument(path: string): Promise<void>
  listDocuments(path: string): Promise<string[]>
  documentInfo(path: string): Promise<DocumentInfo>
  fileUri(path: string): string
  dataRoot(): string
}

export default requireOptionalNativeModule<DownloadsModule>('MatineeDownloads')
