// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The tiles of the trailers and extras rail and the player route an extra opens with

import type { MediaExtra, TitleExtras } from '../../../extras'
import type { RootStackParamList } from '../../navigation'

export const EXTRA_KIND_LABELS: Record<MediaExtra['extraType'], string> = {
  trailer: 'extras.type.trailer',
  featurette: 'extras.type.featurette',
  behind_the_scenes: 'extras.type.behind_the_scenes',
  deleted_scene: 'extras.type.deleted_scene',
  interview: 'extras.type.interview',
  scene: 'extras.type.scene',
  short: 'extras.type.short',
  other: 'extras.type.other',
}

export type ExtraTile = { kind: 'extra'; extra: MediaExtra } | { kind: 'trailer'; url: string }

// The provider link comes last, after the files the server has. The TV has no player for it and passes embeds as false, which leaves the link out in Kids mode
export function extraTiles(extras: TitleExtras, embeds = true): ExtraTile[] {
  const tiles: ExtraTile[] = extras.extras.map((extra) => ({ kind: 'extra', extra }))
  if (extras.trailerUrl && (embeds || !extras.trailerInAppOnly)) tiles.push({ kind: 'trailer', url: extras.trailerUrl })
  return tiles
}

// No film, series or parts, so the player never resumes it, never looks for a next episode and never offers a download
export function extraPlayerParams(extra: MediaExtra, label: string): RootStackParamList['Player'] {
  return { mediaFileId: extra.id, title: label, extra: true }
}
