// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Home screen with hero banner, the continue watching and listening rails, library tiles and recently-added per library

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Image, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { LinearGradient } from 'expo-linear-gradient'
import {
  assetUrl,
  ContinueItem,
  getContinueItems,
  getLibraries,
  getLibraryMedia,
  getMediaDetail,
  getRecentMusic,
  Library,
  MediaItem,
  removeFromContinueWatching,
  setWatched,
} from '../api'
import { afterLoad, hiddenBy, withoutHidden, type Removal } from '../phone/continueRemoval'
import { t } from '../i18n'
import { colors, focus, innerRadius, radius, space, textStyles } from '../theme'
import { formatEpisodeCode, formatEpisodeSubtitle } from '../episodeTitle'
import { countText } from '../countText'
import { libraryNoun } from '../libraryNoun'
import { releaseYear } from '../format'
import { progressPercent } from '../progressPercent'
import EntryMenu from '../components/EntryMenu'
import ErrorView from '../components/ErrorView'
import FocusRow from '../components/FocusRow'
import { HeroBackdrop, HeroDetails, type HeroItem } from '../components/HeroBanner'
import { useNowPlaying } from '../components/MusicSession'
import NowPlayingChip from '../components/NowPlayingChip'
import PosterCard from '../components/PosterCard'
import ProfileAvatar from '../components/ProfileAvatar'
import Notice from '../components/Notice'
import Rail from '../components/Rail'
import { SkeletonRail } from '../components/Skeleton'
import FocusPressable from '../components/FocusPressable'
import { useFlashMessage } from '../hooks/useFlashMessage'
import { FOCUS_REQUEST_HOLD_MS } from '../hooks/useFocusPulse'
import { usePlaybackSummaries } from '../hooks/usePlaybackSummaries'
import IconButton, { type IconName } from '../components/IconButton'
import { hasSquareCover, isSquareLibrary } from '../coverShape'
import {
  cardTitleGap,
  firstRailScroll,
  heroFit,
  heroRailGap,
  heroShare,
  isAudioType,
  pagePadding,
  railPosterWidth,
  safeMarginY,
  textColumnShare,
} from '../layout'
import { dp } from '../scale'
import { getCachedTVSettings } from '../appSettings'
import { loadedRecently, makeScreenCache } from '../screenCache'
import { profilePicture } from '../profilePicture'
import type { SavedProfile } from '../profiles'
import Txt from '../components/Txt'

function showRecentlyAdded(library: Library): boolean {
  const value = library.advanced_settings?.['show_recently_added']
  return typeof value === 'boolean' ? value : true
}

// Resumed titles lack their year, rating and overview, so detailId names the title whose detail fills them in. Rail names the rail the title was focused in
type HomeHero = HeroItem & { detailId?: string; rail?: string; mediaId?: string }

function heroOfMedia(item: MediaItem, eyebrow: string, rail: string): HomeHero | null {
  const image = assetUrl(item.backdrop_url || item.poster_url, 960, item.updated_at)
  if (!image) return null
  return {
    title: item.title,
    backdropUrl: image,
    blurred: !item.backdrop_url,
    eyebrow,
    rail,
    year: releaseYear(item.release_date) || undefined,
    runtimeMinutes: item.duration_minutes || undefined,
    rating: item.rating_average,
    overview: item.overview || undefined,
  }
}

function heroOfContinue(item: ContinueItem, eyebrow: string, rail: string): HomeHero | null {
  const image = assetUrl(item.backdrop_url || item.poster_url, 960)
  if (!image) return null
  const duration = item.duration_seconds ?? 0
  const left = duration - item.current_time_seconds
  const episode = formatEpisodeCode(item.season_number, item.episode_number) ?? undefined
  return {
    title: item.title,
    backdropUrl: image,
    blurred: !item.backdrop_url,
    eyebrow,
    rail,
    episode,
    runtimeMinutes: !episode && duration > 0 ? Math.round(duration / 60) : undefined,
    minutesLeft: duration > 0 && item.current_time_seconds > 0 && left > 0 ? Math.max(1, Math.round(left / 60)) : undefined,
    detailId: item.media_id,
    mediaId: item.media_id,
  }
}

function withDetail(hero: HomeHero, detail: MediaItem): HomeHero {
  return {
    ...hero,
    detailId: undefined,
    year: releaseYear(detail.release_date) || undefined,
    rating: detail.rating_average,
    overview: detail.overview || undefined,
  }
}

