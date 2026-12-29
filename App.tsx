// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Root component

import { useEffect, useReducer, useRef, useState } from 'react'
import { AppState, BackHandler, Platform, StatusBar, StyleSheet, View } from 'react-native'
import { useFonts } from 'expo-font'
import {
  ensureAssetToken,
  currentConnection,
  getAccount,
  getLibraries,
  getServerStatus,
  loadConnection,
  revokeSignedOutTokens,
  onConnectionRevoked,
  reportDeviceIdentity,
  setSecureTokenStore,
  type Account,
} from './src/api'
import { orderedProfiles, profileKey, setProfileTokenVault, type ProfileList, type SavedProfile } from './src/profiles'
import { useProfileFlow, type ProfilePlace } from './src/hooks/useProfileFlow'
import { getTVSettings } from './src/appSettings'
import { checkServer, onServerRecovered } from './src/connectivity'
import { clearScreenCaches, makeScreenCache } from './src/screenCache'
import { loadStoredLocale, onLocaleChange, setLocale, setServerDateTime, t } from './src/i18n'
import { formatEpisodeTitle } from './src/episodeTitle'
import { colors, fonts } from './src/theme'
import { rootBackOf } from './src/backNavigation'
import { showsAmbiance, stopsMusic } from './src/routeRules'
import { pageLeft, pageShown, tooSoonToLeave, useBackHandler } from './src/hooks/useBackHandler'
import { useAssetTokenEpoch } from './src/hooks/useAssetTokenEpoch'
import AmbientBackground from './src/components/AmbientBackground'
import BrandLoading from './src/components/BrandLoading'
import Dialog from './src/components/Dialog'
import FocusButton from './src/components/FocusButton'
import { MusicSessionProvider, type MusicSessionHandle } from './src/components/MusicSession'
import BookSeriesScreen from './src/screens/BookSeriesScreen'
import ConnectScreen from './src/screens/ConnectScreen'
import ProfilesScreen from './src/screens/ProfilesScreen'
import HomeScreen from './src/screens/HomeScreen'
import LibraryScreen, { clearLibraryBrowseState } from './src/screens/LibraryScreen'
import LibraryArtistsScreen from './src/screens/LibraryArtistsScreen'
import { libraryRouteId } from './src/libraryNavigation'
import DetailScreen from './src/screens/DetailScreen'
import SeriesScreen, { rememberSeason } from './src/screens/SeriesScreen'
import PlayerScreen from './src/screens/PlayerScreen'
import AlbumScreen from './src/screens/AlbumScreen'
import CollectionScreen from './src/screens/CollectionScreen'
import PlaylistScreen from './src/screens/PlaylistScreen'
import UserListScreen from './src/screens/UserListScreen'
import MusicPlayerScreen from './src/screens/MusicPlayerScreen'
import SettingsScreen from './src/screens/SettingsScreen'
import SearchScreen from './src/screens/SearchScreen'
import ActorScreen from './src/screens/ActorScreen'
import ArtistScreen from './src/screens/ArtistScreen'
import type { ContinueItem, Library, MediaItem } from './src/api'
import type { QueueTrack } from './src/queueTrack'
import type { MediaPart } from './src/partTimeline'
import { setUiSoundsSuppressed } from './src/lib/uiSound'
import { isAudioType } from './src/layout'
import NavigationSound from './modules/navigation-sound'
import TVKeychain from './modules/tv-keychain'

// Apple TV keeps the signed-in account's token and the saved profiles' tokens in the Keychain, and Android TV keeps both in the app's private storage
if (Platform.isTV && TVKeychain) {
  const keychain = TVKeychain
  const ACTIVE = 'active'
  setSecureTokenStore({
    write: (connection) => keychain.write(ACTIVE, connection.deviceToken),
    read: () => keychain.read(ACTIVE),
    clear: () => keychain.remove(ACTIVE),
  })
  setProfileTokenVault({
    read: (key) => keychain.read(`profile.${key}`),
    write: (key, token) => keychain.write(`profile.${key}`, token),
    remove: (key) => keychain.remove(`profile.${key}`),
  })
}

const librariesStore = makeScreenCache<null, Library[]>()

// Genre links name their library by id, so the list is fetched again only when it lacks that id
async function libraryById(libraryId: string): Promise<Library> {
  const cache = librariesStore.scope()
  const cached = cache.read(null)?.find((entry) => entry.id === libraryId)
  if (cached) return cached
  const list = await getLibraries()
  cache.write(null, list)
  const library = list.find((entry) => entry.id === libraryId)
  if (!library) throw new Error(t('common.error'))
  return library
}

