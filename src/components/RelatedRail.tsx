// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// "More like this" rail on the detail screens, filled with the titles the server scored closest

import { useEffect, useState } from 'react'
import { assetUrl, getRelatedMedia, MediaItem } from '../api'
import { t } from '../i18n'
import { space } from '../theme'
import { getCachedTVSettings } from '../appSettings'
import { usePlaybackSummaries } from '../hooks/usePlaybackSummaries'
import { hasSquareCover } from '../coverShape'
import { railPosterWidth } from '../layout'
import PosterCard from './PosterCard'
import Rail from './Rail'

export default function RelatedRail({
  mediaId,
  onOpenMedia,
  onItemFocus,
}: {
  mediaId: string
  onOpenMedia: (item: Pick<MediaItem, 'id' | 'title' | 'media_type'>) => void
  onItemFocus?: () => void
}) {
  const [items, setItems] = useState<MediaItem[]>([])
  const posterWidth = railPosterWidth(getCachedTVSettings().coverSizeStep)
  const { watchedFor, progressFor, summaries } = usePlaybackSummaries(items)

  useEffect(() => {
    let alive = true
    setItems([])
    getRelatedMedia(mediaId)
      .then((media) => {
        if (alive) setItems(media)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [mediaId])

  return (
    <Rail
      title={t('related.moreLikeThis')}
      data={items}
      itemWidth={posterWidth + space.md}
      extraData={summaries}
      keyExtractor={(item) => item.id}
      renderItem={(item) => (
        <PosterCard
          title={item.title}
          posterUrl={assetUrl(item.poster_url, 480, item.updated_at)}
          watched={watchedFor(item)}
          progress={progressFor(item)}
          width={posterWidth}
          square={hasSquareCover(item)}
          onPress={() => onOpenMedia(item)}
          onFocusChange={onItemFocus}
        />
      )}
    />
  )
}
