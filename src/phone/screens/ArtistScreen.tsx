// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One music artist with portrait, TheAudioDB facts and biography, and the albums as a grid of covers

import { useEffect, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { getArtistAlbums, getMusicArtist, type MediaItem, type MusicArtist } from '../../api'
import { releaseYear } from '../../format'
import { t } from '../../i18n'
import type { RootScreenProps } from '../navigation'
import { openMedia } from '../openMedia'
import { space } from '../theme'
import HeroScreen, { useHeroBar } from '../components/HeroScreen'
import Screen from '../components/Screen'
import { GridSkeleton } from '../components/Skeleton'
import { ErrorState } from '../components/StateView'
import Txt from '../components/Txt'
import AudioHero, { ExpandableText, HeroFacts, audioHeroHeight } from '../components/audio/AudioHero'
import CoverGrid from '../components/audio/CoverGrid'
import { countText } from '../../countText'

export default function ArtistScreen({ route, navigation }: RootScreenProps<'Artist'>) {
  const { name } = route.params
  const { width } = useWindowDimensions()
  const bar = useHeroBar()
  const [albums, setAlbums] = useState<MediaItem[] | null>(null)
  const [artist, setArtist] = useState<MusicArtist | null>(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setFailed(false)
    getArtistAlbums(name)
      .then((list) => {
        if (!cancelled) setAlbums(list)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false)
      })
    getMusicArtist(name)
      .then((found) => {
        if (!cancelled) setArtist(found)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [name, attempt])

  const retry = () => {
    setAlbums(null)
    setAttempt((n) => n + 1)
  }

  if (failed && albums === null) {
    return (
      <Screen scroll={false}>
        <ErrorState message={t('artist.loadFailed')} onRetry={retry} />
      </Screen>
    )
  }

  const cover = albums?.find((album) => album.poster_url)
  const lifespan = artist?.formed_year
    ? t('artists.formed', { year: artist.formed_year })
    : artist?.born_year
      ? t('artists.born', { year: artist.born_year })
      : null

  return (
    <View style={styles.root}>
      <HeroScreen
        title={artist?.name || name}
        heroHeight={audioHeroHeight(width, bar)}
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true)
          setAttempt((n) => n + 1)
        }}
      >
        <AudioHero
          title={artist?.name || name}
          coverPath={artist?.thumb_url || cover?.poster_url}
          coverVersion={artist?.thumb_url ? undefined : cover?.updated_at}
          round
        >
          <HeroFacts
            facts={[
              albums !== null && countText(t, 'albums', albums.length),
              artist?.country,
              lifespan,
              artist?.died_year ? t('artists.died', { year: artist.died_year }) : null,
              artist?.genre,
            ]}
          />
        </AudioHero>
        {artist?.biography ? <ExpandableText text={artist.biography} /> : null}
        <View style={styles.albums}>
          {albums === null ? (
            <GridSkeleton shape="cover" />
          ) : albums.length === 0 ? (
            <Txt variant="secondary" style={styles.empty}>{t('artist.noAlbums')}</Txt>
          ) : (
            <CoverGrid items={albums} subtitleOf={(album) => releaseYear(album.release_date) || undefined} onOpen={(album) => openMedia(navigation, album)} />
          )}
        </View>
      </HeroScreen>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  albums: { marginTop: space.xl },
  empty: { paddingHorizontal: space.lg, textAlign: 'center' },
})
