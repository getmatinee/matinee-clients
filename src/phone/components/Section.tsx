// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Group of rows under an optional heading with a line and above an optional footnote, with hairlines between its rows

import { Children, Fragment, isValidElement, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { space } from '../theme'
import Divider from './Divider'
import Txt from './Txt'

// aside sits at the end of the heading line, such as a count of the selected rows
export default function Section({ title, aside, footnote, children }: { title?: string; aside?: string; footnote?: string; children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement)
  if (rows.length === 0 && !title) return null
  return (
    <View style={styles.section}>
      {title ? (
        <View style={styles.heading}>
          <Txt variant="label" accessibilityRole="header" style={styles.title}>{title}</Txt>
          {aside ? <Txt variant="caption" tabular>{aside}</Txt> : null}
        </View>
      ) : null}
      <View style={styles.rows}>
        {rows.map((row, index) => (
          <Fragment key={row.key ?? index}>
            {index > 0 || title ? <Divider /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footnote ? <Txt variant="caption">{footnote}</Txt> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  heading: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  title: { flex: 1 },
  rows: { marginHorizontal: -space.lg },
})
