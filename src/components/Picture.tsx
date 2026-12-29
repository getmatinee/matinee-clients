// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Picture that fills its frame, or a large letter or the placeholder when there is none

import { Image, StyleSheet } from 'react-native'
import { usePictureRetry } from '../hooks/usePictureRetry'
import CoverPlaceholder from './CoverPlaceholder'
import Txt from './Txt'

export default function Picture({ uri, fallback, radius }: { uri?: string; fallback?: string; radius?: number }) {
  const retry = usePictureRetry(uri)
  if (uri && !retry.failed) {
    return <Image source={{ uri }} style={[styles.fill, radius != null && { borderRadius: radius }]} resizeMode="cover" onError={retry.onError} />
  }
  if (fallback == null) return <CoverPlaceholder />
  return (
    <Txt variant="numeral" color="textMuted">
      {fallback}
    </Txt>
  )
}

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
})
