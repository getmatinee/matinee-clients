// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Search tab, a debounced query whose hits come as rows, titles first, then episodes, people, artists and playable tracks. Without a query it lists the last searches

import { useEffect, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, type NavigationProp } from '@react-navigation/native'
import { type EpisodeHit, SEARCH_LIMITS, searchLibrary, type SearchResults } from '../../api'
import { useMusicPlayer } from '../../audio'
import { usePlaybackSummaries } from '../../hooks/usePlaybackSummaries'
import { t } from '../../i18n'
import { useCachedKidsMode, useOnline } from '../../offline'
import type { RootStackParamList, TabScreenProps } from '../navigation'
import { openMedia } from '../openMedia'
import { useRecentSearches } from '../../recentSearches'
import { space } from '../theme'
import { cardMarksFor, hasSearchResults, isAudioType, mediaTypeLabelKey, playerTrackOf, releaseYear, resumeTarget, searchLimited } from '../components/browse/model'
import ResultGroup from '../components/browse/ResultGroup'
import SearchField from '../components/browse/SearchField'
import Artwork, { type ArtworkShape } from '../components/Artwork'
import Icon from '../components/Icon'
import IconButton from '../components/IconButton'
import ListRow from '../components/ListRow'
import Screen from '../components/Screen'
import Section from '../components/Section'
import { EmptyState, ErrorState, Loading, OfflineState, useRestingTop } from '../components/StateView'
import Txt from '../components/Txt'
import NowPlayingBars from '../components/audio/NowPlayingBars'
import { useStartPlayback } from '../components/audio/useStartPlayback'
import { countText } from '../../countText'
import { episodeName, formatEpisodeCode } from '../../episodeTitle'

const DEBOUNCE_MS = 300
const COVER_WIDTH = { poster: 44, cover: 48, still: 80, round: 48 }

function Cover({ path, title, shape, version }: { path?: string | null; title: string; shape: ArtworkShape; version?: string }) {
  return <Artwork path={path} title={title} shape={shape} width={COVER_WIDTH[shape]} version={version} placeholder="mark" />
}

const NOTHING: SearchResults = { media: [], episodes: [], artists: [], tracks: [], people: [] }

