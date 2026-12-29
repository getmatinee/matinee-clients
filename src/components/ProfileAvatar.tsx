// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Round avatar of an account, its profile picture or its initials in its fixed colour, marked when the account is in Kids mode or locked

import { Image, StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { usePictureRetry } from '../hooks/usePictureRetry'
import { profileColor, profileInitials } from '../profiles'
import { colors } from '../theme'
import { dp } from '../scale'
import Txt from './Txt'

export default function ProfileAvatar({
  userId,
  name,
  size,
  picture,
  kids = false,
  locked = false,
}: {
  userId: string
  name: string
  size: number
  picture?: string
  kids?: boolean
  locked?: boolean
}) {
  const color = profileColor(userId)
  const badge = Math.round(size * 0.3)
  const retry = usePictureRetry(picture)
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: color.fill }, locked && styles.locked]}>
      {picture && !retry.failed ? (
        <Image source={{ uri: picture }} style={{ width: size, height: size, borderRadius: size / 2 }} onError={retry.onError} />
      ) : (
        <Txt variant={size >= dp(96) ? 'hero' : 'body'} weight="semibold" style={{ color: color.ink }}>
          {profileInitials(name)}
        </Txt>
      )}
      {kids || locked ? (
        <View style={[styles.badge, { width: badge, height: badge, borderRadius: badge / 2 }, kids ? styles.kidsBadge : styles.lockBadge]}>
          <MaterialIcons name={kids ? 'child-care' : 'lock'} size={Math.round(badge * 0.6)} color={kids ? colors.background : colors.text} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
  locked: { opacity: 0.45 },
  badge: { position: 'absolute', right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  kidsBadge: { backgroundColor: colors.primaryLight },
  lockBadge: { backgroundColor: colors.surfaceSolid },
})
