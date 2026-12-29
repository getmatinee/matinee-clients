// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Centered spinner, error with retry, empty message or offline notice, the states a loading page can rest in, each drawn with its line illustration

import { ActivityIndicator, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '../../i18n'
import { restingTop } from '../restingTop'
import { space } from '../theme'
import { useColors } from '../ThemeContext'
import Appear from './Appear'
import Button from './Button'
import Icon, { type IconName } from './Icon'
import Illustration from './Illustration'
import type { IllustrationName } from './illustrations'
import { HEADER_HEIGHT } from './Screen'
import Txt from './Txt'

const ART_SIZE = 120

// above is the height between the page header and the drawing
export function useRestingTop(above = 0): number {
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  return restingTop(height, insets.top, HEADER_HEIGHT, ART_SIZE, above)
}

export function Loading() {
  const colors = useColors()
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.textMuted} size="large" />
    </View>
  )
}

export function ErrorState({ message, onRetry, top }: { message: string; onRetry?: () => void; top?: number }) {
  return (
    <Appear rise style={top === undefined ? styles.center : [styles.center, styles.hung, { paddingTop: top }]}>
      <Illustration name="error" size={ART_SIZE} />
      <Txt variant="section" style={styles.text}>{message}</Txt>
      {onRetry ? <Button label={t('common.retry')} icon="rotate-cw" onPress={onRetry} /> : null}
    </Appear>
  )
}

// above keeps the same height free below, so the block stays in the middle of the page
export function EmptyState({ art, icon = 'inbox', title, message, action, top, above = 0 }: {
  art?: IllustrationName
  icon?: IconName
  title: string
  message?: string
  action?: { label: string; icon?: IconName; onPress: () => void }
  top?: number
  above?: number
}) {
  return (
    <Appear rise style={top === undefined ? [styles.center, { paddingBottom: space.xl + above }] : [styles.center, styles.hung, { paddingTop: top }]}>
      {art ? <Illustration name={art} size={ART_SIZE} /> : <Icon name={icon} size={32} color="textSubtle" />}
      <View style={styles.words}>
        <Txt variant="section" style={styles.text}>{title}</Txt>
        {message ? <Txt variant="secondary" style={styles.text}>{message}</Txt> : null}
      </View>
      {action ? <Button label={action.label} icon={action.icon} kind={art ? 'primary' : 'secondary'} onPress={action.onPress} /> : null}
    </Appear>
  )
}

// What a server page shows while the server is out of reach, since a retry cannot work there and the downloads still do
export function OfflineState({ onDownloads, top }: { onDownloads: () => void; top?: number }) {
  return (
    <EmptyState
      top={top}
      art="offline"
      title={t('phone.browseOfflineTitle')}
      message={t('offline.banner')}
      action={{ label: t('phone.browseOpenDownloads'), icon: 'download', onPress: onDownloads }}
    />
  )
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl, minHeight: 240 },
  hung: { flexGrow: 0, justifyContent: 'flex-start', minHeight: 0 },
  words: { alignItems: 'center', gap: space.xs, maxWidth: 320 },
  text: { textAlign: 'center' },
})
