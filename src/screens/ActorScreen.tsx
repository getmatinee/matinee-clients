// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Actor filmography that shows everything in the libraries this person appears in

import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { assetUrl, getPerson, MediaItem, Person } from '../api'
import { getLanguageTag, t } from '../i18n'
import { ageOn } from '../personAge'
import { space } from '../theme'
import ErrorView from '../components/ErrorView'
import PosterGrid from '../components/PosterGrid'
import ProfileHeader, { ProfileTitleRow } from '../components/ProfileHeader'
import { SkeletonGrid } from '../components/Skeleton'
import { MetaText } from '../components/MetaRow'
import { useGridLayout, useGridRestore } from '../hooks/useGridScreen'
import { usePlaybackSummaries } from '../hooks/usePlaybackSummaries'
import { makeScreenCache } from '../screenCache'
import { pagePadding } from '../layout'

const actorCacheStore = makeScreenCache<string, {
  person: Person
  media: MediaItem[]
  focusIndex: number
}>()

export default function ActorScreen({
  personId,
  onBack,
  onOpenMedia,
}: {
  personId: string
  onBack: () => void
  onOpenMedia: (item: MediaItem) => void
}) {
  const { columns, rowHeight } = useGridLayout(false)
  const { restored, initialIndex, onFocusIndexChange, remember } = useGridRestore(actorCacheStore, personId)
  const [person, setPerson] = useState<Person | null>(restored?.person ?? null)
  const [media, setMedia] = useState<MediaItem[]>(restored?.media ?? [])
  const [loading, setLoading] = useState(restored == null)
  const [attempt, setAttempt] = useState(0)
  const { watchedFor, progressFor, summaries } = usePlaybackSummaries(media)

  useEffect(() => {
    if (restored && attempt === 0) return
    let alive = true
    setLoading(true)
    getPerson(personId)
      .then((data) => {
        if (!alive) return
        setPerson(data.person)
        setMedia(data.media)
      })
      .catch(() => {
        if (alive) setPerson(null)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personId, attempt])

  const openMedia = (item: MediaItem) => {
    if (person) remember({ person, media })
    onOpenMedia(item)
  }

  if (!loading && !person) {
    return <ErrorView message={t('common.error')} onRetry={() => setAttempt((n) => n + 1)} onBack={onBack} fill />
  }

  const age = person?.birthday ? ageOn(person.birthday, person.deathday) : null
  const formatDate = (value: string) => new Date(value).toLocaleDateString(getLanguageTag(), { dateStyle: 'long', timeZone: 'UTC' })

  return (
    <View style={styles.container}>
      <ProfileTitleRow onBack={onBack} empty={!loading && media.length === 0} />
      {loading || !person ? (
        <SkeletonGrid columns={columns} />
      ) : (
        <PosterGrid
          header={
            <ProfileHeader name={person.name} imageUrl={assetUrl(person.profile_url, 240)} biography={person.biography} heading={t('search.sectionTitles')} count={media.length}>
              {person.birthday && <MetaText>{t('personDetail.born', { date: formatDate(person.birthday) })}</MetaText>}
              {person.deathday && <MetaText>{t('personDetail.died', { date: formatDate(person.deathday) })}</MetaText>}
              {age != null && <MetaText>{t('personDetail.age', { age })}</MetaText>}
              {person.place_of_birth ? <MetaText>{person.place_of_birth}</MetaText> : null}
            </ProfileHeader>
          }
          items={media}
          columns={columns}
          rowHeight={rowHeight}
          watchedFor={watchedFor}
          extraData={summaries}
          progressFor={progressFor}
          initialIndex={initialIndex}
          onFocusIndexChange={onFocusIndexChange}
          onOpenMedia={openMedia}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: pagePadding, paddingTop: space.xl },
})
