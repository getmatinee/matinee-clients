// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One frame cut out of a trickplay sheet, or a plain 16:9 frame while the sheet is not ready

import { useMemo } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import type { TrickplayPreview } from '../../../trickplay'
import { radius } from '../../theme'
import { useChrome } from './PlayerChrome'

export default function SpriteFrame({ preview, width, onBroken }: { preview: TrickplayPreview | null; width: number; onBroken?: (src: string) => void }) {
  const chrome = useChrome()
  const src = preview?.src
  const source = useMemo(() => (src ? { uri: src } : undefined), [src])
  const height = preview ? (width * preview.height) / preview.width : (width * 9) / 16
  return (
    <View style={[styles.frame, { width, height, backgroundColor: chrome.fill2 }]}>
      {preview ? (
        <Image
          source={source}
          fadeDuration={0}
          resizeMode="stretch"
          onError={() => { if (src) onBroken?.(src) }}
          style={{
            position: 'absolute',
            width: width * preview.columns,
            height: height * preview.rows,
            left: -width * preview.column,
            top: -height * preview.row,
          }}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: radius.badge },
})
