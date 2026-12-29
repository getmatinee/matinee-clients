// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Actions of one card or track, opened by holding the OK button

import { StyleSheet, View } from 'react-native'
import { useBackHandler } from '../hooks/useBackHandler'
import { dp } from '../scale'
import { colors, radius, space } from '../theme'
import type { IconName } from './IconButton'
import MenuRow from './MenuRow'
import Picture from './Picture'
import SideSheet, { SheetList } from './SideSheet'
import Txt from './Txt'

export interface EntryAction {
  label: string
  icon?: IconName
  onPress: () => void
}

export default function EntryMenu({ title, detail, picture, square = false, actions, onClose }: {
  title: string
  detail?: string
  picture?: string
  square?: boolean
  actions: EntryAction[]
  onClose: () => void
}) {
  useBackHandler(() => {
    onClose()
    return true
  })
  return (
    <SideSheet>
      <View style={styles.head}>
        {picture ? (
          <View style={[styles.picture, square && styles.square]}>
            <Picture uri={picture} />
          </View>
        ) : null}
        <View style={styles.names}>
          <Txt variant="section" numberOfLines={2}>{title}</Txt>
          {detail ? <Txt variant="caption" numberOfLines={2}>{detail}</Txt> : null}
        </View>
      </View>
      <SheetList>
        {actions.map((action, index) => (
          <MenuRow key={action.label} icon={action.icon} label={action.label} onPress={action.onPress} hasTVPreferredFocus={index === 0} />
        ))}
      </SheetList>
    </SideSheet>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.lg },
  picture: { width: dp(72), height: dp(108), borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surface },
  square: { height: dp(72) },
  names: { flex: 1, gap: space.xs },
})
