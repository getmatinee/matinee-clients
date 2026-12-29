// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Search screen with a debounced query input over a poster grid of titles, with rails of actors, artists and tracks above it and the episodes below

import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { type EpisodeHit, MediaItem, SEARCH_LIMITS, searchLibrary, type SearchResults } from '../api'
import { t } from '../i18n'
import { space, textStyles } from '../theme'
import { personCard } from '../components/CastRail'
import FocusGuide from '../components/FocusGuide'
import MenuRow from '../components/MenuRow'
import EntityRail, { type EntityCard } from '../components/EntityRail'
import ErrorView from '../components/ErrorView'
import FocusInput from '../components/FocusInput'
import NowPlayingChip from '../components/NowPlayingChip'
import PosterGrid from '../components/PosterGrid'
import { SkeletonGrid } from '../components/Skeleton'
import { useGridLayout } from '../hooks/useGridScreen'
import { usePlaybackSummaries } from '../hooks/usePlaybackSummaries'
import { queueTrackOf, type QueueTrack } from '../queueTrack'
import { makeScreenCache } from '../screenCache'
import { hasSquareCover } from '../coverShape'
import { pagePadding } from '../layout'
import { dp } from '../scale'
import Txt from '../components/Txt'
import { countText } from '../countText'
import { useRecentSearches } from '../recentSearches'
import { episodeName, formatEpisodeCode } from '../episodeTitle'

type SearchFocus = { kind: 'media' | 'episode' | 'person' | 'artist' | 'track'; id: string }

const NOTHING_FOUND: SearchResults = { media: [], episodes: [], artists: [], tracks: [], people: [] }

const searchCacheStore = makeScreenCache<null, {
  query: string
  found: SearchResults
  searched: boolean
  focus: SearchFocus
}>()