type Route =
  | { name: 'loading' }
  | { name: 'connect'; notice?: string }
  | { name: 'profiles'; notice?: string; choose?: SavedProfile; back?: Route }
  | { name: 'addprofile'; back: Route }
  | { name: 'home' }
  | { name: 'settings' }
  | { name: 'search' }
  | { name: 'actor'; personId: string; back: Route }
  | { name: 'artist'; artistName: string; back: Route }
  | { name: 'artists'; library: Library; back: Route }
  | { name: 'library'; library: Library }
  | { name: 'genre'; library: Library; genre: string; back: Route }
  | { name: 'bookseries'; seriesName: string; libraryId?: string; back: Route }
  | { name: 'detail'; mediaId: string; back: Route }
  | { name: 'series'; mediaId: string; title: string; back: Route }
  | {
      name: 'player'
      mediaFileId: string
      title: string
      artwork?: string
      seriesMediaId?: string
      seriesTitle?: string
      filmMediaId?: string
      fromStart?: boolean
      parts?: MediaPart[]
      extra?: boolean
      back: Route
    }
  | { name: 'album'; mediaId: string; back: Route }
  | { name: 'musicplayer'; back: Route }
  | { name: 'playlists' }
  | { name: 'playlist'; playlistId: string; title: string; back: Route }
  | { name: 'watchlist' }
  | { name: 'userlist'; listId: string; title: string; back: Route }