interface LibraryRow {
  library: Library
  total: number
  recent: MediaItem[]
}

const homeCacheStore = makeScreenCache<
  null,
  { rows: LibraryRow[]; continueItems: ContinueItem[]; recentMusic: MediaItem[]; hero: HomeHero | null; loadedAt: number }
>()

// The card the viewer left Home from, by rail and item key, so Back lands on it again wherever a refresh has moved it
const homeFocusStore = makeScreenCache<null, { rail: string; key: string }>()

const continueKey = (item: ContinueItem) => item.media_file_id
type ContinueRail = 'watching' | 'listening'

// The card that takes the focus once a card left its continue rail, the one now at its place or the last one, and the rail below once the row is empty
export function focusAfterRemoval(rail: ContinueRail, index: number, left: number, listeningLeft: number): { rail: string; index: number } {
  if (left > 0) return { rail, index: Math.min(index, left - 1) }
  return { rail: rail === 'watching' && listeningLeft > 0 ? 'listening' : 'libraries', index: 0 }
}

function minutesLeft(item: ContinueItem): string {
  const left = (item.duration_seconds ?? 0) - item.current_time_seconds
  return left > 0 ? t('detailCommon.remaining', { minutes: Math.max(1, Math.round(left / 60)) }) : ''
}

type RailTile =
  | { kind: 'library'; row: LibraryRow }
  | { kind: 'collection'; id: 'playlists' | 'watchlist'; icon: IconName; labelKey: string }

const railTileKey = (tile: RailTile) =>
  tile.kind === 'library' ? tile.row.library.id : `collection-${tile.id}`

const HOME_REVALIDATE_EVERY_MS = 5 * 60_000
const RECENT_LIMIT = 12

const COLLECTION_TILES: RailTile[] = [
  { kind: 'collection', id: 'playlists', icon: 'queue-music', labelKey: 'common.playlists' },
  { kind: 'collection', id: 'watchlist', icon: 'bookmark', labelKey: 'common.watchlists' },
]
const mediaKey = (item: MediaItem) => item.id
const PLAYED_RAIL = 'played'
const TOP_BAR_KEYS = ['chip', 'search', 'settings', 'profile']
const NO_CHIP_KEYS = TOP_BAR_KEYS.slice(1)

