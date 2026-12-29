// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Home tab with the continue rows, recently played music and what each library added last, or the downloads while offline

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, StyleSheet, View } from 'react-native'
import { useFocusEffect, useNavigation, type NavigationProp } from '@react-navigation/native'
import { connectionScope, getLibraries, getRecentMusic, removeFromContinueWatching, type ContinueItem, type Library, type MediaItem } from '../../api'
import { useMusicPlayer } from '../../audio'
import { onServerRecovered } from '../../connectivity'
import { isSquareLibrary } from '../../coverShape'
import { formatEpisodeSubtitle } from '../../episodeTitle'
import { usePlaybackSummaries } from '../../hooks/usePlaybackSummaries'
import { t } from '../../i18n'
import { rememberLibraries, useOnline } from '../../offline'
import { getContinueRow, getLibraryRecent } from '../api/browse'
import type { RootStackParamList, TabScreenProps } from '../navigation'
import { afterLoad, hiddenBy, withoutHidden, type Removal } from '../continueRemoval'
import { showToast } from '../feedback'
import { longPressHaptic } from '../haptics'
import { openMedia } from '../openMedia'
import { cardWidth, space } from '../theme'
import Appear from '../components/Appear'
import MenuSheet from '../components/account/MenuSheet'
import Banner from '../components/browse/Banner'
import FeaturedCard from '../components/browse/FeaturedCard'
import { cardMarksFor, featuredResume, homeReloadWait, isAudioType, libraryParams, progressShare, releaseYear, resumeTarget, showsRecentlyAdded, videoCard } from '../components/browse/model'
import OfflineHome from '../components/browse/OfflineHome'
import MediaCard from '../components/MediaCard'
import Rail from '../components/Rail'
import Screen from '../components/Screen'
import { HomeSkeleton } from '../components/Skeleton'
import { EmptyState, ErrorState, useRestingTop } from '../components/StateView'
import Wordmark from '../components/Wordmark'

interface RecentRow {
  library: Library
  items: MediaItem[]
}

interface HomeData {
  libraries: Library[]
  continueItems: ContinueItem[]
  music: MediaItem[]
  rows: RecentRow[]
  partial: boolean
}

// Coming back to the tab after this long asks the server again, which picks up the position a player just reported
const STALE_AFTER_MS = 30_000

// The server records a play, pause or track change a moment after it happens, so the rows wait this long before they ask
const REPORT_SETTLE_MS = 1_000

async function loadHome(): Promise<HomeData> {
  const libraries = await getLibraries()
  let partial = false
  const missing = <T,>(fallback: T) => () => {
    partial = true
    return fallback
  }
  const [continueItems, music, rows] = await Promise.all([
    getContinueRow().catch(missing<ContinueItem[]>([])),
    libraries.some((library) => library.library_type === 'music') ? getRecentMusic().catch(missing<MediaItem[]>([])) : Promise.resolve([]),
    Promise.all(
      libraries.filter(showsRecentlyAdded).map(async (library) => ({
        library,
        items: await getLibraryRecent(library.id).catch(missing<MediaItem[]>([])),
      })),
    ),
  ])
  return { libraries, continueItems, music, rows, partial }
}

