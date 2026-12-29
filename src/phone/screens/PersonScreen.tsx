// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Person page with portrait, life facts and biography, then every local movie or series they appear in

import { useEffect, useState } from 'react'
import { Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getPerson, type MediaItem } from '../../api'
import { apiErrorStatus } from '../../apiError'
import { getLanguageTag, t } from '../../i18n'
import { ageOn } from '../../personAge'
import type { PersonDetail } from '../api/video'
import { countText } from '../../countText'
import type { RootScreenProps } from '../navigation'
import { openMedia } from '../openMedia'
import { space } from '../theme'
import { GRID_GAP, gridCellWidth, gridColumns } from '../components/browse/model'
import Appear from '../components/Appear'
import Artwork from '../components/Artwork'
import HeroScreen, { useHeroBar } from '../components/HeroScreen'
import MediaCard from '../components/MediaCard'
import Screen from '../components/Screen'
import { DetailSkeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateView'
import Txt from '../components/Txt'

import Overview from '../components/video/Overview'

const PORTRAIT_WIDTH = 120

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(getLanguageTag(), { dateStyle: 'long', timeZone: 'UTC' })
}

function Link({ label, url }: { label: string; url: string }) {
  return (
    <Pressable onPress={() => void Linking.openURL(url).catch(() => {})} accessibilityRole="link" style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <Txt variant="secondary" color="primaryText">{label}</Txt>
    </Pressable>
  )
}

export default function PersonScreen({ route, navigation }: RootScreenProps<'Person'>) {
  const { personId } = route.params
  const { width } = useWindowDimensions()
  const bar = useHeroBar()
  const insets = useSafeAreaInsets()
  const [person, setPerson] = useState<PersonDetail | null>(null)
  const [media, setMedia] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setFailed(false)
    getPerson(personId)
      .then((data) => {
        if (!alive) return
        setPerson((data.person as PersonDetail | undefined) ?? null)
        setMedia(data.media)
      })
      .catch((err) => {
        if (!alive) return
        setPerson(null)
        setMedia([])
        setFailed(apiErrorStatus(err) !== 404)
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [personId, attempt])

  if (loading) {
    return (
      <HeroScreen title="" heroHeight={0} artwork={false}>
        <DetailSkeleton />
      </HeroScreen>
    )
  }
  if (!person) {
    return (
      <Screen title="">
        {failed
          ? <ErrorState message={t('personDetail.loadFailed')} onRetry={() => setAttempt((n) => n + 1)} />
          : <EmptyState art="noResults" title={t('personDetail.notFound')} />}
      </Screen>
    )
  }

  const age = person.birthday ? ageOn(person.birthday, person.deathday) : null
  const tile = gridCellWidth(width, gridColumns(width, 'poster'))

  return (
    <HeroScreen title={person.name} heroHeight={bar + PORTRAIT_WIDTH} artwork={false}>
      <Appear>
        <View style={[styles.head, { paddingTop: bar + space.sm, paddingLeft: insets.left + space.lg, paddingRight: insets.right + space.lg }]}>
          <Artwork path={person.profile_url} title={person.name} shape="poster" width={PORTRAIT_WIDTH} />
          <View style={styles.facts}>
            <Txt variant="displayCompact" accessibilityRole="header" numberOfLines={4}>{person.name}</Txt>
            <View>
              {person.birthday ? <Txt variant="secondary">{t('personDetail.born', { date: formatDate(person.birthday) })}</Txt> : null}
              {person.deathday ? <Txt variant="secondary">{t('personDetail.died', { date: formatDate(person.deathday) })}</Txt> : null}
              {age !== null ? <Txt variant="secondary">{t('personDetail.age', { age })}</Txt> : null}
              {person.place_of_birth ? <Txt variant="secondary">{person.place_of_birth}</Txt> : null}
            </View>
            {person.imdb_id || person.homepage ? (
              <View style={styles.links}>
                {person.imdb_id ? <Link label="IMDb" url={`https://www.imdb.com/name/${person.imdb_id}`} /> : null}
                {person.homepage ? <Link label={t('common.website')} url={person.homepage} /> : null}
              </View>
            ) : null}
          </View>
        </View>
        <View style={styles.overview}>
          <Overview text={person.biography} />
        </View>
        <View style={styles.titles}>
          <Txt variant="section" accessibilityRole="header">
            {countText(t, 'titles', media.length)}
          </Txt>
          <View style={styles.grid}>
            {media.map((item) => (
              <MediaCard
                key={item.id}
                title={item.title}
                path={item.poster_url}
                version={item.updated_at}
                width={tile}
                onPress={() => openMedia(navigation, item)}
              />
            ))}
          </View>
        </View>
      </Appear>
    </HeroScreen>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  facts: { flex: 1, gap: space.sm },
  links: { flexDirection: 'row', gap: space.lg },
  link: { paddingVertical: space.md, marginVertical: -space.md },
  pressed: { opacity: 0.6 },
  overview: { paddingHorizontal: space.lg, paddingTop: space.lg },
  titles: { gap: space.md, paddingHorizontal: space.lg, paddingTop: space.xl },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },
})