const ENTER_TIMEOUT_MS = 5000

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.regular]: require('./assets/fonts/SourceSans3-Regular.ttf'),
    [fonts.medium]: require('./assets/fonts/SourceSans3-Medium.ttf'),
    [fonts.semibold]: require('./assets/fonts/SourceSans3-Semibold.ttf'),
    [fonts.bold]: require('./assets/fonts/SourceSans3-Bold.ttf'),
  })
  useEffect(() => {
    if (__DEV__ && fontError) console.warn(fontError)
  }, [fontError])
  const [route, setRouteState] = useState<Route>({ name: 'loading' })
  const [exitVisible, setExitVisible] = useState(false)
  const [, forceRender] = useReducer((n: number) => n + 1, 0)
  useAssetTokenEpoch()
  const routeRef = useRef<Route>(route)
  const exitRef = useRef(false)
  exitRef.current = exitVisible
  const musicRef = useRef<MusicSessionHandle>(null)
  const [profileList, setProfileList] = useState<ProfileList>({ active: null, profiles: [] })

  useEffect(() => {
    const frame = requestAnimationFrame(() => pageShown())
    return () => cancelAnimationFrame(frame)
  }, [route, exitVisible])

  const setRoute = (next: Route) => {
    if (next !== routeRef.current) pageLeft()
    if (libraryRouteId(routeRef.current) !== libraryRouteId(next)) clearLibraryBrowseState()
    if (stopsMusic(next.name)) musicRef.current?.stop()
    routeRef.current = next
    setExitVisible(false)
    setUiSoundsSuppressed(next.name === 'player' || next.name === 'musicplayer')
    setRouteState(next)
  }

  const playMusic = (queue: QueueTrack[], startIndex: number, back: Route) => {
    musicRef.current?.play(queue, startIndex)
    setRoute({ name: 'musicplayer', back })
  }

  const openMusicPlayer = () => {
    const current = routeRef.current
    if (current.name !== 'musicplayer') setRoute({ name: 'musicplayer', back: current })
  }

  useEffect(() => onLocaleChange(forceRender), [])

  useEffect(() => {
    NavigationSound?.start()
  }, [])

  // Android only moves the app to the background, so the question must be gone when it comes back
  const leaveApp = () => {
    setExitVisible(false)
    BackHandler.exitApp()
  }

  useBackHandler((pressedAt) => {
    if (exitRef.current) {
      leaveApp()
      return true
    }
    const current = routeRef.current
    switch (rootBackOf(current.name, Platform.OS)) {
      case 'exitDialog':
        if (tooSoonToLeave(pressedAt)) return true
        pageLeft()
        setExitVisible(true)
        return true
      case 'home':
        setRoute({ name: 'home' })
        return true
      case 'parent':
        if ('back' in current && current.back) setRoute(current.back)
        return true
      default:
        return false
    }
  }, rootBackOf(route.name, Platform.OS) !== 'pass')

  const syncServerContext = async (storedLocale: string | null): Promise<Account | null> => {
    // The first page waits for both answers, so a slow server costs it a few seconds and not two full timeouts
    const [account, status] = await Promise.all([
      getAccount(ENTER_TIMEOUT_MS).catch(() => null),
      getServerStatus(ENTER_TIMEOUT_MS).catch(() => null),
    ])
    if (status) setServerDateTime(status.timezone ?? '', status.hour_format ?? '')
    const language = account?.ui_language || (!storedLocale && status?.default_language) || ''
    if (language) setLocale(language)
    return account
  }

  // Every way between profiles ends here. A switch, a sign-out or a refused token clears what the old account left in memory
  const showPlace = (place: ProfilePlace) => {
    if (place.name === 'home') resetTo({ name: 'home' })
    else if (place.name === 'connect') resetTo({ name: 'connect', notice: place.notice })
    else resetTo({ name: 'profiles', notice: place.notice, choose: place.choose })
  }

  const profiles = useProfileFlow({
    enter: async () => {
      void checkServer()
      void reportDeviceIdentity()
      // The covers wait for the asset token, so asking for it here keeps the first screen from drawing placeholders
      const [account] = await Promise.all([syncServerContext(await loadStoredLocale()), ensureAssetToken()])
      return account
    },
    settleMusic: () => musicRef.current?.settle() ?? Promise.resolve(),
    show: showPlace,
    setList: setProfileList,
  })

  useEffect(
    () => onConnectionRevoked(() => void profiles.revoked()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  useEffect(() => {
    const boot = async () => {
      await getTVSettings()
      const conn = await loadConnection()
      void revokeSignedOutTokens()
      await loadStoredLocale()
      await profiles.boot(conn)
    }
    boot().catch(() => setRoute(currentConnection() ? { name: 'home' } : { name: 'connect' }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const unsubscribe = onServerRecovered(() => {
      void loadStoredLocale().then((stored) => syncServerContext(stored))
    })
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkServer()
    })
    return () => {
      unsubscribe()
      subscription.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const home: Route = { name: 'home' }
  const activeConnection = currentConnection()
  const activeKey = activeConnection ? profileKey(activeConnection) : profileList.active
  const activeProfile = profileList.profiles.find((profile) => profile.key === activeKey) ?? null
  const openProfiles = (back: Route) => setRoute({ name: 'profiles', back })
  const resetTo = (next: Route) => {
    clearScreenCaches()
    musicRef.current?.stop()
    setRoute(next)
  }

  const openMedia = (item: Pick<MediaItem, 'id' | 'title' | 'media_type'>, back: Route, libraryId?: string) => {
    if (item.media_type === 'tv_series' || item.media_type === 'documentary_series') {
      setRoute({ name: 'series', mediaId: item.id, title: item.title, back })
    } else if (item.media_type === 'book_series') {
      setRoute({ name: 'bookseries', seriesName: item.title, libraryId, back })
    } else if (isAudioType(item.media_type)) {
      setRoute({ name: 'album', mediaId: item.id, back })
    } else {
      setRoute({ name: 'detail', mediaId: item.id, back })
    }
  }

  const resumeItem = (item: ContinueItem, back: Route, fromStart = false) => {
    if (isAudioType(item.media_type)) {
      setRoute({ name: 'album', mediaId: item.media_id, back })
      return
    }
    const isSeries = item.media_type === 'tv_series' || item.media_type === 'documentary_series'
    setRoute({
      name: 'player',
      mediaFileId: item.media_file_id,
      title: formatEpisodeTitle(item.title, item.season_number, item.episode_number, item.episode_title) || item.title,
      artwork: item.backdrop_url || item.poster_url,
      // For an episode, media_id is the series it belongs to
      seriesMediaId: isSeries ? item.media_id : undefined,
      seriesTitle: isSeries ? item.title : undefined,
      filmMediaId: isSeries ? undefined : item.media_id,
      fromStart,
      back,
    })
  }

  const openGenre = async (libraryId: string, genre: string, back: Route) => {
    const library = await libraryById(libraryId)
    if (routeRef.current === back) setRoute({ name: 'genre', library, genre, back })
  }

  if (!fontsLoaded && !fontError) {
    return <BrandLoading />
  }

  return (
    <MusicSessionProvider ref={musicRef} onOpenPlayer={openMusicPlayer}>
      <View style={styles.root}>
        <StatusBar hidden />
        {showsAmbiance(route.name) && <AmbientBackground />}
        {route.name === 'loading' && <BrandLoading />}
        {route.name === 'connect' && (
          <ConnectScreen
            notice={route.notice}
            onConnected={async () => {
              const connection = currentConnection()
              if (!connection || !(await profiles.enterActive(connection))) throw new Error(t('tv.connectFailed'))
            }}
            onEnter={() => {
              if (currentConnection()) setRoute(home)
            }}
          />
        )}
        {route.name === 'profiles' && (
          <ProfilesScreen
            key={route.choose?.key ?? 'picker'}
            profiles={orderedProfiles(profileList)}
            activeKey={activeKey}
            notice={route.notice}
            choose={route.choose}
            onChoose={profiles.choose}
            onRemove={profiles.remove}
            onAdd={() => setRoute({ name: 'addprofile', back: { name: 'profiles', back: route.back } })}
            onBack={route.back ? () => setRoute(route.back as Route) : undefined}
            covered={exitVisible}
          />
        )}
        {route.name === 'addprofile' && (
          <ConnectScreen
            adding={{
              server: activeConnection?.baseUrl ?? profileList.profiles[0]?.baseUrl ?? '',
              onAdded: (connection) => {
                const back = route.back.name === 'profiles' ? route.back.back : undefined
                void profiles.added(connection).then((saved) => setRoute({ name: 'profiles', back, choose: saved ?? undefined }))
              },
            }}
          />
        )}
        {route.name === 'home' && (
          <HomeScreen
            onOpenLibrary={(library) => setRoute({ name: 'library', library })}
            onOpenMedia={(item) => openMedia(item, home)}
            onResume={(item, fromStart) => resumeItem(item, home, fromStart)}
            onOpenSettings={() => setRoute({ name: 'settings' })}
            onOpenSearch={() => setRoute({ name: 'search' })}
            onOpenPlaylists={() => setRoute({ name: 'playlists' })}
            onOpenWatchlist={() => setRoute({ name: 'watchlist' })}
            profile={activeProfile}
            onOpenProfiles={() => openProfiles(home)}
            covered={exitVisible}
          />
        )}
        {route.name === 'settings' && (
          <SettingsScreen
            onSignOut={() => void profiles.signOut()}
            otherProfiles={profileList.profiles.some((profile) => profile.key !== activeKey)}
            onSwitchProfile={() => openProfiles({ name: 'settings' })}
            onKidsModeChanged={() => {
              void profiles.refreshActive()
              resetTo(home)
            }}
          />
        )}
        {route.name === 'search' && (
          <SearchScreen
            kidsMode={activeProfile?.kidsModeActive === true}
            onOpenMedia={(item) => openMedia(item, { name: 'search' })}
            onOpenPerson={(personId) => setRoute({ name: 'actor', personId, back: { name: 'search' } })}
            onOpenArtist={(artistName) => setRoute({ name: 'artist', artistName, back: { name: 'search' } })}
            onPlayTracks={(queue, startIndex) => playMusic(queue, startIndex, { name: 'search' })}
            onPlayEpisode={(episode) => resumeItem(episode, { name: 'search' })}
            onOpenSeries={(episode) => {
              if (episode.season_number != null) rememberSeason(episode.media_id, episode.season_number)
              setRoute({ name: 'series', mediaId: episode.media_id, title: episode.title, back: { name: 'search' } })
            }}
          />
        )}
        {route.name === 'library' && (
          <LibraryScreen
            key={route.library.id}
            library={route.library}
            onBack={() => setRoute(home)}
            onOpenMedia={(item) => openMedia(item, { name: 'library', library: route.library }, route.library.id)}
            onOpenArtists={() => setRoute({ name: 'artists', library: route.library, back: route })}
          />
        )}
        {route.name === 'artists' && (
          <LibraryArtistsScreen
            library={route.library}
            onBack={() => setRoute(route.back)}
            onOpenArtist={(artistName) => setRoute({ name: 'artist', artistName, back: route })}
          />
        )}
        {route.name === 'bookseries' && (
          <BookSeriesScreen
            seriesName={route.seriesName}
            libraryId={route.libraryId}
            onBack={() => setRoute(route.back)}
            onOpenMedia={(item) => openMedia(item, route)}
          />
        )}
        {route.name === 'detail' && (
          <DetailScreen
            // Keyed so opening another detail from More like this remounts with fresh state
            key={route.mediaId}
            mediaId={route.mediaId}
            onBack={() => setRoute(route.back)}
            onPlay={(mediaFileId, title, parts, artwork) =>
              setRoute({ name: 'player', mediaFileId, title, artwork, filmMediaId: route.mediaId, parts, back: route })
            }
            onPlayExtra={(mediaFileId, title, artwork) => setRoute({ name: 'player', mediaFileId, title, artwork, extra: true, back: route })}
            onOpenPerson={(personId) => setRoute({ name: 'actor', personId, back: route })}
            onOpenMedia={(item) => openMedia(item, route)}
            onOpenGenre={(libraryId, genre) => openGenre(libraryId, genre, route)}
          />
        )}
        {route.name === 'series' && (
          <SeriesScreen
            key={route.mediaId}
            mediaId={route.mediaId}
            title={route.title}
            onBack={() => setRoute(route.back)}
            onPlay={(mediaFileId, title, artwork) =>
              setRoute({
                name: 'player',
                mediaFileId,
                title,
                artwork,
                seriesMediaId: route.mediaId,
                seriesTitle: route.title,
                back: route,
              })
            }
            onPlayExtra={(mediaFileId, title, artwork) => setRoute({ name: 'player', mediaFileId, title, artwork, extra: true, back: route })}
            onOpenPerson={(personId) => setRoute({ name: 'actor', personId, back: route })}
            onOpenMedia={(item) => openMedia(item, route)}
            onOpenGenre={(libraryId, genre) => openGenre(libraryId, genre, route)}
          />
        )}
        {route.name === 'genre' && (
          <LibraryScreen
            key={`${route.library.id}:${route.genre}`}
            library={route.library}
            genre={route.genre}
            onBack={() => setRoute(route.back)}
            onOpenMedia={(item) => openMedia(item, route, route.library.id)}
          />
        )}
        {route.name === 'player' && (
          <PlayerScreen
            mediaFileId={route.mediaFileId}
            title={route.title}
            artwork={route.artwork}
            seriesMediaId={route.seriesMediaId}
            seriesTitle={route.seriesTitle}
            filmMediaId={route.filmMediaId}
            fromStart={route.fromStart}
            parts={route.parts}
            extra={route.extra}
            onExit={() => setRoute(route.back)}
            onGoToSeries={(mediaId, title) => {
              const { back } = route as Extract<Route, { name: 'player' }>
              // The series the player was opened from is already the way back, and any other one goes in front of it
              setRoute(back.name === 'series' && back.mediaId === mediaId ? back : { name: 'series', mediaId, title, back })
            }}
          />
        )}
        {route.name === 'album' && (
          <AlbumScreen
            mediaId={route.mediaId}
            onBack={() => setRoute(route.back)}
            onPlay={(queue, startIndex) => playMusic(queue, startIndex, route)}
            onOpenArtist={(artistName) => setRoute({ name: 'artist', artistName, back: route })}
          />
        )}
        {route.name === 'actor' && (
          <ActorScreen
            personId={route.personId}
            onBack={() => setRoute(route.back)}
            onOpenMedia={(item) => openMedia(item, route)}
          />
        )}
        {route.name === 'artist' && (
          <ArtistScreen
            key={route.artistName}
            artistName={route.artistName}
            onBack={() => setRoute(route.back)}
            onOpenMedia={(item) => openMedia(item, route)}
          />
        )}
        {route.name === 'playlists' && (
          <CollectionScreen
            kind="playlists"
            onBack={() => setRoute(home)}
            onOpen={(playlistId, title) => setRoute({ name: 'playlist', playlistId, title, back: { name: 'playlists' } })}
          />
        )}
        {route.name === 'playlist' && (
          <PlaylistScreen
            playlistId={route.playlistId}
            title={route.title}
            onBack={() => setRoute(route.back)}
            onPlay={(queue, startIndex) => playMusic(queue, startIndex, route)}
          />
        )}
        {route.name === 'watchlist' && (
          <CollectionScreen
            kind="watchlist"
            onBack={() => setRoute(home)}
            onOpen={(listId, title) => setRoute({ name: 'userlist', listId, title, back: { name: 'watchlist' } })}
          />
        )}
        {route.name === 'userlist' && (
          <UserListScreen
            listId={route.listId}
            title={route.title}
            onBack={() => setRoute(route.back)}
            onOpenMedia={(item) => openMedia(item, route)}
          />
        )}
        {route.name === 'musicplayer' && <MusicPlayerScreen onExit={() => setRoute(route.back)} />}

        {exitVisible && (
          <Dialog
            title={t('exit.title')}
            actions={
              <>
                <FocusButton label={t('common.cancel')} onPress={() => setExitVisible(false)} hasTVPreferredFocus />
                <FocusButton label={t('exit.close')} onPress={leaveApp} primary />
              </>
            }
          />
        )}
      </View>
    </MusicSessionProvider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
})