export default function HomeScreen({
  onOpenLibrary,
  onOpenMedia,
  onResume,
  onOpenSettings,
  onOpenSearch,
  onOpenPlaylists,
  onOpenWatchlist,
  profile = null,
  onOpenProfiles,
  covered = false,
}: {
  onOpenLibrary: (library: Library) => void
  onOpenMedia: (item: Pick<MediaItem, 'id' | 'title' | 'media_type'>) => void
  onResume: (item: ContinueItem, fromStart?: boolean) => void
  onOpenSettings: () => void
  onOpenSearch: () => void
  onOpenPlaylists: () => void
  onOpenWatchlist: () => void
  profile?: SavedProfile | null
  onOpenProfiles?: () => void
  covered?: boolean
}) {
  const homeCache = useRef(homeCacheStore.scope()).current
  const homeFocus = useRef(homeFocusStore.scope()).current
  const playing = useNowPlaying().track != null
  const left = useRef(homeFocus.read(null)).current

  const { width, height } = useWindowDimensions()
  const heroHeight = Math.round(height * heroShare)
  const posterWidth = railPosterWidth(getCachedTVSettings().coverSizeStep)
  const restored = useRef(homeCache.read(null)).current
  const [rows, setRows] = useState<LibraryRow[]>(restored?.rows ?? [])
  const [continueItems, setContinueItems] = useState<ContinueItem[]>(restored?.continueItems ?? [])
  const [recentMusic, setRecentMusic] = useState<MediaItem[]>(restored?.recentMusic ?? [])
  const [loading, setLoading] = useState(restored == null)
  const [error, setError] = useState('')
  const [initialFocusArmed, setInitialFocusArmed] = useState(true)
  const [hero, setHero] = useState<HomeHero | null>(restored?.hero ?? null)
  const [focusedRail, setFocusedRail] = useState<string | null>(null)
  const focusedRailRef = useRef<string | null>(null)
  const [topBarBottom, setTopBarBottom] = useState(0)
  const [firstRail, setFirstRail] = useState<{ top: number; height: number } | null>(null)
  const heroDetails = useRef(new Map<string, MediaItem>()).current
  const scrollRef = useRef<ScrollViewInstance>(null)
  const heroTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [menu, setMenu] = useState<{ item: ContinueItem; rail: ContinueRail; index: number } | null>(null)
  const [focusRequest, setFocusRequest] = useState<{ rail: string; index: number } | null>(null)
  const [notice, flash] = useFlashMessage()
  const [noticeFailed, setNoticeFailed] = useState(false)
  const removals = useRef<Removal[]>([])
  const loadTicket = useRef(0)

  useEffect(
    () => () => {
      if (heroTimer.current) clearTimeout(heroTimer.current)
    },
    [],
  )

  const proposeHero = useCallback((next: HomeHero | null) => {
    if (!next) return
    if (heroTimer.current) clearTimeout(heroTimer.current)
    heroTimer.current = setTimeout(() => setHero(next), 150)
  }, [])

  const noteRail = useCallback((rail: string) => {
    if (focusedRailRef.current === rail) return
    focusedRailRef.current = rail
    setFocusedRail(rail)
  }, [])

  const rememberFocus = useCallback((rail: string, key: string) => {
    homeFocus.write(null, { rail, key })
    noteRail(rail)
  }, [homeFocus, noteRail])

  const focusTopBar = useCallback((key: string) => {
    homeFocus.write(null, { rail: 'top', key })
    noteRail('top')
    scrollRef.current?.scrollTo({ y: 0, animated: true })
  }, [homeFocus, noteRail])

  const detailId = hero?.detailId
  useEffect(() => {
    if (!detailId) return
    let alive = true
    const apply = (detail: MediaItem) => {
      if (alive) setHero((current) => (current?.detailId === detailId ? withDetail(current, detail) : current))
    }
    const known = heroDetails.get(detailId)
    if (known) {
      apply(known)
      return
    }
    getMediaDetail(detailId)
      .then((detail) => {
        heroDetails.set(detailId, detail)
        apply(detail)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [detailId, heroDetails])



  const load = useCallback(async () => {
    const ticket = ++loadTicket.current
    setError('')
    try {
      const [libraries, answered] = await Promise.all([
        getLibraries(),
        getContinueItems().catch(() => [] as ContinueItem[]),
      ])
      const cont = withoutHidden(answered, hiddenBy(removals.current, ticket))
      removals.current = afterLoad(removals.current, ticket)
      setContinueItems(cont)
      // Only a server with a music library can have played music, so the others are spared the request
      const hasMusic = (libraries || []).some((library) => library.library_type === 'music')
      const [withRecent, played] = await Promise.all([
        Promise.all(
          (libraries || []).map(async (library) => {
            try {
              const { media: recent, total } = await getLibraryMedia(library.id, 1, RECENT_LIMIT, { sort: 'created_at', order: 'desc' })
              return { library, total, recent }
            } catch {
              return { library, total: 0, recent: [] as MediaItem[] }
            }
          }),
        ),
        hasMusic ? getRecentMusic(RECENT_LIMIT).catch(() => [] as MediaItem[]) : Promise.resolve([] as MediaItem[]),
      ])
      setRows(withRecent)
      setRecentMusic(played)
      const candidates = withRecent.filter((row) => showRecentlyAdded(row.library)).flatMap((row) => row.recent.map((item) => ({ item, library: row.library })))
      const first = candidates.find((c) => c.item.backdrop_url) || candidates.find((c) => c.item.poster_url)
      const initialHero = first ? heroOfMedia(first.item, t('home.recentlyAddedIn', { name: first.library.name }), `recent-${first.library.id}`) : null
      setHero((prev) => prev ?? initialHero)
      homeCache.write(null, { rows: withRecent, continueItems: cont, recentMusic: played, hero: initialHero, loadedAt: Date.now() })
    } catch (err: any) {
      setError(err?.message || t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [])

  // Returning from the player lands here within seconds, and whatever changes the rows clears the cache first
  useEffect(() => {
    if (restored && loadedRecently(restored.loadedAt)) return
    load()
  }, [load, restored])

  // Refreshes a home screen left open when the app returns and every few minutes, so it shows what a scan added
  useEffect(() => {
    const ask = () => {
      const cached = homeCache.read(null)
      if (AppState.currentState === 'active' && !(cached && loadedRecently(cached.loadedAt))) load()
    }
    const timer = setInterval(ask, HOME_REVALIDATE_EVERY_MS)
    const subscription = AppState.addEventListener('change', ask)
    return () => {
      clearInterval(timer)
      subscription.remove()
    }
  }, [load])

  const watching = useMemo(
    () => continueItems.filter((item) => !isAudioType(item.media_type)),
    [continueItems],
  )
  const listening = useMemo(
    () => continueItems.filter((item) => isAudioType(item.media_type)),
    [continueItems],
  )

  const renderContinueCard = useCallback(
    (item: ContinueItem, index: number, preferredFocus: boolean) => {
      const listening = isAudioType(item.media_type)
      const rail: ContinueRail = listening ? 'listening' : 'watching'
      return (
        <PosterCard
          title={item.title}
          subtitle={
            listening
              ? undefined
              : formatEpisodeSubtitle(item.season_number, item.episode_number, item.episode_title) ||
                undefined
          }
          posterUrl={assetUrl(item.poster_url, 480)}
          progress={progressPercent(item)}
          width={posterWidth}
          square={hasSquareCover(item)}
          hasTVPreferredFocus={preferredFocus}
          onPress={() => onResume(item)}
          onLongPress={() => setMenu({ item, rail, index })}
          onFocusChange={() => {
            rememberFocus(rail, continueKey(item))
            proposeHero(heroOfContinue(item, t(listening ? 'home.continueListening' : 'home.continueWatching'), rail))
          }}
        />
      )
    },
    [onResume, proposeHero, rememberFocus, posterWidth],
  )

  const railTiles: RailTile[] = useMemo(
    () => [...rows.map((row) => ({ kind: 'library' as const, row })), ...COLLECTION_TILES],
    [rows],
  )

  const renderLibraryTile = useCallback(
    (tile: RailTile, _index: number, preferredFocus: boolean) =>
      tile.kind === 'library' ? (
        <LibraryTile
          row={tile.row}
          hasTVPreferredFocus={preferredFocus}
          onFocus={() => rememberFocus('libraries', railTileKey(tile))}
          onPress={() => onOpenLibrary(tile.row.library)}
        />
      ) : (
        <CollectionTile
          icon={tile.icon}
          label={t(tile.labelKey)}
          hasTVPreferredFocus={preferredFocus}
          onFocus={() => rememberFocus('libraries', railTileKey(tile))}
          onPress={() => (tile.id === 'playlists' ? onOpenPlaylists() : onOpenWatchlist())}
        />
      ),
    [onOpenLibrary, onOpenPlaylists, onOpenWatchlist, rememberFocus],
  )

  const recentRows = rows.filter((row) => showRecentlyAdded(row.library))
  const topKeys = playing ? TOP_BAR_KEYS : NO_CHIP_KEYS
  const focusRail = watching.length > 0 ? 'watching' : listening.length > 0 ? 'listening' : 'libraries'
  // The card the viewer left, wherever a refresh has moved it, or the first card of the first rail once it is gone
  const placeOf = (card: { rail: string; key: string } | null) => {
    if (!card) return null
    const recent = recentRows.find((row) => `recent-${row.library.id}` === card.rail)
    const keys =
      card.rail === 'watching' ? watching.map(continueKey)
        : card.rail === 'listening' ? listening.map(continueKey)
          : card.rail === 'libraries' ? railTiles.map(railTileKey)
            : card.rail === 'top' ? topKeys
              : card.rail === PLAYED_RAIL ? recentMusic.map(mediaKey)
                : recent ? recent.recent.map(mediaKey) : []
    const index = keys.indexOf(card.key)
    return index >= 0 ? { rail: card.rail, index } : null
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const restoreAt = useMemo(() => placeOf(left), [left, watching, listening, railTiles, rows, recentMusic, topKeys])
  const focusTarget = focusRequest ?? restoreAt ?? { rail: focusRail, index: 0 }
  const focusHere = (rail: string) => initialFocusArmed && !covered && focusTarget.rail === rail
  const topBarFocus = (key: string) => focusHere('top') && topKeys[focusTarget.index] === key
  const indexHere = (rail: string) => (focusTarget.rail === rail && focusTarget.index > 0 ? focusTarget.index : undefined)

  // The rail right under the hero already names a title that came from it
  const heroShown = hero && (hero.rail === focusRail ? { ...hero, eyebrow: undefined } : hero)

  // Until the first layout reports them, the top bar and the first rail are guessed from the tokens
  const barGuess = safeMarginY + textStyles.body.lineHeight + 2 * space.md + 2 * focus.borderWidth
  const cardGuess = focusRail === 'libraries'
    ? dp(150)
    : (focusRail === 'listening' ? posterWidth : Math.round(posterWidth * 1.5)) + 2 * textStyles.caption.lineHeight + cardTitleGap + space.xs
  const fit = heroFit({
    viewport: height,
    topBarBottom: (topBarBottom || barGuess) + space.md,
    railHeight: firstRail?.height ?? textStyles.section.lineHeight + space.md + space.md + dp(2) + cardGuess,
    eyebrow: Boolean(heroShown?.eyebrow),
  })
  const blockHeight = hero ? fit.blockHeight : 0
  // The first rail keeps the page at its top when the hero made room for it, and every other rail rests with its heading just inside the safe margin
  const firstTarget = fit.fits || !hero ? 0 : firstRail
    ? firstRailScroll({ railTop: firstRail.top, railHeight: firstRail.height, viewport: height, topBarBottom })
    : null
  const firstSnap = firstRail && firstTarget != null ? firstRail.top - firstTarget : undefined
  const measureFirst = (event: LayoutChangeEvent) => {
    const { y, height: railHeight } = event.nativeEvent.layout
    setFirstRail((current) => (current?.top === y && current.height === railHeight ? current : { top: y, height: railHeight }))
  }
  // Back to a card in a rail further down opens the page with that rail resting where its snap puts it, since a focus request alone leaves the page at its top
  const restoreScrolled = useRef(false)
  const restoreRail = useRef<string | undefined>(undefined)
  restoreRail.current = restoreAt?.rail
  const placeRail = useCallback((rail: string, event: LayoutChangeEvent) => {
    if (restoreScrolled.current || restoreRail.current !== rail) return
    restoreScrolled.current = true
    scrollRef.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - safeMarginY), animated: false })
  }, [])
  const placeRestored = (rail: string) => (event: LayoutChangeEvent) => placeRail(rail, event)
  const railLayout = (rail: string) =>
    rail === focusRail ? { snapOffset: firstSnap, onLayout: measureFirst } : { snapOffset: safeMarginY, onLayout: placeRestored(rail) }
  const dimmed = focusedRail != null && focusedRail !== 'top' && focusedRail !== focusRail

  const launchScrolled = useRef(false)
  useEffect(() => {
    if (loading || launchScrolled.current || firstTarget == null) return
    launchScrolled.current = true
    if (focusTarget.rail === focusRail) scrollRef.current?.scrollTo({ y: firstTarget, animated: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, firstTarget])

  // Asking for a card after the page is up changes a prop on a mounted view, so the request stays up until the view saw it
  useEffect(() => {
    if (loading || covered || !initialFocusArmed) return
    const timer = setTimeout(() => {
      setInitialFocusArmed(false)
      setFocusRequest(null)
    }, focusRequest ? FOCUS_REQUEST_HOLD_MS : 0)
    return () => clearTimeout(timer)
  }, [loading, covered, initialFocusArmed, focusRequest])

  const focusCard = (rail: string, index: number) => {
    setFocusRequest({ rail, index })
    setInitialFocusArmed(true)
  }

  // The question over this page took the focus, and Android returns it to nothing once the question is gone
  const wasCovered = useRef(covered)
  useEffect(() => {
    if (wasCovered.current && !covered) {
      const place = placeOf(homeFocus.read(null)) ?? { rail: focusRail, index: 0 }
      focusCard(place.rail, place.index)
    }
    wasCovered.current = covered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [covered])

  const closeMenu = () => {
    if (!menu) return
    setMenu(null)
    focusCard(menu.rail, menu.index)
  }

  // Drops the card at once and asks the server after, and any refusal reloads the row so it matches the server again
  const removeContinue = () => {
    if (!menu) return
    const { item, rail, index } = menu
    setMenu(null)
    const gone = new Set([item.media_id])
    const rest = withoutHidden(rail === 'watching' ? watching : listening, gone)
    const removal: Removal = { mediaId: item.media_id, settledAt: null }
    removals.current = [...removals.current, removal]
    setContinueItems((current) => withoutHidden(current, gone))
    const cached = homeCache.read(null)
    if (cached) homeCache.write(null, { ...cached, continueItems: withoutHidden(cached.continueItems, gone) })
    if (rest.length === 0 && hero?.mediaId === item.media_id) setHero(cached?.hero ?? null)
    const next = focusAfterRemoval(rail, index, rest.length, rail === 'watching' ? listening.length : 0)
    focusCard(next.rail, next.index)
    removeFromContinueWatching(item.media_id)
      .then(() => {
        removal.settledAt = loadTicket.current
        setNoticeFailed(false)
        flash(t('home.removedFromContinue'))
      })
      .catch(() => {
        removals.current = removals.current.filter((entry) => entry !== removal)
        setNoticeFailed(true)
        flash(t('home.removeFromContinueFailed'))
        load()
      })
  }

  const markWatched = async () => {
    if (!menu) return
    const { item, rail, index } = menu
    setMenu(null)
    focusCard(rail, index)
    try {
      await setWatched(item.media_id, true, { mediaFileId: item.media_file_id })
      await load()
      const left = homeCache.read(null)?.continueItems ?? []
      const rest = left.filter((entry) => !isAudioType(entry.media_type))
      // The next episode is a new card at a place of its own
      const moved = rest.findIndex((entry) => entry.media_id === item.media_id)
      const next = moved >= 0 ? { rail, index: moved } : focusAfterRemoval(rail, index, rest.length, left.length - rest.length)
      focusCard(next.rail, next.index)
    } catch {
      setNoticeFailed(true)
      flash(t('watched.updateFailed'))
    }
  }

  if (loading) {
    return (
      <View style={{ flex: 1, paddingVertical: space.xxl }}>
        <SkeletonRail width={posterWidth} />
        <SkeletonRail width={posterWidth} square />
      </View>
    )
  }

  return (
    <View style={styles.container}>
      {hero && <HeroBackdrop item={hero} height={heroHeight} dimmed={dimmed} />}
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={{ paddingTop: hero ? 0 : space.xxl, paddingBottom: space.xxl }}
        snapToAlignment="item"
      >
        {/* Without a hero the page keeps its top padding above the bar, which the snap has to leave in view */}
        <View
          style={hero ? [styles.heroBlock, { height: blockHeight }] : undefined}
          scrollSnapAlign={hero ? 'start' : undefined}
          scrollSnapOffset={hero ? undefined : space.xxl}
        >
          <FocusRow
            style={[styles.header, hero ? { paddingTop: safeMarginY } : styles.headerAlone]}
            onLayout={(event) => {
              const { y, height: barHeight } = event.nativeEvent.layout
              setTopBarBottom((hero ? 0 : space.xxl) + y + barHeight)
            }}
          >
            <Image source={require('../../assets/wordmark.png')} style={styles.wordmark} accessibilityLabel="Matinee" />
            <View style={styles.headerActions}>
              <NowPlayingChip onFocus={() => focusTopBar('chip')} hasTVPreferredFocus={topBarFocus('chip')} />
              <IconButton
                icon="search"
                size={dp(22)}
                diameter={dp(44)}
                overArt
                onPress={onOpenSearch}
                onFocus={() => focusTopBar('search')}
                hasTVPreferredFocus={topBarFocus('search')}
                accessibilityLabel={t('tv.searchTitle')}
              />
              <IconButton
                icon="settings"
                size={dp(22)}
                diameter={dp(44)}
                overArt
                onPress={onOpenSettings}
                onFocus={() => focusTopBar('settings')}
                hasTVPreferredFocus={topBarFocus('settings')}
                accessibilityLabel={t('topbar.settings')}
              />
              {profile && onOpenProfiles && !profile.kidsModeActive && (
                <FocusPressable
                  scale={focus.scale}
                  clearance={0}
                  onPress={onOpenProfiles}
                  onFocus={() => focusTopBar('profile')}
                  hasTVPreferredFocus={topBarFocus('profile')}
                  accessibilityLabel={t('phone.shellSwitchProfile')}
                  style={styles.profileButton}
                >
                  <ProfileAvatar userId={profile.userId} name={profile.displayName} size={dp(40)} picture={profilePicture(profile)} kids={profile.kidsModeActive} />
                </FocusPressable>
              )}
            </View>
          </FocusRow>
          {heroShown && (
            <View style={[styles.heroText, { width: pagePadding + Math.round(width * textColumnShare) }]}>
              <HeroDetails item={fit.eyebrow ? heroShown : { ...heroShown, eyebrow: undefined }} titleRole={fit.titleRole} overviewLines={fit.overviewLines} />
            </View>
          )}
        </View>

        {error !== '' && <ErrorView message={error} onRetry={load} hasTVPreferredFocus={false} />}

        <Rail
          title={t('home.continueWatching')}
          data={watching}
          itemWidth={posterWidth + space.md}
          initialFocus={focusHere('watching')}
          initialIndex={indexHere('watching')}
          {...railLayout('watching')}
          keyExtractor={continueKey}
          renderItem={renderContinueCard}
        />

        <Rail
          title={t('home.continueListening')}
          data={listening}
          itemWidth={posterWidth + space.md}
          initialFocus={focusHere('listening')}
          initialIndex={indexHere('listening')}
          {...railLayout('listening')}
          keyExtractor={continueKey}
          renderItem={renderContinueCard}
        />

        <Rail
          title={t('nav.libraries')}
          data={railTiles}
          itemWidth={dp(314)}
          initialFocus={focusHere('libraries')}
          initialIndex={indexHere('libraries')}
          {...railLayout('libraries')}
          keyExtractor={railTileKey}
          renderItem={renderLibraryTile}
        />

        <MediaRail
          rail={PLAYED_RAIL}
          title={t('home.recentlyPlayed')}
          items={recentMusic}
          square
          focusIndex={focusHere(PLAYED_RAIL) ? focusTarget.index : undefined}
          onRailLayout={placeRail}
          onOpenMedia={onOpenMedia}
          proposeHero={proposeHero}
          rememberFocus={rememberFocus}
        />

        {recentRows.map((row) => (
          <MediaRail
            key={`recent-${row.library.id}`}
            rail={`recent-${row.library.id}`}
            title={t('home.recentlyAddedIn', { name: row.library.name })}
            items={row.recent}
            square={isSquareLibrary(row.library)}
            focusIndex={focusHere(`recent-${row.library.id}`) ? focusTarget.index : undefined}
            onRailLayout={placeRail}
            onOpenMedia={onOpenMedia}
            proposeHero={proposeHero}
            rememberFocus={rememberFocus}
          />
        ))}
      </ScrollView>
      <Notice message={notice} tone={noticeFailed ? 'error' : undefined} />
      {menu && (
        <EntryMenu
          title={menu.item.title}
          detail={[formatEpisodeSubtitle(menu.item.season_number, menu.item.episode_number, menu.item.episode_title), minutesLeft(menu.item)].filter(Boolean).join('\n')}
          picture={assetUrl(menu.item.poster_url, 240)}
          square={hasSquareCover(menu.item)}
          actions={[
            // An audiobook opens its page either way, where the chapters are
            ...(menu.rail === 'listening' ? [] : [
              { icon: 'play-arrow' as const, label: t('detailCommon.resume'), onPress: () => onResume(menu.item) },
              { icon: 'replay' as const, label: t('phone.videoPlayFromStart'), onPress: () => onResume(menu.item, true) },
              { icon: 'check' as const, label: t('watched.markWatched'), onPress: () => void markWatched() },
            ]),
            { icon: 'info-outline', label: t('mediaExtra.moreInfo'), onPress: () => onOpenMedia({ id: menu.item.media_id, title: menu.item.title, media_type: menu.item.media_type }) },
            {
              icon: 'close',
              label: t(menu.rail === 'listening' ? 'home.removeFromContinueListening' : 'home.removeFromContinueWatching'),
              onPress: removeContinue,
            },
          ]}
          onClose={closeMenu}
        />
      )}
    </View>
  )
}

// focusIndex is the card that takes the focus back when the viewer returns
const MediaRail = memo(function MediaRail({
  rail,
  title,
  items,
  square,
  focusIndex,
  onRailLayout,
  onOpenMedia,
  proposeHero,
  rememberFocus,
}: {
  rail: string
  title: string
  items: MediaItem[]
  square: boolean
  focusIndex?: number
  onRailLayout: (rail: string, event: LayoutChangeEvent) => void
  onOpenMedia: (item: Pick<MediaItem, 'id' | 'title' | 'media_type'>) => void
  proposeHero: (next: HomeHero | null) => void
  rememberFocus: (rail: string, key: string) => void
}) {
  const posterWidth = railPosterWidth(getCachedTVSettings().coverSizeStep)
  const { watchedFor, progressFor, summaries } = usePlaybackSummaries(items)
  const renderItem = useCallback(
    (item: MediaItem, _index: number, preferredFocus: boolean) => (
      <PosterCard
        title={item.title}
        posterUrl={assetUrl(item.poster_url, 480, item.updated_at)}
        watched={watchedFor(item)}
        progress={progressFor(item)}
        width={posterWidth}
        square={square}
        hasTVPreferredFocus={preferredFocus}
        onPress={() => onOpenMedia(item)}
        onFocusChange={() => {
          rememberFocus(rail, item.id)
          proposeHero(heroOfMedia(item, title, rail))
        }}
      />
    ),
    [square, rail, title, onOpenMedia, proposeHero, rememberFocus, posterWidth, watchedFor, progressFor],
  )
  if (items.length === 0) return null
  return (
    <Rail
      title={title}
      data={items}
      itemWidth={posterWidth + space.md}
      initialFocus={focusIndex !== undefined}
      initialIndex={focusIndex ? focusIndex : undefined}
      snapOffset={safeMarginY}
      onLayout={(event) => onRailLayout(rail, event)}
      extraData={summaries}
      keyExtractor={mediaKey}
      renderItem={renderItem}
    />
  )
})

function LibraryTile({
  row,
  onPress,
  onFocus,
  hasTVPreferredFocus = false,
}: {
  row: LibraryRow
  onPress: () => void
  onFocus: () => void
  hasTVPreferredFocus?: boolean
}) {
  const newest = row.recent[0]
  const wide = assetUrl(newest?.backdrop_url, 480, newest?.updated_at)
  // Libraries without wide pictures show their three newest covers beside the name
  const covers = wide ? [] : row.recent.slice(0, 3).map((item) => assetUrl(item.poster_url, 240, item.updated_at)).filter((url): url is string => Boolean(url))
  return (
    <FocusPressable scale={focus.scale} clearance={0} onPress={onPress} onFocus={onFocus} hasTVPreferredFocus={hasTVPreferredFocus} style={styles.tile}>
      <View style={styles.tileArt}>
        {wide ? <Image source={{ uri: wide }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
        {covers.map((uri, index) => (
          <Image key={uri} source={{ uri }} style={[styles.tileCover, { right: space.md + index * dp(44), zIndex: covers.length - index, opacity: 1 - index * 0.3 }]} resizeMode="cover" />
        ))}
        {wide ? <LinearGradient colors={['rgba(19,17,16,0)', 'rgba(19,17,16,0.88)']} locations={[0.3, 1]} style={StyleSheet.absoluteFill} /> : null}
      </View>
      <View style={styles.tileContent}>
        <Txt weight="semibold" numberOfLines={1}>
          {row.library.name}
        </Txt>
        {row.total > 0 && <Txt variant="caption" tabular>{countText(t, libraryNoun(row.library.library_type), row.total)}</Txt>}
      </View>
    </FocusPressable>
  )
}

function CollectionTile({
  icon,
  label,
  onPress,
  onFocus,
  hasTVPreferredFocus = false,
}: {
  icon: IconName
  label: string
  onPress: () => void
  onFocus: () => void
  hasTVPreferredFocus?: boolean
}) {
  return (
    <FocusPressable
      scale={focus.scale}
      clearance={0}
      onPress={onPress}
      onFocus={onFocus}
      hasTVPreferredFocus={hasTVPreferredFocus}
      style={[styles.tile, styles.collectionTile]}
    >
      <View style={styles.tileContent}>
        <MaterialIcons name={icon} size={dp(26)} color={colors.text} style={styles.tileIcon} />
        <Txt weight="semibold" numberOfLines={1}>
          {label}
        </Txt>
      </View>
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  collectionTile: { backgroundColor: colors.surface },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: pagePadding,
  },
  headerAlone: { marginBottom: space.xl },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  heroBlock: { marginBottom: heroRailGap, justifyContent: 'space-between' },
  heroText: { paddingHorizontal: pagePadding },
  wordmark: { width: dp(127), height: dp(40) },
  profileButton: { borderRadius: dp(26), padding: dp(2) },
  tile: {
    width: dp(300),
    height: dp(150),
    marginRight: space.md,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  tileArt: { ...StyleSheet.absoluteFill, borderRadius: innerRadius(radius.lg), overflow: 'hidden', backgroundColor: colors.surface },
  tileCover: { position: 'absolute', top: dp(18), width: dp(108), height: dp(108), borderRadius: radius.sm },
  tileContent: { flex: 1, justifyContent: 'flex-end', padding: space.lg },
  tileIcon: { marginBottom: space.xs },
})