export default function SearchScreen({
  kidsMode,
  onOpenMedia,
  onOpenPerson,
  onOpenArtist,
  onPlayTracks,
  onPlayEpisode,
  onOpenSeries,
}: {
  kidsMode: boolean
  onOpenMedia: (item: MediaItem) => void
  onOpenPerson: (personId: string) => void
  onOpenArtist: (name: string) => void
  onPlayTracks: (queue: QueueTrack[], startIndex: number) => void
  onPlayEpisode: (episode: EpisodeHit) => void
  onOpenSeries: (episode: EpisodeHit) => void
}) {
  const searchCache = useRef(searchCacheStore.scope()).current

  const { columns: COLUMNS, rowHeight } = useGridLayout(false)
  const restored = useRef(searchCache.read(null)).current
  const [query, setQuery] = useState(restored?.query ?? '')
  const [found, setFound] = useState<SearchResults>(restored?.found ?? NOTHING_FOUND)
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(restored?.searched ?? false)
  const [error, setError] = useState('')
  const [restoreFocus, setRestoreFocus] = useState(restored?.focus)
  const { media, episodes, people, artists, tracks } = found
  const episodeCards: EntityCard[] = episodes.map((episode) => ({
    key: episode.id,
    name: episodeName(episode.episode_title) ?? t('seriesDetail.episodeNumber', { number: String(episode.episode_number ?? 0) }),
    picture: episode.still_url || episode.backdrop_url,
    caption: [episode.title, formatEpisodeCode(episode.season_number, episode.episode_number)].filter(Boolean).join(', '),
  }))
  const peopleCards = people.map(personCard)
  const artistCards: EntityCard[] = artists.map((artist) => ({
    key: artist.name,
    name: artist.name,
    picture: artist.poster_url,
    caption: artist.album_count ? countText(t, 'albums', artist.album_count) : undefined,
  }))
  const trackCards: EntityCard[] = tracks.map((track) => ({
    key: track.media_file_id,
    name: track.track_title,
    picture: track.poster_url,
    caption: track.artist || track.album_title,
  }))
  // Focus goes back to a remembered card only while the answer still holds it, and to the search field otherwise
  const restoredKey = (kind: SearchFocus['kind'], cards: EntityCard[]) =>
    restoreFocus?.kind === kind && cards.some((card) => card.key === restoreFocus.id) ? restoreFocus.id : undefined
  const mediaIndex = restoreFocus?.kind === 'media' ? media.findIndex((item) => item.id === restoreFocus.id) : -1
  const episodeId = restoredKey('episode', episodeCards)
  const personId = restoredKey('person', peopleCards)
  const artistName = restoredKey('artist', artistCards)
  const trackId = restoredKey('track', trackCards)
  const initialIndex = mediaIndex >= 0 ? mediaIndex : undefined
  const hasRestoredFocus = initialIndex !== undefined || episodeId !== undefined || personId !== undefined || artistName !== undefined || trackId !== undefined
  const limited = found.hasMore ? Object.values(found.hasMore).some(Boolean) :
    media.length >= SEARCH_LIMITS.titles || episodes.length >= SEARCH_LIMITS.episodes || people.length >= SEARCH_LIMITS.actors ||
    artists.length >= SEARCH_LIMITS.artists || tracks.length >= SEARCH_LIMITS.tracks
  const railsAbove = people.length > 0 || artists.length > 0 || tracks.length > 0
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestRef = useRef<AbortController | null>(null)
  const { watchedFor, progressFor, summaries } = usePlaybackSummaries(media)

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      requestRef.current?.abort()
    },
    [],
  )

  const recent = useRecentSearches(kidsMode)

  // Only a search that led to a title is worth offering again
  const remember = (focus: SearchFocus) => {
    recent.remember(query)
    searchCache.write(null, { query, found, searched, focus })
  }

  const openMedia = (item: MediaItem) => {
    remember({ kind: 'media', id: item.id })
    onOpenMedia(item)
  }

  const openPerson = (personId: string) => {
    remember({ kind: 'person', id: personId })
    onOpenPerson(personId)
  }

  const openArtist = (name: string) => {
    remember({ kind: 'artist', id: name })
    onOpenArtist(name)
  }

  const withEpisode = (id: string, open: (episode: EpisodeHit) => void) => {
    const episode = episodes.find((entry) => entry.id === id)
    if (!episode) return
    remember({ kind: 'episode', id })
    open(episode)
  }

  const playTrack = (mediaFileId: string) => {
    const track = tracks.find((entry) => entry.media_file_id === mediaFileId)
    if (!track) return
    remember({ kind: 'track', id: mediaFileId })
    onPlayTracks([queueTrackOf(track)], 0)
  }

  const search = async (term: string) => {
    requestRef.current?.abort()
    if (!term) return
    const controller = new AbortController()
    requestRef.current = controller
    setLoading(true)
    setError('')
    try {
      const answer = await searchLibrary(term, controller.signal)
      if (controller.signal.aborted) return
      setFound(answer)
      setSearched(true)
    } catch (err: any) {
      if (controller.signal.aborted) return
      setFound(NOTHING_FOUND)
      setSearched(false)
      setError(err?.message || t('common.error'))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const runSearch = (text: string) => {
    searchCache.clear()
    requestRef.current?.abort()
    setRestoreFocus(undefined)
    setLoading(false)
    setQuery(text)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (!text.trim()) {
      setFound(NOTHING_FOUND)
      setSearched(false)
      setError('')
      return
    }
    debounceRef.current = setTimeout(() => void search(text.trim()), 400)
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.inputWrap}>
          <FocusInput
            value={query}
            onChangeText={runSearch}
            placeholder={t('tv.searchPlaceholder')}
            autoFocus={!hasRestoredFocus}
            autoCorrect={false}
            hasTVPreferredFocus={!hasRestoredFocus}
            style={styles.input}
          />
        </View>
        <NowPlayingChip />
      </View>

      {loading ? (
        <SkeletonGrid columns={COLUMNS} />
      ) : error !== '' ? (
        <ErrorView message={error} onRetry={() => void search(query.trim())} hasTVPreferredFocus={false} />
      ) : query.trim() === '' ? (
        recent.searches?.length ? (
          <FocusGuide autoFocus style={styles.recent}>
            <Txt variant="section" style={styles.recentHeading}>{t('search.recent')}</Txt>
            {recent.searches.map((term) => (
              <MenuRow key={term} icon="history" label={term} onPress={() => runSearch(term)} />
            ))}
            <MenuRow icon="close" label={t('search.clearRecent')} onPress={() => recent.forget()} />
          </FocusGuide>
        ) : null
      ) : (
        <PosterGrid
          bleed={pagePadding}
          header={limited || railsAbove || media.length > 0 ? (
            <View style={styles.rails}>
              {limited && <Txt variant="secondary" style={styles.limitNotice}>{t('search.limitedResults')}</Txt>}
              <EntityRail title={t('search.sectionActors')} cards={peopleCards} shape="portrait" initialKey={personId} onOpen={openPerson} />
              <EntityRail title={t('mediaType.artists')} cards={artistCards} shape="square" initialKey={artistName} onOpen={openArtist} />
              <EntityRail title={t('mediaType.tracks')} cards={trackCards} shape="square" covers initialKey={trackId} onOpen={playTrack} />
              {media.length > 0 && <Txt variant="section" style={styles.groupHeading}>{t('search.sectionTitles')}</Txt>}
            </View>
          ) : undefined}
          footer={episodes.length > 0 ? (
            <View style={[styles.rails, media.length > 0 && styles.belowTitles]}>
              <EntityRail
                title={t('mediaType.episodes')}
                cards={episodeCards}
                shape="still"
                covers
                initialKey={episodeId}
                onOpen={(id) => withEpisode(id, onPlayEpisode)}
                onLongPress={(id) => withEpisode(id, onOpenSeries)}
              />
            </View>
          ) : undefined}
          empty={searched && !railsAbove && episodes.length === 0 ? (
            <Txt variant="secondary" style={styles.empty}>
              {t('search.noResults', { query: query.trim() })}
            </Txt>
          ) : undefined}
          items={media}
          columns={COLUMNS}
          rowHeight={rowHeight}
          square={hasSquareCover}
          watchedFor={watchedFor}
          extraData={summaries}
          progressFor={progressFor}
          initialIndex={initialIndex}
          initialFocus={initialIndex !== undefined}
          onOpenMedia={openMedia}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: pagePadding, paddingTop: space.xl },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.xl },
  inputWrap: { flex: 1 },
  input: { ...textStyles.body, paddingHorizontal: space.lg, paddingVertical: space.md },
  recent: { gap: space.xs, maxWidth: dp(560) },
  recentHeading: { marginBottom: space.sm },
  groupHeading: { marginHorizontal: pagePadding, marginBottom: space.md },
  rails: { marginHorizontal: -pagePadding },
  belowTitles: { marginTop: space.xl },
  limitNotice: { marginHorizontal: pagePadding, marginBottom: space.lg },
  empty: { textAlign: 'center', marginTop: dp(60) },
})
