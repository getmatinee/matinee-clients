// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Wording, control states, actions, taps, order and language choice of downloads, shared by the download buttons, the series picker and the Downloads tab

import type { DownloadedItem, DownloadRequest, FileDownloadState, ItemTransfer } from '../../../offline'
import { isSeriesType } from '../../../offline/kidsPolicy'
import { languageKey } from '../../../trackLanguage'
import { countText } from '../../../countText'
import type { ColorRole } from '../../theme'
import { isAudioType } from '../browse/model'
import type { IconName } from '../Icon'

type Translate = (key: string, vars?: Record<string, string | number>) => string

export function isWaiting(item: Pick<DownloadedItem, 'status' | 'reason'>): boolean {
  return item.status === 'queued' && Boolean(item.reason)
}

interface FileControl {
  icon: IconName
  color: ColorRole
  action: 'start' | 'cancel' | 'remove'
  bar: number | null
}

// Bar is the share from 0 to 1 drawn under the icon, and null while the file is not moving
export function fileControl(state: FileDownloadState): FileControl {
  switch (state.kind) {
    case 'waiting':
      return { icon: 'clock', color: 'primaryText', action: 'cancel', bar: null }
    case 'preparing':
    case 'downloading':
      return { icon: 'x', color: 'primaryText', action: 'cancel', bar: (state.percent ?? 0) / 100 }
    case 'done':
      return { icon: 'check-circle', color: 'primaryText', action: 'remove', bar: null }
    case 'failed':
      return { icon: 'refresh-cw', color: 'danger', action: 'start', bar: null }
    default:
      return { icon: 'download', color: 'textMuted', action: 'start', bar: null }
  }
}

// Reason is the worded wait or failure cause, empty when the state carries none
export function fileControlLabel(t: Translate, state: FileDownloadState, reason: string): string {
  switch (state.kind) {
    case 'waiting':
      return `${t('offline.cancelDownload')}, ${reason || t('downloads.fileQueued')}`
    case 'preparing':
      return `${t('offline.cancelDownload')}, ${t('offline.preparing')} ${state.percent ?? 0}%`
    case 'downloading':
      return `${t('offline.cancelDownload')}, ${t('offline.downloading')} ${state.percent ?? 0}%`
    case 'done':
      return `${t('offline.downloaded')}, ${t('common.remove')}`
    case 'failed':
      return reason ? `${t('offline.retry')}, ${reason}` : t('offline.retry')
    default:
      return t('common.download')
  }
}

export interface TransferLook {
  label: string
  bar: number | null
}

// single is a download of one file, which shows the preparation progress of the server
export function transferLook(t: Translate, status: DownloadedItem['status'], transfer: ItemTransfer, single?: FileDownloadState): TransferLook {
  const count = transfer.total > 1 ? ` (${transfer.done}/${transfer.total})` : ''
  if (transfer.phase === null && status === 'queued') return { label: `${t('downloads.fileQueued')}${count}`, bar: null }
  const preparing = transfer.phase === 'preparing'
  const percent = preparing && transfer.total === 1 && single?.kind === 'preparing' ? single.percent ?? 0 : transfer.percent
  return { label: `${preparing ? t('offline.preparing') : t('offline.downloading')}${count} ${percent}%`, bar: percent / 100 }
}

// Failed episode resumes the stored request whole, which keeps the chosen quality and audio and the jobs of the episodes failed beside it
export function retryRequest(pending: unknown, request: DownloadRequest, mediaFileId: string): DownloadRequest {
  const stored = pending as Partial<DownloadRequest> | undefined
  if (!stored?.mediaId || !Array.isArray(stored.files) || !stored.files.some((file) => file.mediaFileId === mediaFileId)) return request
  return stored as DownloadRequest
}

export type ItemAction = 'cancel' | 'retry' | 'remove'

// Running downloads cancel and every other one removes, and retry is offered wherever the engine can resume the stored request
export function itemActions(item: Pick<DownloadedItem, 'status'> | undefined, canRetry: boolean): ItemAction[] {
  if (!item) return []
  const running = item.status === 'queued' || item.status === 'downloading'
  const actions: ItemAction[] = []
  if (running) actions.push('cancel')
  if (canRetry) actions.push('retry')
  if (!running) actions.push('remove')
  return actions
}

export type DownloadPicker = 'none' | 'video' | 'series'

export type TileTap = 'picker' | 'options' | 'start' | 'cancel' | 'remove'

// Series tiles always open the picker. done means every requested file is on the device
export function tileTap(picker: DownloadPicker, actions: ItemAction[], done: boolean): TileTap {
  if (picker === 'series') return 'picker'
  if (actions.includes('cancel')) return 'cancel'
  if (done && actions.includes('remove')) return 'remove'
  return picker === 'video' ? 'options' : 'start'
}

