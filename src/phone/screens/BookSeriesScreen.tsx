// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One audiobook series under its pinned cover or that of its first book, with the books in series order

import { useEffect, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import type { MediaItem } from '../../api'
import { releaseYear } from '../../format'
import { t } from '../../i18n'
import { getBookSeriesCover, getSeriesBooks } from '../api/audio'
import type { RootScreenProps } from '../navigation'
import { openMedia } from '../openMedia'
import { space } from '../theme'
import HeroScreen, { useHeroBar } from '../components/HeroScreen'
import Screen from '../components/Screen'
import { GridSkeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateView'
import AudioHero, { HeroFacts, audioHeroHeight } from '../components/audio/AudioHero'
import CoverGrid from '../components/audio/CoverGrid'
import { countText } from '../../countText'

export default function BookSeriesScreen({ route, navigation }: RootScreenProps<'BookSeries'>) {
  const { name, libraryId } = route.params
  const { width } = useWindowDimensions()
  const bar = useHeroBar()
  const [books, setBooks] = useState<MediaItem[] | null>(null)
  const [pinnedCover, setPinnedCover] = useState('')
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setFailed(false)
    getSeriesBooks(name, libraryId)
      .then((list) => {
        if (!cancelled) setBooks(list)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false)
      })
    getBookSeriesCover(name, libraryId)
      .then((cover) => {
        if (!cancelled) setPinnedCover(cover)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [name, libraryId, attempt])

  if (failed && books === null) {
    return (
      <Screen scroll={false}>
        <ErrorState
          message={t('bookSeries.loadFailed')}
          onRetry={() => {
            setBooks(null)
            setAttempt((n) => n + 1)
          }}
        />
      </Screen>
    )
  }

  if (books?.length === 0) {
    return (
      <Screen scroll={false}>
        <EmptyState art="noResults" title={t('bookSeries.notFound')} />
      </Screen>
    )
  }

  const firstCover = books?.find((book) => book.poster_url)
  return (
    <View style={styles.root}>
      <HeroScreen
        title={name}
        heroHeight={audioHeroHeight(width, bar)}
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true)
          setAttempt((n) => n + 1)
        }}
      >
        <AudioHero
          title={name}
          coverPath={pinnedCover || firstCover?.poster_url}
          coverVersion={pinnedCover ? undefined : firstCover?.updated_at}
        >
          {books ? <HeroFacts facts={[countText(t, 'books', books.length)]} /> : null}
        </AudioHero>
        <View style={styles.books}>
          {books === null ? (
            <GridSkeleton shape="cover" />
          ) : (
            <CoverGrid
              items={books}
              subtitleOf={(book) => (book.book_number ? `#${book.book_number}` : releaseYear(book.release_date) || undefined)}
              onOpen={(book) => openMedia(navigation, book, libraryId)}
            />
          )}
        </View>
      </HeroScreen>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  books: { marginTop: space.xl },
})
