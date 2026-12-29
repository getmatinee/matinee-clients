// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Album artists of one music library as a square grid with the A-Z jump bar, each opening its artist page

import { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { ArtistHit, getLibraryArtists, Library, MediaItem } from '../api'
import AlphabetBar, { ALPHABET_BAR_WIDTH } from '../components/AlphabetBar'
import ErrorView from '../components/ErrorView'
import FocusButton from '../components/FocusButton'
import FocusRow from '../components/FocusRow'
import NowPlayingChip from '../components/NowPlayingChip'
import PosterGrid, { PosterGridHandle } from '../components/PosterGrid'
import { SkeletonGrid } from '../components/Skeleton'
import Txt from '../components/Txt'
import { countText } from '../countText'
import { useGridLayout, useGridRestore } from '../hooks/useGridScreen'
import { t } from '../i18n'
import { pagePadding } from '../layout'
import { jumpRow } from '../letterIndex'
import { makeScreenCache } from '../screenCache'
import { buildLetterIndex, getRawSortLetter } from '../sortLetter'
import { space } from '../theme'

const artistsCacheStore = makeScreenCache<string, { artists: ArtistHit[]; focusIndex: number }>()

// The grid takes titles, so an artist stands in it under the name the artist page is opened by
function artistTiles(artists: ArtistHit[]): MediaItem[] {
  return artists.map((artist) => ({ id: artist.name, title: artist.name, poster_url: artist.poster_url, media_type: 'artist' }))
}

export default function LibraryArtistsScreen({
  library,
  onBack,
  onOpenArtist,
}: {
  library: Library
  onBack: () => void
  onOpenArtist: (name: string) => void
}) {
  const { columns, rowHeight } = useGridLayout(true, ALPHABET_BAR_WIDTH)
  const { restored, initialIndex, onFocusIndexChange, remember } = useGridRestore(artistsCacheStore, library.id)
  const [artists, setArtists] = useState<ArtistHit[]>(restored?.artists ?? [])
  const [loading, setLoading] = useState(restored == null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const gridRef = useRef<PosterGridHandle>(null)

  useEffect(() => {
    if (restored && attempt === 0) return
    let cancelled = false
    setLoading(true)
    setFailed(false)
    getLibraryArtists(library.id)
      .then((list) => {
        if (!cancelled) setArtists(list)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library.id, attempt])

  const tiles = useMemo(() => artistTiles(artists), [artists])
  const albumCounts = useMemo(() => new Map(artists.map((artist) => [artist.name, artist.album_count ?? 0])), [artists])
  const letterIndex = useMemo(() => buildLetterIndex(tiles, getRawSortLetter), [tiles])
  const availableLetters = useMemo(() => new Set(letterIndex.keys()), [letterIndex])

  const jumpToLetter = (letter: string) => {
    const row = jumpRow(letterIndex.get(letter), tiles.length, columns)
    if (row !== null) gridRef.current?.jumpToRow(row)
  }

  const openArtist = (tile: MediaItem) => {
    remember({ artists })
    onOpenArtist(tile.id)
  }

  return (
    <View style={styles.container}>
      <FocusRow style={styles.header}>
        <Txt variant="display" numberOfLines={1} style={styles.title}>
          {library.name}{' '}
          <Txt variant="secondary" tabular>
            {artists.length > 0 ? countText(t, 'artists', artists.length) : ''}
          </Txt>
        </Txt>
        <NowPlayingChip />
      </FocusRow>
      {loading ? (
        <SkeletonGrid columns={columns} square />
      ) : failed ? (
        <ErrorView message={t('grid.loadFailed')} onRetry={() => setAttempt((n) => n + 1)} onBack={onBack} />
      ) : (
        <View style={styles.body}>
          <View style={styles.gridColumn}>
            <PosterGrid
              ref={gridRef}
              items={tiles}
              columns={columns}
              rowHeight={rowHeight}
              square
              badgeFor={(tile) => (albumCounts.get(tile.id) ? String(albumCounts.get(tile.id)) : undefined)}
              initialIndex={initialIndex}
              onFocusIndexChange={onFocusIndexChange}
              onOpenMedia={openArtist}
              empty={
                <View style={styles.empty}>
                  <Txt variant="secondary">{t('artists.empty')}</Txt>
                  <FocusButton label={t('common.back')} onPress={onBack} hasTVPreferredFocus style={styles.onColumn} />
                </View>
              }
            />
          </View>
          <AlphabetBar availableLetters={availableLetters} onJump={jumpToLetter} />
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: pagePadding, paddingTop: space.xl },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.lg },
  title: { flexShrink: 1, marginRight: space.xl },
  empty: { alignItems: 'flex-start', gap: space.lg },
  onColumn: { marginLeft: 0 },
  body: { flex: 1, flexDirection: 'row' },
  gridColumn: { flex: 1 },
})
