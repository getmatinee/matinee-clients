// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One audiobook series as a square grid of its books

import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { getAudiobooks, MediaItem } from '../api'
import { space } from '../theme'
import ErrorView from '../components/ErrorView'
import FocusButton from '../components/FocusButton'
import FocusRow from '../components/FocusRow'
import NowPlayingChip from '../components/NowPlayingChip'
import PosterGrid from '../components/PosterGrid'
import { SkeletonGrid } from '../components/Skeleton'
import { useGridLayout, useGridRestore } from '../hooks/useGridScreen'
import { usePlaybackSummaries } from '../hooks/usePlaybackSummaries'
import { pagePadding } from '../layout'
import { dp } from '../scale'
import { makeScreenCache } from '../screenCache'
import { t } from '../i18n'
import Txt from '../components/Txt'
import { countText } from '../countText'

const seriesCacheStore = makeScreenCache<string, { books: MediaItem[]; focusIndex: number }>()

export default function BookSeriesScreen({
  seriesName,
  libraryId,
  onBack,
  onOpenMedia,
}: {
  seriesName: string
  libraryId?: string
  onBack: () => void
  onOpenMedia: (item: MediaItem) => void
}) {
  const { columns, rowHeight } = useGridLayout(true)
  const { restored, initialIndex, onFocusIndexChange, remember } = useGridRestore(seriesCacheStore, seriesName)
  const [books, setBooks] = useState<MediaItem[]>(restored?.books ?? [])
  const [loading, setLoading] = useState(restored == null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { watchedFor, progressFor, summaries } = usePlaybackSummaries(books)

  useEffect(() => {
    if (restored && attempt === 0) return
    let alive = true
    setLoading(true)
    setError('')
    getAudiobooks({ bookSeries: seriesName, libraryId, sort: 'book_number', order: 'asc', limit: 500 })
      .then((data) => {
        if (alive) setBooks(data.media)
      })
      .catch((err: any) => {
        if (alive) setError(err?.message || t('common.error'))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesName, libraryId, attempt])

  const openMedia = (item: MediaItem) => {
    remember({ books })
    onOpenMedia(item)
  }

  if (error !== '') {
    return <ErrorView message={error} onRetry={() => setAttempt((n) => n + 1)} onBack={onBack} fill />
  }

  return (
    <View style={styles.container}>
      <FocusRow style={styles.header}>
        <View style={styles.heading}>
          <Txt variant="secondary">{t('audiobooks.series')}</Txt>
          <Txt variant="display" numberOfLines={1} style={styles.title}>
            {seriesName}{' '}
            <Txt variant="secondary" tabular>
              {books.length > 0 ? countText(t, 'titles', books.length) : ''}
            </Txt>
          </Txt>
        </View>
        <NowPlayingChip />
      </FocusRow>

      {loading ? (
        <SkeletonGrid columns={columns} square />
      ) : (
        <PosterGrid
          items={books}
          columns={columns}
          rowHeight={rowHeight}
          square
          watchedFor={watchedFor}
          extraData={summaries}
          progressFor={progressFor}
          initialIndex={initialIndex}
          onFocusIndexChange={onFocusIndexChange}
          onOpenMedia={openMedia}
          empty={
            <View style={styles.empty}>
              <Txt variant="secondary">{t('grid.noMedia')}</Txt>
              <FocusButton label={t('common.back')} onPress={onBack} hasTVPreferredFocus style={styles.onColumn} />
            </View>
          }
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: pagePadding, paddingTop: space.xl },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.lg },
  heading: { flexShrink: 1, marginRight: space.xl },
  title: { marginTop: dp(2) },
  empty: { alignItems: 'flex-start', gap: space.lg },
  onColumn: { marginLeft: 0 },
})
