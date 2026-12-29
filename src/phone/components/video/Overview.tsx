// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Overview, biography or episode text clamped to a few lines. A tap on text that was actually cut opens it, and a second tap clamps it again

import { useState } from 'react'
import { Pressable, StyleSheet, type LayoutChangeEvent } from 'react-native'
import { t } from '../../../i18n'
import { space } from '../../theme'
import Txt from '../Txt'

const heightOf = (event: LayoutChangeEvent) => event.nativeEvent.layout.height

interface Options {
  lines?: number
  variant?: 'body' | 'secondary'
  toggleLabel?: boolean
  onLongPress?: () => void
}

// onLongPress keeps the long press of a row the text sits in, which the text would otherwise swallow once it can be tapped
export default function Overview({ text, ...options }: Options & { text?: string | null }) {
  const body = text?.trim() ?? ''
  // The key starts every text with its own measurement, because a text that clamps to the height of the one before reports no new layout
  return body ? <Clamped key={body} body={body} {...options} /> : null
}

function Clamped({ body, lines = 4, variant = 'body', toggleLabel = true, onLongPress }: Options & { body: string }) {
  const [open, setOpen] = useState(false)
  const [clampedHeight, setClampedHeight] = useState<number | null>(null)
  const [fullHeight, setFullHeight] = useState<number | null>(null)

  const clipped = clampedHeight != null && fullHeight != null && fullHeight > clampedHeight + 1
  return (
    <Pressable
      disabled={!clipped}
      accessible={clipped}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen((value) => !value)}
      onLongPress={onLongPress}
      style={styles.block}
    >
      <Txt
        variant={variant}
        color="textMuted"
        numberOfLines={open ? undefined : lines}
        onLayout={open ? undefined : (event) => setClampedHeight(heightOf(event))}
      >
        {body}
      </Txt>
      {/* Only an unclamped invisible copy reports how tall the whole text is */}
      {fullHeight == null ? (
        <Txt
          variant={variant}
          style={styles.measure}
          onLayout={(event) => setFullHeight(heightOf(event))}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {body}
        </Txt>
      ) : null}
      {clipped && toggleLabel ? <Txt variant="label" color="primaryText">{open ? t('common.showLess') : t('common.showMore')}</Txt> : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  block: { gap: space.xs },
  measure: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
})
