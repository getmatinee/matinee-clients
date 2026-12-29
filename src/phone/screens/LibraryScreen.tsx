// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One library as a grid that pages while it scrolls, with the web's sort and genre filters and the artists of a music library

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { getAudiobooks, getLibraryArtists, getLibraryMedia, type ArtistHit, type Genre, type MediaItem } from '../../api'
import durable from '../../durableStorage'
import { usePlaybackSummaries } from '../../hooks/usePlaybackSummaries'
import { t } from '../../i18n'
import { sortModesFor } from '../../librarySort'
import { getLibrary, getLibraryGenres } from '../api/browse'
import type { RootScreenProps } from '../navigation'
import { openMedia } from '../openMedia'
import { space } from '../theme'
import Banner from '../components/browse/Banner'
import ChoiceSheet from '../components/browse/ChoiceSheet'
import { cardMarksFor, errorMessage, genreName, groupsBookSeries, releaseYear, type MarkedCard } from '../components/browse/model'
import PosterGrid from '../components/browse/PosterGrid'
import Segments from '../components/browse/Segments'
import Button from '../components/Button'
import ListRow from '../components/ListRow'
import MediaCard from '../components/MediaCard'
import Screen from '../components/Screen'
import { GridSkeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateView'
import { countText } from '../../countText'
import { libraryNoun } from '../../libraryNoun'

const PAGE = 60
const SORT_KEY = 'matinee.phone.librarySort'

let storedSorts: Record<string, string> | null = null
const genreChoices = new Map<string, string>()

async function readSorts(): Promise<Record<string, string>> {
  if (storedSorts) return storedSorts
  try {
    const parsed: unknown = JSON.parse((await durable.get(SORT_KEY)) ?? '{}')
    storedSorts = parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {}
  } catch {
    storedSorts = {}
  }
  return storedSorts
}

function writeSort(libraryId: string, value: string): void {
  storedSorts = { ...(storedSorts ?? {}), [libraryId]: value }
  void durable.set(SORT_KEY, JSON.stringify(storedSorts)).catch(() => {})
}

type LibraryView = 'albums' | 'artists'

const NO_ITEMS: MediaItem[] = []
const NO_ENTRIES: MarkedCard[] = []

export default function LibraryScreen({ navigation, route }: RootScreenProps<'Library'>) {
  const { libraryId, name, libraryType, square, genreId } = route.params
  const music = libraryType === 'music'
  const [grouped, setGrouped] = useState<boolean | null>(libraryType === 'audiobooks' ? null : false)
  const [sortValue, setSortValue] = useState<string | null>(storedSorts?.[libraryId] ?? (storedSorts ? 'title_asc' : null))
  const [genre, setGenre] = useState(genreId ?? genreChoices.get(libraryId) ?? '')
  const [genres, setGenres] = useState<Genre[]>([])
  const [genresSettled, setGenresSettled] = useState(false)
  const [view, setView] = useState<LibraryView>('albums')
  const [items, setItems] = useState<MediaItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [artists, setArtists] = useState<ArtistHit[] | null>(null)
  const [artistsError, setArtistsError] = useState('')
  const [artistsAttempt, setArtistsAttempt] = useState(0)
  const generation = useRef(0)
  const page = useRef(1)
  const paging = useRef(false)
  const exhausted = useRef(false)

  const modes = useMemo(() => sortModesFor(libraryType, grouped === true), [libraryType, grouped])
  const mode = modes.find((entry) => entry.value === sortValue) ?? modes[0]

  useEffect(() => {
    if (sortValue !== null) return
    let active = true
    void readSorts().then((sorts) => {
      if (active) setSortValue(sorts[libraryId] ?? 'title_asc')
    })
    return () => {
      active = false
    }
  }, [libraryId, sortValue])

  useEffect(() => {
    if (grouped !== null) return
    let active = true
    getLibrary(libraryId)
      .then((library) => {
        if (active) setGrouped(groupsBookSeries(library))
      })
      .catch(() => {
        if (active) setGrouped(true)
      })
    return () => {
      active = false
    }
  }, [libraryId, grouped])

  useEffect(() => {
    let active = true
    getLibraryGenres(libraryId)
      .then((list) => {
        if (!active) return
        setGenres(list)
        setGenre((current) => genreName(list, current))
      })
      .catch(() => {})
      .finally(() => {
        if (active) setGenresSettled(true)
      })
    return () => {
      active = false
    }
  }, [libraryId])

  const fetchPage = useCallback(
    (number: number) => {
      const options = { sort: mode.sort, order: mode.order, genre: genre || undefined }
      return grouped
        ? getAudiobooks({ libraryId, group: true, ...options, page: number, limit: PAGE })
        : getLibraryMedia(libraryId, number, PAGE, options)
    },
    [libraryId, grouped, mode.sort, mode.order, genre],
  )

  // Genres handed over by id are only known by name once the list arrived, so the first page waits for it
  const ready = grouped !== null && sortValue !== null && (!genreId || genresSettled)

  useEffect(() => {
    if (!ready) return
    const ticket = ++generation.current
    page.current = 1
    paging.current = false
    exhausted.current = false
    setLoading(true)
    setLoadingMore(false)
    setMoreFailed(false)
    setError('')
    fetchPage(1)
      .then((first) => {
        if (ticket !== generation.current) return
        setItems(first.media)
        setTotal(first.total)
      })
      .catch((err) => {
        if (ticket === generation.current) setError(errorMessage(err, t('grid.loadFailed')))
      })
      .finally(() => {
        if (ticket !== generation.current) return
        setLoading(false)
        setRefreshing(false)
      })
  }, [ready, fetchPage, attempt])

  const loadMore = () => {
    if (!ready || loading || paging.current || exhausted.current || items.length >= total) return
    const ticket = generation.current
    const next = page.current + 1
    paging.current = true
    setLoadingMore(true)
    setMoreFailed(false)
    fetchPage(next)
      .then((more) => {
        if (ticket !== generation.current) return
        page.current = next
        if (more.media.length === 0) exhausted.current = true
        setItems((previous) => {
          const seen = new Set(previous.map((item) => item.id))
          return [...previous, ...more.media.filter((item) => !seen.has(item.id))]
        })
        setTotal(more.total)
      })
      .catch(() => {
        if (ticket === generation.current) setMoreFailed(true)
      })
      .finally(() => {
        if (ticket !== generation.current) return
        paging.current = false
        setLoadingMore(false)
      })
  }

  useEffect(() => {
    if (view !== 'artists' || artists !== null) return
    let active = true
    setArtistsError('')
    getLibraryArtists(libraryId)
      .then((list) => {
        if (active) setArtists(list)
      })
      .catch((err) => {
        if (active) setArtistsError(errorMessage(err, t('grid.loadFailed')))
      })
    return () => {
      active = false
    }
  }, [view, artists, libraryId, artistsAttempt])

  const refresh = () => {
    setRefreshing(true)
    if (view === 'artists') {
      setArtists(null)
      setArtistsAttempt((value) => value + 1)
      setRefreshing(false)
      return
    }
    setAttempt((value) => value + 1)
  }

  const { progressFor, watchedFor } = usePlaybackSummaries(music ? NO_ITEMS : items, attempt)
  const entries = useMemo(() => cardMarksFor(items, progressFor, watchedFor), [items, progressFor, watchedFor])

  const changeSort = (value: string) => {
    writeSort(libraryId, value)
    setSortValue(value)
  }

  const changeGenre = (value: string) => {
    genreChoices.set(libraryId, value)
    setGenre(value)
  }

  const showArtists = music && view === 'artists'
  const count = showArtists
    ? artists && artists.length > 0 ? countText(t, 'artists', artists.length) : ''
    : !loading && total > 0 ? countText(t, grouped ? 'titles' : libraryNoun(libraryType), total) : ''

  const header = (
    <View style={styles.header}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {music ? (
          <Segments
            segments={[{ value: 'albums', label: t('mediaType.albums') }, { value: 'artists', label: t('mediaType.artists') }]}
            value={view}
            onChange={setView}
          />
        ) : null}
        {!showArtists && ready ? (
          <ChoiceSheet
            title={t('tv.libraryMenuSort')}
            choices={modes.map((entry) => ({ value: entry.value, label: t(entry.label) }))}
            value={mode.value}
            onChange={changeSort}
          />
        ) : null}
        {!showArtists && genres.length > 0 ? (
          <ChoiceSheet
            title={t('metadataEditor.fieldGenres')}
            label={genre || t('metadataEditor.fieldGenres')}
            active={genre !== ''}
            choices={[{ value: '', label: t('mediaList.allGenres') }, ...genres.map((entry) => ({ value: entry.name, label: entry.name }))]}
            value={genre}
            onChange={changeGenre}
          />
        ) : null}
      </ScrollView>
      {!showArtists && error && items.length > 0 ? (
        <View style={styles.banner}>
          <Banner tone="danger" message={error} actionLabel={t('common.retry')} onAction={() => setAttempt((value) => value + 1)} />
        </View>
      ) : null}
    </View>
  )

  return (
    <Screen title={name} aside={count} scroll={false} padded={false} ambiance>
      {showArtists ? (
        <PosterGrid
          items={artists ?? []}
          keyOf={(artist) => artist.name}
          shape="round"
          header={header}
          empty={
            artistsError ? <ErrorState message={artistsError} onRetry={() => setArtistsAttempt((value) => value + 1)} />
              : artists === null ? <GridSkeleton shape="round" />
              : <EmptyState icon="users" title={t('artists.empty')} />
          }
          refreshing={refreshing}
          onRefresh={refresh}
          renderCard={(artist, width) => (
            <MediaCard
              title={artist.name}
              subtitle={artist.album_count ? countText(t, 'albums', artist.album_count) : undefined}
              path={artist.poster_url}
              shape="round"
              width={width}
              onPress={() => navigation.navigate('Artist', { name: artist.name })}
            />
          )}
        />
      ) : (
        <PosterGrid
          items={loading && !refreshing ? NO_ENTRIES : entries}
          keyOf={(entry) => entry.item.id}
          shape={square ? 'cover' : 'poster'}
          header={header}
          empty={
            loading ? <GridSkeleton shape={square ? 'cover' : 'poster'} />
              : error ? <ErrorState message={error} onRetry={() => setAttempt((value) => value + 1)} />
              : <EmptyState art="noResults" title={t('grid.noMedia')} />
          }
          footer={
            moreFailed ? (
              <ListRow title={t('grid.loadFailed')} trailing={<Button label={t('common.retry')} kind="secondary" compact onPress={loadMore} />} />
            ) : null
          }
          loadingMore={loadingMore}
          onEndReached={moreFailed ? undefined : loadMore}
          refreshing={refreshing}
          onRefresh={refresh}
          renderCard={({ item, progress, watched }, width) => (
            <MediaCard
              title={item.title}
              subtitle={music ? item.album_artist : libraryType === 'audiobooks' ? item.narrator : releaseYear(item.release_date)}
              path={item.poster_url}
              version={item.updated_at}
              shape={square ? 'cover' : 'poster'}
              width={width}
              progress={progress}
              watched={watched}
              onPress={() => openMedia(navigation, item, libraryId)}
            />
          )}
        />
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: { gap: space.sm },
  filters: { gap: space.sm, paddingHorizontal: space.lg },
  banner: { paddingHorizontal: space.lg },
})
