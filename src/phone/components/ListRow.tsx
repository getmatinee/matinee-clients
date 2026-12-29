// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Full-width row for settings, menus and track lists, with an optional leading view, a value or view at the right and a chevron

import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Switch, View } from 'react-native'
import { space, type ColorRole } from '../theme'
import { useColors } from '../ThemeContext'
import { ripples } from './Button'
import Icon, { type IconName } from './Icon'
import Txt from './Txt'

// alert leads the second line in the danger colour
export default function ListRow({
  title,
  subtitle,
  alert,
  icon,
  leading,
  trailing,
  value,
  chevron = false,
  danger = false,
  selected = false,
  toggle,
  onPress,
  onLongPress,
  disabled = false,
}: {
  title: string
  subtitle?: string
  alert?: string
  icon?: IconName
  leading?: ReactNode
  trailing?: ReactNode
  value?: string
  chevron?: boolean
  danger?: boolean
  selected?: boolean
  toggle?: { value: boolean; onChange: (value: boolean) => void }
  onPress?: () => void
  onLongPress?: () => void
  disabled?: boolean
}) {
  const colors = useColors()
  const ink: ColorRole = danger ? 'danger' : 'text'
  const content = (
    <>
      {leading ?? (icon ? <Icon name={icon} size={20} color={danger ? 'danger' : 'textMuted'} /> : null)}
      <View style={styles.text}>
        <Txt variant="body" color={ink} numberOfLines={2}>{title}</Txt>
        {subtitle || alert ? (
          <Txt variant="caption" numberOfLines={2}>
            {alert ? <Txt variant="caption" color="danger">{alert}</Txt> : null}
            {alert && subtitle ? ', ' : null}
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {value ? <Txt variant="secondary" tabular numberOfLines={1} style={styles.value}>{value}</Txt> : null}
      {trailing}
      {selected ? <Icon name="check" size={20} color="primaryText" /> : null}
      {toggle ? (
        <Switch
          value={toggle.value}
          onValueChange={toggle.onChange}
          disabled={disabled}
          trackColor={{ true: colors.primary, false: colors.fill3 }}
          thumbColor={toggle.value ? colors.thumbOn : colors.thumbOff}
          accessibilityLabel={title}
        />
      ) : null}
      {chevron ? <Icon name="chevron-right" size={20} color="textSubtle" /> : null}
    </>
  )
  if (!onPress && !onLongPress) return <View style={[styles.row, disabled && styles.disabled]}>{content}</View>
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      onLongPress={disabled ? undefined : onLongPress}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      android_ripple={disabled ? undefined : { color: colors.fill2 }}
      style={({ pressed }) => [styles.row, pressed && !ripples && { backgroundColor: colors.fill }, disabled && styles.disabled]}
    >
      {content}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  text: { flex: 1, gap: space.xxs },
  value: { maxWidth: '55%', flexShrink: 1, textAlign: 'right' },
  disabled: { opacity: 0.5 },
})
