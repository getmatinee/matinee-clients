// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Player sheet that lists the chapters with a frame, the name and the start time, and jumps to the one picked

import { StyleSheet, View } from 'react-native'
import type { TimelineChapter } from '../../chapters'
import { formatDuration } from '../../format'
import { t } from '../../i18n'
import { dp } from '../../scale'
import { colors, radius, space } from '../../theme'
import type { TrickplayPreview } from '../../trickplay'
import FocusPressable from '../FocusPressable'
import MenuRow from '../MenuRow'
import SideSheet, { SheetList, sheetStyles } from '../SideSheet'
import Txt from '../Txt'
import TrickplayFrame from './TrickplayFrame'

const FRAME_WIDTH = dp(112)

export default function ChapterMenu({
  chapters,
  current,
  nameOf,
  frameFor,
  onPreviewBroken,
  onSelect,
  onClose,
}: {
  chapters: TimelineChapter[]
  current: number
  nameOf: (index: number) => string
  frameFor: (chapter: TimelineChapter) => TrickplayPreview | null
  onPreviewBroken?: (src: string) => void
  onSelect: (chapter: TimelineChapter, index: number) => void
  onClose: () => void
}) {
  return (
    <SideSheet>
      <Txt variant="section" style={sheetStyles.heading}>
        {t('player.chapters')}
      </Txt>
      <SheetList>
        {chapters.map((chapter, index) => {
          const active = index === current
          return (
            <FocusPressable
              key={`${chapter.fileId}:${chapter.start}`}
              hasTVPreferredFocus={active || (current < 0 && index === 0)}
              onPress={() => onSelect(chapter, index)}
              style={styles.row}
              focusedStyle={styles.rowFocused}
            >
              <TrickplayFrame preview={frameFor(chapter)} width={FRAME_WIDTH} onBroken={onPreviewBroken} style={styles.frame} />
              <View style={styles.text}>
                <Txt weight={active ? 'semibold' : undefined} color={active ? 'primaryLight' : 'text'} numberOfLines={2}>
                  {nameOf(index)}
                </Txt>
                <Txt variant="caption" tabular>
                  {formatDuration(chapter.start)}
                </Txt>
              </View>
            </FocusPressable>
          )
        })}
      </SheetList>
      <View style={sheetStyles.footer}>
        <MenuRow label={t('common.cancel')} onPress={onClose} />
      </View>
    </SideSheet>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderRadius: radius.sm },
  rowFocused: { backgroundColor: colors.surfaceRaised },
  frame: { borderRadius: radius.sm },
  text: { flex: 1, gap: dp(2) },
})
