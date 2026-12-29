// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Inline message strip for a refusal, a confirmation or a notice, with an optional action on its right

import { StyleSheet, View } from 'react-native'
import { radius, space, type ColorRole } from '../../theme'
import { useColors } from '../../ThemeContext'
import Button from '../Button'
import Icon, { type IconName } from '../Icon'
import Txt from '../Txt'

export type BannerTone = 'danger' | 'success' | 'info'

const toneInk: Record<BannerTone, ColorRole> = { danger: 'danger', success: 'success', info: 'primaryText' }
const toneFill: Record<BannerTone, ColorRole> = { danger: 'dangerSoft', success: 'successSoft', info: 'primarySoft' }
const toneLine: Record<BannerTone, ColorRole> = { danger: 'dangerLine', success: 'successLine', info: 'primaryLine' }
const toneIcon: Record<BannerTone, IconName> = { danger: 'alert-circle', success: 'check-circle', info: 'info' }

export default function Banner({
  tone,
  message,
  actionLabel,
  onAction,
}: {
  tone: BannerTone
  message: string
  actionLabel?: string
  onAction?: () => void
}) {
  const colors = useColors()
  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : 'summary'}
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: colors[toneFill[tone]], borderColor: colors[toneLine[tone]] }]}
    >
      <Icon name={toneIcon[tone]} size={18} color={toneInk[tone]} />
      <Txt variant="secondary" color={toneInk[tone]} style={styles.text}>{message}</Txt>
      {actionLabel && onAction ? <Button label={actionLabel} kind="ghost" compact onPress={onAction} style={styles.action} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
  action: { marginVertical: -space.xs },
})
