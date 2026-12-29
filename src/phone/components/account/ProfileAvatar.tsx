// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Round avatar of an account, its profile picture or its initials in its fixed brand colour, the same in "Who is watching?" and on More

import { Image, StyleSheet, View } from 'react-native'
import { usePictureRetry } from '../../../hooks/usePictureRetry'
import { profileColor, profileInitials } from '../../../profiles'
import { radius } from '../../theme'
import { useColors } from '../../ThemeContext'
import Icon from '../Icon'
import Txt from '../Txt'

export default function ProfileAvatar({ userId, name, size, picture, kids = false, locked = false }: { userId: string; name: string; size: number; picture?: string; kids?: boolean; locked?: boolean }) {
  const colors = useColors()
  const color = profileColor(userId)
  const retry = usePictureRetry(picture)
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: color.fill }]}
    >
      {picture && !retry.failed ? (
        <Image source={{ uri: picture }} style={{ width: size, height: size, borderRadius: size / 2 }} onError={retry.onError} />
      ) : (
        <Txt variant={size >= 72 ? 'pageTitle' : 'section'} style={{ color: color.ink }}>{profileInitials(name)}</Txt>
      )}
      {kids ? (
        <View style={[styles.badge, { backgroundColor: colors.accent }]}>
          <Icon name="smile" size={14} color="onPrimary" />
        </View>
      ) : locked ? (
        <View style={[styles.badge, { backgroundColor: colors.surface2 }]}>
          <Icon name="lock" size={12} color="text" />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: 2, bottom: 2, width: 26, height: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
})