export function cancelConfirmKey(mediaType: string): string {
  if (mediaType === 'music') return 'offline.cancelConfirmMusic'
  if (mediaType === 'audiobook') return 'offline.cancelConfirmAudiobook'
  if (isSeriesType(mediaType)) return 'offline.cancelConfirm'
  return 'offline.cancelConfirmVideo'
}

// Series can be ready while another season is missing, so only a request with every file on the device counts as downloaded
export function hasAllFiles(request: Pick<DownloadRequest, 'files'>, item: Pick<DownloadedItem, 'files'> | undefined): boolean {
  if (!item || request.files.length === 0) return false
  return request.files.every((wanted) => item.files.some((file) => file.mediaFileId === wanted.mediaFileId))
}

export function audioQualityNote(t: Translate, item: Pick<DownloadedItem, 'mediaType' | 'files'>): string {
  if (!isAudioType(item.mediaType)) return ''
  const kbps = item.files.find((file) => file.audioKbps)?.audioKbps
  return kbps ? t('downloads.qualityKbps', { kbps }) : t('quality.original')
}

// The stored title answer tells whether a series came with a square cover
export function hasSquareArt(item: Pick<DownloadedItem, 'mediaType' | 'detail'>): boolean {
  const detail = (item.detail ?? {}) as { square_poster?: unknown }
  return isAudioType(item.mediaType) || item.mediaType === 'playlist' || detail.square_poster === true
}

const TYPE_KEYS: Record<string, string> = {
  movie: 'mediaType.movie',
  tv_series: 'mediaType.series',
  documentary: 'mediaType.documentary',
  documentary_series: 'mediaType.documentarySeries',
  music: 'mediaType.album',
  audiobook: 'mediaType.audiobook',
  playlist: 'downloads.typePlaylist',
}

function filesOnDevice(t: Translate, mediaType: string, count: number): string {
  if (count === 0) return ''
  if (isSeriesType(mediaType)) return countText(t, 'episodes', count)
  if (mediaType === 'playlist') return countText(t, 'tracks', count)
  return ''
}

// Size is the worded total on the device and empty while nothing landed
export function downloadDetails(t: Translate, item: Pick<DownloadedItem, 'mediaType' | 'files'>, size: string): string {
  return [
    TYPE_KEYS[item.mediaType] ? t(TYPE_KEYS[item.mediaType]) : '',
    filesOnDevice(t, item.mediaType, item.files.filter((file) => file.localPath).length),
    size,
    audioQualityNote(t, item),
  ].filter(Boolean).join(', ')
}

export function downloadEpisodesLabel(t: Translate, count: number): string {
  return count === 1 ? t('offline.startDownloadCountOne') : t('offline.startDownloadCount', { count })
}

function orderRank(status: DownloadedItem['status']): number {
  if (status === 'queued' || status === 'downloading') return 0
  return status === 'error' ? 1 : 2
}

function timeOf(value: string | undefined): number {
  return (value && Date.parse(value)) || 0
}

// Running and waiting downloads lead and failed ones follow. Inside each part the newest comes first and the title settles a tie
export function downloadsOrder<T extends Pick<DownloadedItem, 'status' | 'downloadedAt' | 'title'>>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    orderRank(a.status) - orderRank(b.status) || timeOf(b.downloadedAt) - timeOf(a.downloadedAt) || a.title.localeCompare(b.title))
}

// Media file of a download that asks for one file alone, whose preparation figure the transfer percent leaves out
export function singlePendingFile(item: Pick<DownloadedItem, 'pendingRequest'>): string | undefined {
  const files = (item.pendingRequest as Partial<DownloadRequest> | undefined)?.files
  return Array.isArray(files) && files.length === 1 ? files[0].mediaFileId : undefined
}

// Heights in pixels, where 0 keeps the original file
export const QUALITY_HEIGHTS = [0, 1080, 720, 480]

export function uniqueLanguages(codes: Array<string | null | undefined>): string[] {
  return Array.from(new Set(codes.filter((code): code is string => Boolean(code)).map((code) => code.toLowerCase())))
}

// The first wanted language the file carries wins, in whatever ISO spelling the track uses, else the first track
export function preferredAudioLanguage(available: string[], wanted: Array<string | null | undefined>): string {
  for (const candidate of wanted) {
    const key = languageKey(candidate)
    if (!key) continue
    const match = available.find((code) => languageKey(code) === key)
    if (match) return match
  }
  return available[0] ?? ''
}