export default function HomeScreen({ navigation }: TabScreenProps) {
  const stack = useNavigation<NavigationProp<RootStackParamList>>()
  const online = useOnline()
  const top = useRestingTop(space.sm)
  const [data, setData] = useState<HomeData | null>(null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [menu, setMenu] = useState<ContinueItem | null>(null)
  const [loadCount, setLoadCount] = useState(0)
  const loadedAt = useRef(0)
  const startedAt = useRef(0)
  const running = useRef(false)
  const generation = useRef(0)
  const removals = useRef<Removal[]>([])
  const quietTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const held = useRef(false)
  const onlineRef = useRef(online)
  onlineRef.current = online

  const load = useCallback(async (pulled = false) => {
    const ticket = ++generation.current
    startedAt.current = Date.now()
    running.current = true
    held.current = false
    if (pulled) setRefreshing(true)
    const scope = connectionScope()
    try {
      const next = await loadHome()
      if (ticket !== generation.current) return
      loadedAt.current = Date.now()
      next.continueItems = withoutHidden(next.continueItems, hiddenBy(removals.current, ticket))
      removals.current = afterLoad(removals.current, ticket)
      setData(next)
      setLoadCount((count) => count + 1)
      setError('')
      void rememberLibraries(scope, next.libraries)
    } catch {
      if (ticket === generation.current) setError(t('home.loadFailed'))
    } finally {
      if (ticket === generation.current) {
        running.current = false
        setRefreshing(false)
      }
    }
  }, [])

  // Home stays mounted under the other pages and tabs, so a trigger that comes while it is out of sight waits in held until it shows again
  const attempt = useCallback(() => {
    quietTimer.current = null
    if (!onlineRef.current) return
    const shown = navigation.isFocused() && AppState.currentState !== 'background'
    const wait = homeReloadWait(startedAt.current, Date.now(), running.current, shown)
    if (wait === null) held.current = true
    else if (wait > 0) quietTimer.current = setTimeout(attempt, wait)
    else void load()
  }, [load, navigation])

  // Each trigger restarts the wait, and one held back by the gap still reloads once it ends, so the rows settle on the last state
  const reloadQuietly = useCallback(() => {
    if (quietTimer.current) clearTimeout(quietTimer.current)
    quietTimer.current = setTimeout(attempt, REPORT_SETTLE_MS)
  }, [attempt])

  useEffect(() => () => {
    if (quietTimer.current) clearTimeout(quietTimer.current)
  }, [])

  useEffect(() => {
    if (online) void load()
  }, [online, load])

  useEffect(() => onServerRecovered(() => void load()), [load])

  useFocusEffect(
    useCallback(() => {
      if (!online || loadedAt.current === 0) return
      if (Date.now() - loadedAt.current > STALE_AFTER_MS) void load()
      else if (held.current) reloadQuietly()
    }, [online, load, reloadQuietly]),
  )

  // Only a real background counts, since iOS reports inactive for the control centre and the app switcher
  useEffect(() => {
    let away = false
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') away = true
      else if (state === 'active' && away) {
        away = false
        reloadQuietly()
      }
    })
    return () => subscription.remove()
  }, [reloadQuietly])

  const resume = (item: ContinueItem) => {
    const target = resumeTarget(item)
    if (target.name === 'Player') navigation.navigate('Player', target.params)
    else if (target.name === 'Album') navigation.navigate('Album', target.params)
    else navigation.navigate('Audiobook', target.params)
  }

  const openDetail = (item: ContinueItem) => {
    openMedia(stack, { id: item.media_id, title: item.title, media_type: item.media_type })
  }

  const openMenu = (item: ContinueItem) => {
    longPressHaptic()
    setMenu(item)
  }

  // The card goes at once. Any answer but success reloads the row, so it matches the server again
  const removeFromContinue = (item: ContinueItem) => {
    const removal: Removal = { mediaId: item.media_id, settledAt: null }
    removals.current = [...removals.current, removal]
    setData((current) => (current ? { ...current, continueItems: withoutHidden(current.continueItems, new Set([item.media_id])) } : current))
    removeFromContinueWatching(item.media_id)
      .then(() => {
        removal.settledAt = generation.current
        showToast(t('home.removedFromContinue'))
      })
      .catch(() => {
        removals.current = removals.current.filter((entry) => entry !== removal)
        showToast(t('home.removeFromContinueFailed'), 'error')
        void load()
      })
  }

  if (!online) {
    return (
      <Screen heading={<Wordmark />} back={false} padded={false} ambiance>
        <OfflineHome />
      </Screen>
    )
  }

  const featured = data ? featuredResume(data.continueItems) : null
  const watching = data?.continueItems.filter((item) => !isAudioType(item.media_type) && item !== featured) ?? []
  const listening = data?.continueItems.filter((item) => isAudioType(item.media_type)) ?? []
  const filled = data?.rows.filter((row) => row.items.length > 0) ?? []

  return (
    <Screen heading={<Wordmark />} back={false} padded={false} refreshing={refreshing} onRefresh={() => void load(true)} ambiance>
      {!data ? (
        error ? <ErrorState top={top} message={error} onRetry={() => void load()} /> : <HomeSkeleton />
      ) : (
        <Appear style={styles.page}>
          {error || data.partial ? (
            <View style={styles.inset}>
              <Banner tone="danger" message={t(error ? 'home.loadFailed' : 'phone.browseHomePartialFailed')} actionLabel={t('common.retry')} onAction={() => void load()} />
            </View>
          ) : null}
          {featured ? <FeaturedCard item={featured} onPlay={() => resume(featured)} onOpen={() => openMenu(featured)} /> : null}
          <Rail
            title={t('home.continueWatching')}
            items={watching}
            keyOf={(item) => item.media_file_id}
            renderItem={(item) => (
              <MediaCard
                title={item.title}
                subtitle={formatEpisodeSubtitle(item.season_number, item.episode_number, item.episode_title) || undefined}
                path={item.poster_url}
                {...videoCard(item)}
                progress={progressShare(item)}
                onPress={() => resume(item)}
                onLongPress={() => openMenu(item)}
              />
            )}
          />
          <Rail
            title={t('home.continueListening')}
            items={listening}
            keyOf={(item) => item.media_file_id}
            renderItem={(item) => (
              <MediaCard
                title={item.title}
                path={item.poster_url}
                shape="cover"
                width={cardWidth.cover}
                progress={progressShare(item)}
                onPress={() => resume(item)}
                onLongPress={() => openMenu(item)}
              />
            )}
          />
          <Rail
            title={t('home.recentlyPlayed')}
            items={data.music}
            keyOf={(item) => item.id}
            renderItem={(item) => (
              <MediaCard
                title={item.title}
                subtitle={item.album_artist}
                path={item.poster_url}
                version={item.updated_at}
                shape="cover"
                width={cardWidth.cover}
                onPress={() => openMedia(stack, { id: item.id, title: item.title, media_type: item.media_type || 'music' })}
              />
            )}
          />
          {filled.map((row) => <RecentRail key={row.library.id} row={row} refreshKey={loadCount} />)}
          {data.libraries.length === 0 ? (
            <EmptyState top={top} art="homeEmpty" title={t('home.noLibrariesAvailable')} />
          ) : (featured ? 1 : 0) + watching.length + listening.length + data.music.length + filled.length === 0 && !data.partial ? (
            <EmptyState
              top={top}
              art="homeEmpty"
              title={t('phone.browseHomeEmpty')}
              message={t('phone.browseHomeEmptyHint')}
              action={{ label: t('phone.browseBrowseLibraries'), onPress: () => navigation.navigate('Libraries') }}
            />
          ) : null}
        </Appear>
      )}
      <MenuSheet
        visible={menu != null}
        title={menu?.title}
        actions={menu ? [
          { label: t('mediaExtra.moreInfo'), icon: 'info', onPress: () => openDetail(menu) },
          {
            label: t(isAudioType(menu.media_type) ? 'home.removeFromContinueListening' : 'home.removeFromContinueWatching'),
            icon: 'x-circle',
            onPress: () => removeFromContinue(menu),
          },
        ] : []}
        onClose={() => setMenu(null)}
      />
      <PlaybackChanges onChange={reloadQuietly} />
    </Screen>
  )
}

