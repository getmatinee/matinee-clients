// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Library browse screen with a paginated poster grid, options sheet for sort and genre, and an A-Z jump bar

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Genre, getAudiobooks, getGenres, getLibraryMedia, getMediaLetters, Library, MediaItem,
  getLibraryLanguagePrefs,
  setLibraryLanguagePrefs,
} from '../api'
import { getCachedTVSettings, updateTVSettings } from '../appSettings'
import { dp } from '../scale'
import { focus, space } from '../theme'
import AlphabetBar, { ALPHABET_BAR_WIDTH } from '../components/AlphabetBar'
import ErrorView from '../components/ErrorView'
import FocusButton from '../components/FocusButton'
import FocusRow from '../components/FocusRow'
import IconButton from '../components/IconButton'
import ChoiceSheet from '../components/ChoiceSheet'
import LibraryLanguagesSheet from '../components/LibraryLanguagesSheet'
import NowPlayingChip from '../components/NowPlayingChip'
import OverlayScreen from '../components/OverlayScreen'
import LanguagePicker, { INHERIT } from '../components/LanguagePicker'
import PosterGrid, { PosterGridHandle } from '../components/PosterGrid'
import { SkeletonGrid } from '../components/Skeleton'
import { t } from '../i18n'
import { useFlashMessage } from '../hooks/useFlashMessage'
import { useFocusPulse } from '../hooks/useFocusPulse'
import { useGridLayout } from '../hooks/useGridScreen'
import { usePlaybackSummaries } from '../hooks/usePlaybackSummaries'
import { jumpRow, lettersQuery, mergeLetterIndex, ServerLetter } from '../letterIndex'
import { SortMode, sortModesFor } from '../librarySort'
import { makeScreenCache } from '../screenCache'
import { buildLetterIndex, getRawSortLetter, getSortLetter } from '../sortLetter'
import { isSquareLibrary } from '../coverShape'
import { pagePadding } from '../layout'
import Txt from '../components/Txt'
import { countText } from '../countText'
import { libraryNoun } from '../libraryNoun'

const GENRE_TYPES: Record<string, string> = {
  movie: 'movie',
  tv: 'tv_series',
  documentary: 'documentary',
  music: 'music',
  audiobooks: 'audiobook',
}

const PAGE_EAGER = 500
const PAGE_LAZY = 60

function storedSort(libraryId: string, modes: SortMode[]): string {
  const stored = getCachedTVSettings().librarySort[libraryId]
  return modes.some((mode) => mode.value === stored) ? stored : 'title_asc'
}

// Restored on remount only while the sort and genre still match
interface LibraryCacheEntry {
  sortValue: string
  genre: string
  items: MediaItem[]
  total: number
  page: number
  focusIndex: number
  scrollOffset: number
}

const libraryCacheStore = makeScreenCache<string, LibraryCacheEntry>()
// Genre visits keep their own entry, so the library they were opened from still finds its scroll and focus on the way back
const genreVisitCacheStore = makeScreenCache<string, LibraryCacheEntry>()
const genreChoiceStore = makeScreenCache<string, string>()

export function clearLibraryBrowseState(): void {
  libraryCacheStore.scope().clear()
  genreVisitCacheStore.scope().clear()
  genreChoiceStore.scope().clear()
}

type LibraryChoice = 'sort' | 'genre' | 'languages'

