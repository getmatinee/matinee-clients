// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Head-picture cards of a title's cast that open an actor's filmography

import { useEffect, useMemo, useState } from 'react'
import { CastEntry, getMediaCast } from '../api'
import EntityRail, { type EntityCard } from './EntityRail'

export function personCard(member: CastEntry): EntityCard {
  return { key: member.person_id, name: member.name, picture: member.profile_url, caption: member.character }
}

export default function CastRail({
  mediaId,
  title,
  onOpenPerson,
  onItemFocus,
}: {
  mediaId: string
  title: string
  onOpenPerson: (personId: string) => void
  onItemFocus?: () => void
}) {
  const [cast, setCast] = useState<CastEntry[]>([])

  useEffect(() => {
    let alive = true
    getMediaCast(mediaId)
      .then((members) => {
        if (alive) setCast(members)
      })
      .catch(() => {
        if (alive) setCast([])
      })
    return () => {
      alive = false
    }
  }, [mediaId])

  const cards = useMemo(() => cast.map(personCard), [cast])
  return <EntityRail title={title} cards={cards} shape="portrait" onOpen={onOpenPerson} onItemFocus={onItemFocus} />
}