// Kept out of the page, since the player context changes with every position tick and Home would redraw each time
function PlaybackChanges({ onChange }: { onChange: () => void }) {
  const { currentTrack, isPlaying } = useMusicPlayer()
  const trackId = currentTrack?.mediaFileId
  const heard = useRef({ trackId, isPlaying })
  useEffect(() => {
    if (heard.current.trackId === trackId && heard.current.isPlaying === isPlaying) return
    heard.current = { trackId, isPlaying }
    onChange()
  }, [trackId, isPlaying, onChange])
  return null
}

// The summaries arrive after the row, so they go into the entries themselves and a new list makes the rail draw the bars
function RecentRail({ row, refreshKey }: { row: RecentRow; refreshKey: number }) {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const { progressFor, watchedFor } = usePlaybackSummaries(row.items, refreshKey)
  const entries = useMemo(() => cardMarksFor(row.items, progressFor, watchedFor), [row.items, progressFor, watchedFor])
  const square = isSquareLibrary(row.library)
  return (
    <Rail
      title={t('home.recentlyAddedIn', { name: row.library.name })}
      moreLabel={t('phone.browseSeeAll')}
      onMore={() => navigation.navigate('Library', libraryParams(row.library))}
      items={entries}
      keyOf={(entry) => entry.item.id}
      renderItem={({ item, progress, watched }) => (
        <MediaCard
          title={item.title}
          subtitle={isAudioType(item.media_type) ? undefined : releaseYear(item.release_date)}
          path={item.poster_url}
          version={item.updated_at}
          shape={square ? 'cover' : 'poster'}
          width={square ? cardWidth.cover : cardWidth.poster}
          progress={progress}
          watched={watched}
          onPress={() => openMedia(navigation, item, row.library.id)}
        />
      )}
    />
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl, paddingTop: space.sm },
  inset: { paddingHorizontal: space.lg },
})
