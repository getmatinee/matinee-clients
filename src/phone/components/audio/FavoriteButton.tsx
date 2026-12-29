// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Heart toggle for one music track. Feather draws no filled heart, so this one glyph comes from Material Icons

import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { Pressable, StyleSheet } from 'react-native'
import { toggleTrackFavorite, useIsFavoriteTrack } from '../../../audio'
import { t } from '../../../i18n'
import { showToast } from '../../feedback'
import { toggleHaptic } from '../../haptics'
import { hitSlop, radius } from '../../theme'
import { useColors } from '../../ThemeContext'
import { ripples } from '../Button'

export default function FavoriteButton({ mediaFileId, size = 22 }: { mediaFileId: string; size?: number }) {
  const colors = useColors()
  const favorite = useIsFavoriteTrack(mediaFileId)
  const onPress = () => {
    toggleHaptic(!favorite)
    toggleTrackFavorite(mediaFileId).catch(() => showToast(t('favorites.updateFailed'), 'error'))
  }
  return (
    <Pressable
      onPress={onPress}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={favorite ? t('favorites.remove') : t('favorites.add')}
      accessibilityState={{ selected: favorite }}
      android_ripple={{ color: colors.fill3, borderless: true, radius: 22 }}
      style={({ pressed }) => [styles.base, pressed && !ripples && { backgroundColor: colors.fill3 }]}
    >
      <MaterialIcons name={favorite ? 'favorite' : 'favorite-border'} size={size} color={favorite ? colors.primaryText : colors.textMuted} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
})
