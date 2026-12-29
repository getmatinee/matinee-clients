// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Shapes of matinee/catalog.json, which the Capacitor app wrote before and the native media layer reads

// Metered parks a job until the phone reaches a network that is not metered
export type DownloadFailureReason = 'storage_full' | 'network' | 'interrupted' | 'auth' | 'server' | 'render_failed' | 'metered'

export interface DownloadedSubtitle {
  language: string
  title: string
  forced: boolean
  default: boolean
  localPath: string
  sizeBytes?: number
}

// position starts at 0. undefined subtitles were never fetched. subtitlesRetryAt is in epoch milliseconds
export interface DownloadedFile {
  mediaFileId: string
  localPath: string
  sizeBytes: number
  container: string
  durationSeconds?: number
  title?: string
  artist?: string
  episodeId?: string
  seasonNumber?: number
  episodeNumber?: number
  trackNumber?: number
  discNumber?: number
  albumId?: string
  albumTitle?: string
  albumArtist?: string
  libraryId?: string
  position?: number
  tracks?: unknown
  maxHeight?: number
  audioLang?: string
  audioKbps?: number
  subtitles?: DownloadedSubtitle[]
  subtitlesRetryAt?: number
  subtitleAttempts?: number
}

// certificationAge is null when the server knows none. estimate and covers are keyed by file id and album id
export interface DownloadedItem {
  owner: string
  storageId: string
  mediaId: string
  mediaType: string
  title: string
  libraryId?: string
  libraryName?: string
  certificationAge?: number | null
  posterUrl?: string
  backdropUrl?: string
  detail?: unknown
  seasons?: unknown[]
  episodesBySeason?: Record<string, unknown[]>
  cast?: unknown[]
  files: DownloadedFile[]
  artwork: { poster?: string; backdrop?: string }
  stills?: Record<string, string>
  covers?: Record<string, string>
  status: 'queued' | 'downloading' | 'ready' | 'error'
  progress: number
  lastError?: string
  reason?: DownloadFailureReason
  estimate?: Record<string, number>
  downloadedAt?: string
  serverUrl?: string
  pendingRequest?: unknown
}

export interface DownloadRequestFile {
  mediaFileId: string
  title?: string
  artist?: string
  durationSeconds?: number
  episodeId?: string
  seasonNumber?: number
  episodeNumber?: number
  trackNumber?: number
  discNumber?: number
  albumId?: string
  albumTitle?: string
  albumArtist?: string
  libraryId?: string
  position?: number
  stillUrl?: string
  tracks?: unknown
  maxHeight?: number
  audioLang?: string
  audioKbps?: number
}

export interface DownloadRequest {
  mediaId: string
  mediaType: string
  title: string
  libraryId?: string
  libraryName?: string
  certificationAge?: number | null
  posterUrl?: string | null
  backdropUrl?: string | null
  files: DownloadRequestFile[]
  maxHeight?: number
  audioLang?: string
  audioKbps?: number
}

export interface DownloadStorage {
  totalBytes: number
  unassignedBytes: number
  unassignedPaths: string[]
  paths: Set<string>
}

export type ItemKey = Pick<DownloadedItem, 'mediaId' | 'owner' | 'storageId'>
