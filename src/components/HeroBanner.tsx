// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Home hero, a backdrop that stays behind the page while focus moves and the title, meta line and overview of the focused title

import { StyleSheet, View } from 'react-native'
import { t } from '../i18n'
import type { HeroTitleRole } from '../layout'
import { space } from '../theme'
import BackdropScrim from './BackdropScrim'
import { CrossFadeImage, Fade } from './motion'
import { MetaRow, MetaText, RatingBadge } from './MetaRow'
import Txt from './Txt'

// blurred marks a poster used in place of a missing backdrop. An episode code replaces the runtime
export interface HeroItem {
  title: string
  backdropUrl: string
  blurred?: boolean
  eyebrow?: string
  year?: string
  runtimeMinutes?: number
  episode?: string
  rating?: number
  minutesLeft?: number
  overview?: string
}

const POSTER_BLUR = 18
const DIMMED = 0.35

export function HeroBackdrop({ item, height, dimmed = false }: { item: HeroItem; height: number; dimmed?: boolean }) {
  return (
    <Fade visible={!dimmed} floor={DIMMED} layered pointerEvents="none" style={[styles.backdrop, { height }]}>
      <CrossFadeImage uri={item.backdropUrl} blurRadius={item.blurred ? POSTER_BLUR : 0} kenBurns />
      <BackdropScrim fadeFrom={0.45} top />
    </Fade>
  )
}

// The title role and the overview lines come from the room the home page measured for the text
export function HeroDetails({
  item,
  titleRole = 'hero',
  overviewLines = 2,
}: {
  item: HeroItem
  titleRole?: HeroTitleRole
  overviewLines?: number
}) {
  const runtime = !item.episode && item.runtimeMinutes ? t('detailCommon.minutes', { count: item.runtimeMinutes }) : ''
  return (
    <View style={styles.details}>
      {item.eyebrow ? (
        <Txt variant="label" weight="semibold" color="primaryLight" numberOfLines={1}>
          {item.eyebrow}
        </Txt>
      ) : null}
      <Txt variant={titleRole} numberOfLines={1}>
        {item.title}
      </Txt>
      <MetaRow>
        {item.year ? <MetaText>{item.year}</MetaText> : null}
        {item.episode ? <MetaText>{item.episode}</MetaText> : null}
        {runtime ? <MetaText>{runtime}</MetaText> : null}
        {item.rating != null && item.rating > 0 ? <RatingBadge value={item.rating} /> : null}
        {item.minutesLeft ? <MetaText>{t('detailCommon.remaining', { minutes: item.minutesLeft })}</MetaText> : null}
      </MetaRow>
      {item.overview && overviewLines > 0 ? (
        <Txt variant="secondary" numberOfLines={overviewLines} style={styles.overview}>
          {item.overview}
        </Txt>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0 },
  details: { gap: space.sm },
  overview: { marginTop: space.xs },
})
