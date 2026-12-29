// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Trailers and extras as cards. The TV has no browser, so the trailer is a QR code, which kids mode hides

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { assetUrl, getTitleExtras } from '../api'
import { NO_EXTRAS, trailerSite, type MediaExtra, type TitleExtras } from '../extras'
import { formatDuration } from '../format'
import { t } from '../i18n'
import { EXTRA_KIND_LABELS, extraTiles, type ExtraTile } from '../phone/components/video/extraTiles'
import { dp } from '../scale'
import { colors, focus, innerRadius, radius, space } from '../theme'
import { useFocusPulse } from '../hooks/useFocusPulse'
import { useFocusState } from '../hooks/useFocusState'
import Dialog from './Dialog'
import FocusButton from './FocusButton'
import FocusPressable from './FocusPressable'
import QRCode from './QRCode'
import Rail from './Rail'
import Txt from './Txt'

const CARD_WIDTH = dp(256)
const cardHeight = Math.round((CARD_WIDTH * 9) / 16)

function extraLabel(extra: MediaExtra): string {
  return extra.title.trim() || t(EXTRA_KIND_LABELS[extra.extraType])
}

const tileKey = (tile: ExtraTile) => (tile.kind === 'extra' ? tile.extra.id : tile.url)

export default function ExtrasRail({
  mediaId,
  artwork,
  version,
  onPlay,
  onOpenTrailer,
  onItemFocus,
  focusTrailer = false,
}: {
  mediaId: string
  artwork?: string
  version?: string
  onPlay: (extra: MediaExtra, label: string) => void
  onOpenTrailer: (url: string) => void
  onItemFocus?: () => void
  focusTrailer?: boolean
}) {
  const [extras, setExtras] = useState<TitleExtras>(NO_EXTRAS)

  useEffect(() => {
    let alive = true
    setExtras(NO_EXTRAS)
    getTitleExtras(mediaId)
      .then((answer) => {
        if (alive) setExtras(answer)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [mediaId])

  const tiles = useMemo(() => extraTiles(extras, false), [extras])
  const backdrop = assetUrl(artwork, 480, version)

  return (
    <Rail
      title={t('extras.heading')}
      data={tiles}
      itemWidth={CARD_WIDTH + space.md}
      initialFocus={focusTrailer}
      initialIndex={focusTrailer ? tiles.length - 1 : undefined}
      keyExtractor={tileKey}
      renderItem={(tile, _index, preferredFocus) =>
        tile.kind === 'extra' ? (
          <ExtraCard
            label={extraLabel(tile.extra)}
            duration={tile.extra.durationSeconds ? formatDuration(tile.extra.durationSeconds) : undefined}
            still={assetUrl(tile.extra.stillUrl, 480)}
            backdrop={backdrop}
            onPress={() => onPlay(tile.extra, extraLabel(tile.extra))}
            onFocus={onItemFocus}
            hasTVPreferredFocus={preferredFocus}
          />
        ) : (
          <ExtraCard
            label={t('extras.watchTrailerOn', { site: trailerSite(tile.url) })}
            backdrop={backdrop}
            qr={tile.url}
            onPress={() => onOpenTrailer(tile.url)}
            onFocus={onItemFocus}
            hasTVPreferredFocus={preferredFocus}
          />
        )
      }
    />
  )
}

// The extra's own still first, the title's artwork where it has none or the still fails, and never a picture from the trailer's site
function ExtraCard({
  label,
  duration,
  still,
  backdrop,
  qr,
  onPress,
  onFocus,
  hasTVPreferredFocus,
}: {
  label: string
  duration?: string
  still?: string
  backdrop?: string
  qr?: string
  onPress: () => void
  onFocus?: () => void
  hasTVPreferredFocus: boolean
}) {
  const { focused, onFocus: markFocused, onBlur } = useFocusState()
  const [stillFailed, setStillFailed] = useState(false)
  const picture = still && !stillFailed ? still : backdrop
  return (
    <View style={styles.cell}>
      <FocusPressable
        scale={focus.cardScale}
        glowRadius={radius.sm}
        clearance={0}
        onPress={onPress}
        onFocus={() => {
          markFocused()
          onFocus?.()
        }}
        onBlur={onBlur}
        hasTVPreferredFocus={hasTVPreferredFocus}
        accessibilityLabel={duration ? `${label}, ${duration}` : label}
        style={styles.card}
      >
        <View style={styles.art}>
          {picture ? (
            <Image
              source={{ uri: picture }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              onError={picture === still ? () => setStillFailed(true) : undefined}
            />
          ) : null}
          <View style={[styles.scrim, picture === still && styles.scrimLight]} />
          <View style={styles.center}>
            {qr ? (
              <QRCode value={qr} size={cardHeight - 2 * space.md} />
            ) : (
              <View style={styles.play}>
                <MaterialIcons name="play-arrow" size={dp(26)} color={colors.text} />
              </View>
            )}
          </View>
          {duration ? (
            <View style={styles.duration}>
              <Txt variant="caption" color="text" tabular>
                {duration}
              </Txt>
            </View>
          ) : null}
        </View>
      </FocusPressable>
      <Txt variant="caption" color={focused ? 'primaryLight' : 'text'} numberOfLines={1} style={styles.label}>
        {label}
      </Txt>
    </View>
  )
}

// The provider trailer opened large enough to scan from the sofa, and the card it came from takes the focus back once it closes
export function useTrailerDialog(): { open: (url: string) => void; dialog: ReactNode; refocus: boolean } {
  const [url, setUrl] = useState<string | null>(null)
  const [refocus, pulse] = useFocusPulse()
  const close = useCallback(() => {
    setUrl(null)
    pulse()
  }, [pulse])
  const dialog = url ? (
    <Dialog
      title={t('extras.watchTrailerOn', { site: trailerSite(url) })}
      onBack={close}
      actions={<FocusButton label={t('common.close')} onPress={close} hasTVPreferredFocus />}
    >
      <View style={styles.bigCode}>
        <QRCode value={url} size={dp(220)} />
      </View>
    </Dialog>
  ) : null
  return { open: setUrl, dialog, refocus }
}

const styles = StyleSheet.create({
  cell: { width: CARD_WIDTH, marginRight: space.md },
  card: { width: CARD_WIDTH, height: cardHeight, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surface },
  art: { ...StyleSheet.absoluteFill, borderRadius: innerRadius(radius.sm), overflow: 'hidden' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay },
  scrimLight: { backgroundColor: colors.scrim },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: dp(48),
    height: dp(48),
    borderRadius: dp(24),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
  },
  duration: {
    position: 'absolute',
    right: dp(6),
    bottom: dp(6),
    paddingHorizontal: space.sm,
    paddingVertical: dp(2),
    borderRadius: radius.sm,
    backgroundColor: colors.panel,
  },
  label: { marginTop: space.xs },
  bigCode: { marginTop: space.lg },
})