// genre opens the library filtered by it for this visit only, the way a genre on a detail page does, and leaves the remembered choice alone
export default function LibraryScreen({
  library,
  genre,
  onBack,
  onOpenMedia,
  onOpenArtists,
}: {
  library: Library
  genre?: string
  onBack: () => void
  onOpenMedia: (item: MediaItem) => void
  onOpenArtists?: () => void
}) {
  const libraryCache = useRef((genre === undefined ? libraryCacheStore : genreVisitCacheStore).scope()).current
  const cacheKey = genre === undefined ? library.id : `${library.id}\n${genre}`
  const genreChoice = useRef(genreChoiceStore.scope()).current
  const startGenre = genre ?? genreChoice.read(library.id) ?? ''

  const grouped = library.library_type === 'audiobooks' && library.advanced_settings?.['group_book_series'] !== false
  const sortModes = sortModesFor(library.library_type, grouped)
  const restored = useRef(
    (() => {
      const entry = libraryCache.read(cacheKey)
      return entry &&
        entry.sortValue === storedSort(library.id, sortModes) &&
        entry.genre === startGenre
        ? entry
        : null
    })(),
  ).current
  const [items, setItems] = useState<MediaItem[]>(restored?.items ?? [])
  const [total, setTotal] = useState(restored?.total ?? 0)
  const [loading, setLoading] = useState(restored == null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [serverLetters, setServerLetters] = useState<ServerLetter[] | null>(null)
  const [sortValue, setSortValue] = useState(() => storedSort(library.id, sortModes))
  const [genres, setGenres] = useState<Genre[]>([])
  const [activeGenre, setActiveGenre] = useState(startGenre)
  const [menuOpen, setMenuOpen] = useState<LibraryChoice | null>(null)
  const lastMenuRef = useRef<LibraryChoice>('sort')
  const [languagePicker, setLanguagePicker] = useState<'audio' | 'subtitle' | null>(null)
  const [languageOverride, setLanguageOverride] = useState<{
    audio_language?: string | null
    subtitle_language?: string | null
  } | null>(null)
  const [saveError, flashSaveError] = useFlashMessage()
  const [optionsRefocus, pulseOptionsFocus] = useFocusPulse()

  const languagesShown = menuOpen === 'languages' || languagePicker != null
  useEffect(() => {
    if (!languagesShown) return
    let alive = true
    getLibraryLanguagePrefs()
      .then((all) => {
        if (alive) setLanguageOverride(all[library.id] ?? {})
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [languagesShown, library.id])

  // The picker speaks wire values, so a stored null shows as the inherit row
  const overrideValue = (kind: 'audio' | 'subtitle') => {
    if (!languageOverride) return null
    const stored = kind === 'audio' ? languageOverride.audio_language : languageOverride.subtitle_language
    if (stored == null) return kind === 'audio' ? '' : INHERIT
    return stored
  }

  const saveLibraryLanguage = async (kind: 'audio' | 'subtitle', language: string) => {
    const field = kind === 'audio' ? 'audio_language' : 'subtitle_language'
    const before = languageOverride?.[field]
    const apply = (value?: string | null) => setLanguageOverride((prev) => prev && { ...prev, [field]: value })
    apply(language === INHERIT || (kind === 'audio' && language === '') ? null : language)
    try {
      await setLibraryLanguagePrefs(library.id, { [field]: language })
    } catch {
      apply(before)
      flashSaveError(t('common.changeSaveFailed'))
    }
  }
  const focusIndexRef = useRef(restored?.focusIndex ?? 0)
  const scrollOffsetRef = useRef(restored?.scrollOffset ?? 0)
  const restorePositionRef = useRef(restored != null)
  const resumeRef = useRef<Pick<LibraryCacheEntry, 'items' | 'total'> | null>(restored)
  const pageRef = useRef(restored?.page ?? 1)
  const loadingMoreRef = useRef(false)
  const pageGenerationRef = useRef(0)
  const pendingJumpRef = useRef<number | null>(null)
  const gridRef = useRef<PosterGridHandle>(null)
  const genreType = GENRE_TYPES[library.library_type]
  const square = isSquareLibrary(library)
  const mode = sortModes.find((entry) => entry.value === sortValue) ?? sortModes[0]
  // Only the title order streams every page, so only it can jump by letter
  const eager = mode.value === 'title_asc'
  const { columns: COLUMNS, rowHeight } = useGridLayout(square, ALPHABET_BAR_WIDTH)

  useEffect(() => {
    if (!genreType) return
    getGenres(genreType, library.id)
      .then(setGenres)
      .catch(() => {})
  }, [genreType, library.id, attempt])

  const fetchPage = (page: number, limit: number) =>
    grouped
      ? getAudiobooks({ libraryId: library.id, group: true, genre: activeGenre || undefined, sort: mode.sort, order: mode.order, page, limit })
      : getLibraryMedia(library.id, page, limit, {
          sort: mode.sort,
          order: mode.order,
          genre: activeGenre || undefined,
        })

  useEffect(() => {
    pageGenerationRef.current++
    loadingMoreRef.current = false
    const cached = resumeRef.current
    resumeRef.current = null
    let cancelled = false
    if (!cached) {
      setError('')
      setLoading(true)
      setItems([])
      setServerLetters(null)
      pendingJumpRef.current = null
      pageRef.current = 1
    }
    const limit = eager ? PAGE_EAGER : PAGE_LAZY
    if (eager) {
      getMediaLetters(lettersQuery({ libraryId: library.id, grouped, genre: activeGenre || undefined }))
        .then((index) => {
          if (!cancelled) setServerLetters(index)
        })
        .catch(() => {})
    }
    const run = async () => {
      let loaded = cached?.items.length ?? 0
      let available = cached?.total ?? 0
      if (!cached) {
        const first = await fetchPage(1, limit)
        if (cancelled) return
        loaded = first.media.length
        available = first.total
        setItems(first.media)
        setTotal(first.total)
        setLoading(false)
      }
      if (!eager) return
      let page = pageRef.current
      while (!cancelled && loaded < available) {
        page += 1
        const next = await fetchPage(page, limit)
        if (cancelled) return
        setError('')
        if (next.media.length === 0) return
        pageRef.current = page
        loaded += next.media.length
        available = next.total
        setItems((prev) => [...prev, ...next.media])
        setTotal(next.total)
      }
    }
    run().catch((err: any) => {
      if (cancelled) return
      setLoading(false)
      setError(err?.message || t('common.error'))
    })
    return () => {
      cancelled = true
      pageGenerationRef.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library.id, grouped, mode.sort, mode.order, eager, activeGenre, attempt])

  const loadMore = async () => {
    if (eager || loading || loadingMoreRef.current || items.length >= total) return
    const generation = pageGenerationRef.current
    const page = pageRef.current + 1
    loadingMoreRef.current = true
    try {
      const next = await fetchPage(page, PAGE_LAZY)
      if (generation !== pageGenerationRef.current) return
      pageRef.current = page
      setItems((prev) => [...prev, ...next.media])
      setTotal(next.total)
      setError('')
    } catch (err: any) {
      if (generation !== pageGenerationRef.current) return
      setError(err?.message || t('common.error'))
    } finally {
      if (generation === pageGenerationRef.current) loadingMoreRef.current = false
    }
  }

  // Pages already on screen stay, and only the one that failed is asked for again
  const retry = () => {
    if (items.length > 0 && !eager) {
      void loadMore()
      return
    }
    if (items.length > 0) resumeRef.current = { items, total }
    setAttempt((n) => n + 1)
  }

  const letterIndex = useMemo(
    () => (eager ? mergeLetterIndex(serverLetters, buildLetterIndex(items, grouped ? getRawSortLetter : getSortLetter)) : new Map<string, number>()),
    [items, eager, grouped, serverLetters],
  )

  const availableLetters = useMemo(() => new Set(letterIndex.keys()), [letterIndex])

  // Parks a target past the loaded pages until the page walk reaches it
  const jumpToLetter = (letter: string) => {
    const index = letterIndex.get(letter)
    if (index === undefined) return
    const row = jumpRow(index, items.length, COLUMNS)
    if (row === null) {
      pendingJumpRef.current = index
      return
    }
    pendingJumpRef.current = null
    gridRef.current?.jumpToRow(row)
  }

  useEffect(() => {
    const row = jumpRow(pendingJumpRef.current ?? undefined, items.length, COLUMNS)
    if (row === null) return
    pendingJumpRef.current = null
    gridRef.current?.jumpToRow(row)
  }, [items.length, COLUMNS])

  const badgeFor = useCallback(
    (item: MediaItem) =>
      item.media_type === 'book_series' && item.book_count ? String(item.book_count) : undefined,
    [],
  )

  const { watchedFor, progressFor, summaries } = usePlaybackSummaries(items)

  const openMenu = (choice: LibraryChoice) => {
    lastMenuRef.current = choice
    setMenuOpen(choice)
  }

  const closeMenu = () => {
    setMenuOpen(null)
    pulseOptionsFocus()
  }

  const closeLanguagePicker = () => {
    setLanguagePicker(null)
    pulseOptionsFocus()
  }

  const chooseSort = (value: string) => {
    closeMenu()
    if (value === sortValue) return
    libraryCache.clear()
    focusIndexRef.current = 0
    scrollOffsetRef.current = 0
    restorePositionRef.current = false
    setSortValue(value)
    const current = getCachedTVSettings().librarySort
    void updateTVSettings({ librarySort: { ...current, [library.id]: value } })
  }

  const chooseGenre = (name: string) => {
    closeMenu()
    libraryCache.clear()
    if (genre === undefined) genreChoice.write(library.id, name)
    focusIndexRef.current = 0
    scrollOffsetRef.current = 0
    restorePositionRef.current = false
    setActiveGenre(name)
  }

  const rememberPlace = () =>
    libraryCache.write(cacheKey, {
      sortValue,
      genre: activeGenre,
      items,
      total,
      page: pageRef.current,
      focusIndex: focusIndexRef.current,
      scrollOffset: scrollOffsetRef.current,
    })

  const openMedia = (item: MediaItem) => {
    rememberPlace()
    onOpenMedia(item)
  }

  const openArtists = () => {
    rememberPlace()
    onOpenArtists?.()
  }

  const onFocusIndexChange = useCallback((index: number) => {
    focusIndexRef.current = index
  }, [])
  const onScrollOffsetChange = useCallback((offset: number) => {
    scrollOffsetRef.current = offset
  }, [])

  const overlay = menuOpen === 'sort' ? (
    <ChoiceSheet
      heading={t('tv.libraryMenuSort')}
      choices={sortModes.map((entry) => ({ value: entry.value, label: t(entry.label) }))}
      selected={sortValue}
      onSelect={chooseSort}
      onClose={closeMenu}
    />
  ) : menuOpen === 'genre' ? (
    <ChoiceSheet
      heading={t('metadataEditor.fieldGenres')}
      choices={[{ value: '', label: t('mediaList.allGenres') }, ...genres.map((genre) => ({ value: genre.name, label: genre.name }))]}
      selected={activeGenre}
      onSelect={chooseGenre}
      onClose={closeMenu}
    />
  ) : menuOpen === 'languages' ? (
    <LibraryLanguagesSheet
      audio={overrideValue('audio')}
      subtitle={overrideValue('subtitle')}
      onOpen={(kind) => {
        setMenuOpen(null)
        setLanguagePicker(kind)
      }}
      onClose={closeMenu}
    />
  ) : languagePicker ? (
    <LanguagePicker
      kind={languagePicker}
      variant="library"
      selected={overrideValue(languagePicker)}
      onSelect={(language) => void saveLibraryLanguage(languagePicker, language)}
      onClose={closeLanguagePicker}
    />
  ) : null

  return (
    <OverlayScreen overlay={overlay} style={styles.container}>
      <FocusRow style={styles.header}>
        <View style={styles.heading}>
          <Txt variant="display" numberOfLines={1}>
            {library.name}{' '}
            <Txt variant="secondary" tabular>
              {total > 0 ? countText(t, grouped ? 'titles' : libraryNoun(library.library_type), total) : ''}
            </Txt>
          </Txt>
        </View>
        <View style={styles.headerActions}>
          <NowPlayingChip />
          {onOpenArtists && library.library_type === 'music' && <FocusButton compact icon="people" label={t('mediaType.artists')} onPress={openArtists} />}
          <FocusButton compact opens label={t(mode.label)} onPress={() => openMenu('sort')} hasTVPreferredFocus={optionsRefocus && lastMenuRef.current === 'sort'} />
          {genres.length > 0 && (
            <FocusButton compact opens label={activeGenre || t('mediaList.allGenres')} onPress={() => openMenu('genre')} hasTVPreferredFocus={optionsRefocus && lastMenuRef.current === 'genre'} />
          )}
          {!square && (
            <IconButton icon="translate" size={dp(20)} diameter={dp(42)} onPress={() => openMenu('languages')} accessibilityLabel={t('userSettings.languages')} hasTVPreferredFocus={optionsRefocus && lastMenuRef.current === 'languages'} />
          )}
        </View>
      </FocusRow>
      {saveError !== '' && (
        <Txt variant="caption" color="error" style={styles.saveError}>
          {saveError}
        </Txt>
      )}

      {loading ? (
        <SkeletonGrid columns={COLUMNS} square={square} />
      ) : error !== '' && items.length === 0 ? (
        <ErrorView message={error} onRetry={retry} onBack={onBack} />
      ) : (
        <View style={styles.body}>
          <View style={styles.gridColumn}>
            {error !== '' && <ErrorView message={error} onRetry={retry} hasTVPreferredFocus={false} />}
            <PosterGrid
              ref={gridRef}
              items={items}
              columns={COLUMNS}
              rowHeight={rowHeight}
              square={square}
              badgeFor={badgeFor}
              watchedFor={watchedFor}
              extraData={summaries}
              progressFor={progressFor}
              initialIndex={restorePositionRef.current ? restored?.focusIndex : undefined}
              initialOffset={restorePositionRef.current ? restored?.scrollOffset : undefined}
              onFocusIndexChange={onFocusIndexChange}
              onScrollOffsetChange={onScrollOffsetChange}
              onEndReached={loadMore}
              onOpenMedia={openMedia}
              empty={
                <View style={styles.empty}>
                  <Txt variant="secondary">{t('grid.noMedia')}</Txt>
                  <FocusButton label={t('common.back')} onPress={onBack} hasTVPreferredFocus style={styles.onColumn} />
                </View>
              }
            />
          </View>
          {eager ? (
            <AlphabetBar availableLetters={availableLetters} onJump={jumpToLetter} />
          ) : (
            <View style={{ width: ALPHABET_BAR_WIDTH }} />
          )}
        </View>
      )}
    </OverlayScreen>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: pagePadding, paddingTop: space.xl },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.lg },
  heading: { flexShrink: 1, marginRight: space.xl },
  saveError: { marginBottom: space.md },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginRight: ALPHABET_BAR_WIDTH - focus.clearance },
  empty: { alignItems: 'flex-start', gap: space.lg },
  onColumn: { marginLeft: 0 },
  body: { flex: 1, flexDirection: 'row' },
  gridColumn: { flex: 1 },
})
