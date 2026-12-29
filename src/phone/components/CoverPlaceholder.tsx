// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Grey Matinee mark that fills a cover frame without a picture, with "No image" under it once the frame is wide enough

import { useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import { COVER_MARK_OPACITY, coverMark } from '../../coverMark'
import { t } from '../../i18n'
import { space } from '../theme'
import { useColors } from '../ThemeContext'
import Txt from './Txt'

const MARK = require('../../../assets/cover-mark.png')

export default function CoverPlaceholder({ width, height, markOnly = false }: { width?: number; height?: number; markOnly?: boolean }) {
  const colors = useColors()
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null)
  const frame = measured ?? (width && height ? { width, height } : null)
  const look = frame ? coverMark(frame.width, frame.height) : null
  return (
    <View
      style={styles.fill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => {
        const next = event.nativeEvent.layout
        setMeasured((current) => (current?.width === next.width && current.height === next.height ? current : { width: next.width, height: next.height }))
      }}
    >
      {look ? (
        <>
          <Image source={MARK} resizeMode="contain" style={{ width: look.width, height: look.height, tintColor: colors.text, opacity: COVER_MARK_OPACITY }} />
          {look.label && !markOnly ? <Txt variant="caption" numberOfLines={1} style={styles.label}>{t('common.noImage')}</Txt> : null}
        </>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  label: { marginTop: space.xs, paddingHorizontal: space.xs, textAlign: 'center' },
})