export default function SearchScreen({ navigation, route }: TabScreenProps) {
  const insets = useSafeAreaInsets()
  const stack = useNavigation<NavigationProp<RootStackParamList>>()
  const player = useMusicPlayer()
  const start = useStartPlayback()
  const online = useOnline()
  const [query, setQuery] = useState(route.params?.query ?? '')
  const [found, setFound] = useState<SearchResults>(NOTHING)
  const [answered, setAnswered] = useState('')
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [answerCount, setAnswerCount] = useState(0)
  const [fieldHeight, setFieldHeight] = useState(0)
  const bareTop = useRestingTop()
  const top = useRestingTop(fieldHeight + space.sm)
  const term = query.trim()
  const { searches, remember, forget } = useRecentSearches(useCachedKidsMode())

  useEffect(() => {
    if (route.params?.query) setQuery(route.params.query)
  }, [route.params?.query])

  useEffect(() => {
    if (!term || !online) {
      setFound(NOTHING)
      setAnswered('')
      setFailed(false)
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    const timer = setTimeout(() => {
      searchLibrary(term, controller.signal)
        .then((answer) => {
          if (controller.signal.aborted) return
          setFound(answer)
          setAnswerCount((count) => count + 1)
          setFailed(false)
          setAnswered(term)
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setFailed(true)
          setAnswered(term)
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [term, attempt, online])

  const { progressFor, watchedFor } = usePlaybackSummaries(found.media, answerCount)
  const entries = useMemo(() => cardMarksFor(found.media, progressFor, watchedFor), [found.media, progressFor, watchedFor])
  const anything = hasSearchResults(found)
  const playEpisode = (episode: EpisodeHit) => {
    remember(term)
    const target = resumeTarget(episode)
    if (target.name === 'Player') navigation.navigate('Player', target.params)
  }
  const playing = player.currentTrack?.mediaFileId

  // Offline the page drops its search field, so the notice rests at the same height as on the Libraries tab
  if (!online) {
    return (
      <Screen title={t('tv.searchTitle')} back={false} scroll={false} ambiance>
        <OfflineState top={bareTop} onDownloads={() => navigation.navigate('Downloads')} />
      </Screen>
    )
  }

  let body
  if (!term && searches === null) {
    body = null
  } else if (!term && searches && searches.length > 0) {
    body = (
      <View style={styles.inset}>
        <Section title={t('search.recent')}>
          {searches.map((entry) => (
            <ListRow
              key={entry}
              icon="clock"
              title={entry}
              trailing={
                <View style={styles.forget}>
                  <IconButton icon="x" size={18} color="textMuted" label={t('search.removeRecent', { query: entry })} onPress={() => forget(entry)} />
                </View>
              }
              onPress={() => setQuery(entry)}
            />
          ))}
        </Section>
      </View>
    )
  } else if (!term) {
    body = <EmptyState top={top} art="searchIdle" title={t('search.prompt')} />
  } else if (failed && !loading) {
    body = <ErrorState top={top} message={t('search.loadFailed')} onRetry={() => setAttempt((value) => value + 1)} />
  } else if (!anything) {
    body = loading || answered !== term ? <Loading /> : (
      <EmptyState
        top={top}
        art="noResults"
        title={t('search.noResults', { query: term })}
        action={{ label: t('phone.browseBrowseLibraries'), onPress: () => navigation.navigate('Libraries') }}
      />
    )
  } else {
    body = (
      <View style={styles.results}>
        {!loading && searchLimited(found, SEARCH_LIMITS) ? <Txt variant="caption" style={styles.inset}>{t('search.limitedResults')}</Txt> : null}
        <ResultGroup
          key={`titles:${answered}`}
          items={entries}
          renderRow={({ item, watched }) => (
            <ListRow
              key={item.id}
              title={item.title}
              subtitle={[t(mediaTypeLabelKey(item.media_type)), isAudioType(item.media_type) ? item.album_artist : releaseYear(item.release_date)].filter(Boolean).join(', ')}
              leading={<Cover path={item.poster_url} title={item.title} shape={isAudioType(item.media_type) || item.square_poster ? 'cover' : 'poster'} version={item.updated_at} />}
              trailing={watched ? <Icon name="check" size={18} color="primaryText" /> : undefined}
              onPress={() => {
                remember(term)
                openMedia(stack, item)
              }}
            />
          )}
        />
        <ResultGroup
          key={`episodes:${answered}`}
          title={t('mediaType.episodes')}
          items={found.episodes}
          renderRow={(episode) => (
            <ListRow
              key={episode.id}
              title={episodeName(episode.episode_title) ?? t('seriesDetail.episodeNumber', { number: String(episode.episode_number ?? 0) })}
              subtitle={[episode.title, formatEpisodeCode(episode.season_number, episode.episode_number)].filter(Boolean).join(', ')}
              leading={<Cover path={episode.still_url || episode.backdrop_url} title={episode.title} shape="still" />}
              trailing={episode.watched ? <Icon name="check" size={18} color="primaryText" /> : undefined}
              onPress={() => playEpisode(episode)}
              onLongPress={() => navigation.navigate('Series', { mediaId: episode.media_id, title: episode.title, season: episode.season_number })}
            />
          )}
        />
        <ResultGroup
          key={`people:${answered}`}
          title={t('search.sectionActors')}
          items={found.people}
          renderRow={(person) => (
            <ListRow
              key={person.person_id}
              title={person.name}
              leading={<Cover path={person.profile_url} title={person.name} shape="round" />}
              onPress={() => {
                remember(term)
                navigation.navigate('Person', { personId: person.person_id })
              }}
            />
          )}
        />
        <ResultGroup
          key={`artists:${answered}`}
          title={t('mediaType.artists')}
          items={found.artists}
          renderRow={(artist) => (
            <ListRow
              key={artist.name}
              title={artist.name}
              subtitle={artist.album_count ? countText(t, 'albums', artist.album_count) : undefined}
              leading={<Cover path={artist.poster_url} title={artist.name} shape="round" />}
              onPress={() => {
                remember(term)
                navigation.navigate('Artist', { name: artist.name })
              }}
            />
          )}
        />
        <ResultGroup
          key={`tracks:${answered}`}
          title={t('mediaType.tracks')}
          items={found.tracks}
          renderRow={(track) => (
            <ListRow
              key={track.media_file_id}
              title={track.track_title}
              subtitle={[track.artist, track.album_title].filter(Boolean).join(', ')}
              leading={<Cover path={track.poster_url} title={track.album_title || track.track_title} shape="cover" />}
              trailing={playing === track.media_file_id ? <NowPlayingBars playing={player.isPlaying} /> : undefined}
              onPress={() => {
                remember(term)
                start.playTracks([playerTrackOf(track)])
              }}
              onLongPress={track.album_id ? () => navigation.navigate('Album', { mediaId: track.album_id }) : undefined}
            />
          )}
        />
      </View>
    )
  }

  return (
    <Screen title={t('tv.searchTitle')} back={false} scroll={false} padded={false} ambiance>
      <View style={styles.field} onLayout={(event) => setFieldHeight(event.nativeEvent.layout.height)}>
        <SearchField value={query} onChangeText={setQuery} placeholder={t('tv.searchPlaceholder')} onSubmit={() => remember(term)} />
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + space.xxl }]}
      >
        {body}
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  field: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  scroll: { flexGrow: 1, paddingTop: space.sm },
  results: { gap: space.xl },
  inset: { paddingHorizontal: space.lg },
  forget: { marginRight: -space.md },
})
