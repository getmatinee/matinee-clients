// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One music artist, the catalogue facts and biography above a square grid of their albums

import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { assetUrl, getArtistAlbums, getMusicArtist, MediaItem, MusicArtist } from '../api'
import { t } from '../i18n'
import { space } from '../theme'
import ErrorView from '../components/ErrorView'
import { MetaText } from '../components/MetaRow'
import PosterGrid from '../components/PosterGrid'
import ProfileHeader, { ProfileTitleRow } from '../components/ProfileHeader'
import { SkeletonGrid } from '../components/Skeleton'
import { useGridLayout, useGridRestore } from '../hooks/useGridScreen'
import { pagePadding } from '../layout'
import { makeScreenCache } from '../screenCache'
import Txt from '../components/Txt'

const artistCacheStore = makeScreenCache<string, { artist: MusicArtist | null; albums: MediaItem[]; focusIndex: number }>()

export default function ArtistScreen({
  artistName,
  onBack,
  onOpenMedia,
}: {
  artistName: string
  onBack: () => void
  onOpenMedia: (item: MediaItem) => void
}) {
  const { columns, rowHeight } = useGridLayout(true)
  const { restored, initialIndex, onFocusIndexChange, remember } = useGridRestore(artistCacheStore, artistName)
  const [artist, setArtist] = useState<MusicArtist | null>(restored?.artist ?? null)
  const [albums, setAlbums] = useState<MediaItem[]>(restored?.albums ?? [])
  const [loading, setLoading] = useState(restored == null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (restored && attempt === 0) return
    let alive = true
    setLoading(true)
    setFailed(false)
    getArtistAlbums(artistName)
      .then((list) => {
        if (alive) setAlbums(list)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    // Without the catalogue entry the page still lists the albums, just without a biography
    getMusicArtist(artistName)
      .then((entry) => {
        if (alive) setArtist(entry)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artistName, attempt])

  const openMedia = (item: MediaItem) => {
    remember({ artist, albums })
    onOpenMedia(item)
  }

  if (failed) {
    return <ErrorView message={t('artist.loadFailed')} onRetry={() => setAttempt((n) => n + 1)} onBack={onBack} fill />
  }

  const picture = artist?.thumb_url ? assetUrl(artist.thumb_url, 480) : undefined
  const year = artist?.formed_year
    ? t('artists.formed', { year: artist.formed_year })
    : artist?.born_year
      ? t('artists.born', { year: artist.born_year })
      : null

  return (
    <View style={styles.container}>
      <ProfileTitleRow onBack={onBack} empty={!loading && albums.length === 0} />
      {loading ? (
        <SkeletonGrid columns={columns} square />
      ) : (
        <PosterGrid
          header={
            <ProfileHeader name={artist?.name || artistName} imageUrl={picture} square biography={artist?.biography} heading={t('mediaType.albums')} count={albums.length}>
              {artist?.country ? <MetaText>{artist.country}</MetaText> : null}
              {year && <MetaText>{year}</MetaText>}
              {artist?.died_year ? <MetaText>{t('artists.died', { year: artist.died_year })}</MetaText> : null}
              {artist?.genre ? <MetaText>{artist.genre}</MetaText> : null}
            </ProfileHeader>
          }
          empty={<Txt variant="secondary">{t('artist.noAlbums')}</Txt>}
          items={albums}
          columns={columns}
          rowHeight={rowHeight}
          square
          initialIndex={initialIndex}
          onFocusIndexChange={onFocusIndexChange}
          onOpenMedia={openMedia}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: pagePadding, paddingTop: space.xl },
})
