// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Album or audiobook record of a page with its per-file playback state, read from the download catalog and from what the device knows while offline

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { apiErrorStatus } from '../../../apiError'
import { sortAlbumFiles } from '../../../albumFiles'
import { useMusicPlayer } from '../../../audio'
import { allFilesUnavailable, fileUnavailable } from '../../../mediaFiles'
import MediaPlayer from '../../../../modules/media-player'
import { followReplacedFiles, useLocalArtwork, useOfflineItem, useOnline } from '../../../offline'
import { offlineBookStates } from '../../../offline/deviceStates'
import { getAudioMedia, getFileStates, type AudioFile, type AudioMedia, type FileState } from '../../api/audio'
import { deviceProgressOf } from '../../player/deviceProgress'
import { useReturnEffect } from '../../useReturnEffect'

type DetailStatus = 'loading' | 'ready' | 'failed' | 'missing'

interface AlbumDetail {
  status: DetailStatus
  album: AudioMedia | null
  files: AudioFile[]
  fileStates: Record<string, FileState>
  online: boolean
  coverUri: string | null
  refreshing: boolean
  refresh: () => void
  reload: () => void
  refreshStates: () => Promise<void>
  playable: (fileId: string) => boolean
  unavailable: (fileId: string) => boolean
  allUnavailable: boolean
}

function catalogDetail(detail: unknown): AudioMedia | null {
  return detail && typeof detail === 'object' && 'id' in detail ? (detail as AudioMedia) : null
}

export function useAlbumDetail(mediaId: string): AlbumDetail {
  const online = useOnline()
  const offlineItem = useOfflineItem(mediaId)
  const { currentTrack, isPlaying } = useMusicPlayer()
  const [album, setAlbum] = useState<AudioMedia | null>(null)
  const [status, setStatus] = useState<DetailStatus>('loading')
  const [fileStates, setFileStates] = useState<Record<string, FileState>>({})
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const offlineRef = useRef(offlineItem)
  offlineRef.current = offlineItem

  useEffect(() => {
    let cancelled = false
    const fromCatalog = () => catalogDetail(offlineRef.current?.detail)
    const load = async () => {
      try {
        const stored = online ? null : fromCatalog()
        const detail = stored ?? (await getAudioMedia(mediaId))
        if (cancelled) return
        setAlbum(detail)
        setStatus('ready')
        if (!stored) void followReplacedFiles(mediaId, detail)
      } catch (error) {
        if (cancelled) return
        const cached = fromCatalog()
        if (cached) {
          setAlbum(cached)
          setStatus('ready')
        } else {
          setStatus((current) => (current === 'ready' ? current : apiErrorStatus(error) === 404 ? 'missing' : 'failed'))
        }
      } finally {
        if (!cancelled) setRefreshing(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [mediaId, online, attempt])

  useReturnEffect(useCallback(() => setAttempt((n) => n + 1), []))

  // The download catalog loads after the first try, and an album it holds still opens offline
  useEffect(() => {
    if (status !== 'failed') return
    const cached = catalogDetail(offlineItem?.detail)
    if (cached) {
      setAlbum(cached)
      setStatus('ready')
    }
  }, [status, offlineItem])

  const refreshStates = useCallback(async () => {
    try {
      if (online) {
        setFileStates(await getFileStates(mediaId))
        return
      }
      const cached = catalogDetail(offlineRef.current?.detail)
      if (!cached) return
      const offlineFiles = sortAlbumFiles(cached.files ?? [])
      const [known, last] = await Promise.all([
        deviceProgressOf(offlineFiles.map((file) => file.id)),
        MediaPlayer?.rememberedPosition(mediaId).catch(() => null) ?? null,
      ])
      setFileStates(offlineBookStates(offlineFiles, known, last))
    } catch {}
  }, [mediaId, online])

  useFocusEffect(
    useCallback(() => {
      void refreshStates()
    }, [refreshStates]),
  )

  // The server records progress a moment after a track starts or pauses, so the list asks again shortly after
  useEffect(() => {
    const timer = setTimeout(() => void refreshStates(), 800)
    return () => clearTimeout(timer)
  }, [isPlaying, currentTrack?.mediaFileId, refreshStates])

  const files = useMemo(() => sortAlbumFiles(album?.files ?? []), [album])
  const missing = useMemo(() => new Set(files.filter(fileUnavailable).map((file) => file.id)), [files])
  const downloaded = useMemo(
    () => new Set((offlineItem?.files ?? []).filter((file) => file.localPath).map((file) => file.mediaFileId)),
    [offlineItem],
  )
  const localCover = useLocalArtwork(online ? undefined : offlineItem?.artwork.poster)

  return {
    status,
    album,
    files,
    fileStates,
    online,
    coverUri: localCover,
    refreshing,
    refresh: () => {
      setRefreshing(true)
      setAttempt((n) => n + 1)
      void refreshStates()
    },
    reload: () => {
      setStatus('loading')
      setAttempt((n) => n + 1)
    },
    refreshStates,
    playable: (fileId) => (online ? !missing.has(fileId) : downloaded.has(fileId)),
    unavailable: (fileId) => online && missing.has(fileId),
    allUnavailable: online && allFilesUnavailable(files),
  }
}
