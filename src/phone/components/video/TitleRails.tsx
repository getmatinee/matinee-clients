// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Cast and related titles under a movie or series, each a rail that leaves the page out when the server has nothing

import { useEffect, useState } from 'react'
import { StackActions, useNavigation, type NavigationProp } from '@react-navigation/native'
import { getMediaCast, getRelatedMedia, type CastEntry, type MediaItem } from '../../../api'
import { t } from '../../../i18n'
import type { RootStackParamList } from '../../navigation'
import { openMedia } from '../../openMedia'
import { cardWidth } from '../../theme'
import { videoCard } from '../browse/model'
import MediaCard from '../MediaCard'
import Rail from '../Rail'

function useLoaded<T>(load: () => Promise<T[]>, key: string, enabled: boolean): T[] {
  const [items, setItems] = useState<T[]>([])
  useEffect(() => {
    setItems([])
    if (!enabled) return
    let alive = true
    load().then((next) => { if (alive) setItems(next) }).catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])
  return items
}

// Related titles stack on top, since navigate onto the route already showing would only swap its parameters
function pushing(navigation: NavigationProp<RootStackParamList>): NavigationProp<RootStackParamList> {
  const navigate = (name: keyof RootStackParamList, params?: object) => navigation.dispatch(StackActions.push(name, params))
  return { ...navigation, navigate } as NavigationProp<RootStackParamList>
}

export function CastRail({ mediaId, enabled = true }: { mediaId: string; enabled?: boolean }) {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const cast = useLoaded<CastEntry>(() => getMediaCast(mediaId), mediaId, enabled)
  return (
    <Rail
      title={t('mediaExtra.cast')}
      items={cast}
      keyOf={(member) => member.person_id}
      renderItem={(member) => (
        <MediaCard
          title={member.name}
          subtitle={member.character}
          path={member.profile_url}
          shape="round"
          width={cardWidth.person}
          onPress={() => navigation.navigate('Person', { personId: member.person_id })}
        />
      )}
    />
  )
}

export function RelatedRail({ mediaId, enabled = true }: { mediaId: string; enabled?: boolean }) {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const related = useLoaded<MediaItem>(() => getRelatedMedia(mediaId), mediaId, enabled)
  return (
    <Rail
      title={t('related.moreLikeThis')}
      items={related}
      keyOf={(item) => item.id}
      renderItem={(item) => (
        <MediaCard
          title={item.title}
          path={item.poster_url}
          version={item.updated_at}
          {...videoCard(item)}
          onPress={() => openMedia(pushing(navigation), item)}
        />
      )}
    />
  )
}
