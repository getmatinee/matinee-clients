// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Queue of the now playing screen, opened on the playing entry, where a tap jumps and the cross removes

import { useMemo, useState } from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import { chapterName } from '../../../chapterName'
import type { MusicTrack } from '../../../audio'
import { isAudiobookTrack } from '../../../audio/queuePolicy'
import { t } from '../../../i18n'
import { space, touchTarget } from '../../theme'
import IconButton from '../IconButton'
import TrackRow from './TrackRow'

export default function QueueView({
  queue,
  index,
  playing,
  onJump,
  onRemove,
}: {
  queue: MusicTrack[]
  index: number
  playing: boolean
  onJump: (index: number) => void
  onRemove: (index: number) => void
}) {
  const [rowHeight, setRowHeight] = useState(0)
  const marks = useMemo(() => ({ index, playing }), [index, playing])
  // One album repeats its artist on every row, which the player already names below
  const mixed = useMemo(() => queue.some((track) => track.artist !== queue[0].artist), [queue])

  const row = (track: MusicTrack, position: number) => (
    <TrackRow
      number={position + 1}
      title={isAudiobookTrack(track) ? chapterName(track.trackTitle, track.trackNumber ?? position + 1) : track.trackTitle}
      subtitle={mixed ? track.artist || track.albumTitle : undefined}
      durationSeconds={track.durationSeconds}
      current={position === index}
      playing={playing}
      onPress={() => onJump(position)}
      actions={
        position === index ? <View style={styles.noButton} /> : (
          <IconButton icon="x" label={t('phone.musicRemoveFromQueue')} color="textSubtle" size={18} onPress={() => onRemove(position)} />
        )
      }
    />
  )

  const sample = queue[index] ?? queue[0]
  if (!sample) return null
  // Rows grow with the font scale, so one row is laid out unseen first and the list starts with its height
  if (!rowHeight) {
    return <View style={styles.sample} pointerEvents="none" onLayout={(event) => setRowHeight(event.nativeEvent.layout.height)}>{row(sample, index)}</View>
  }
  return (
    <FlatList
      data={queue}
      keyExtractor={(track, position) => `${track.mediaFileId}-${position}`}
      // Opening at an entry needs the row heights. Without them the list draws the rows at the top, pushes them out of view and stays empty until the first scroll
      getItemLayout={(_, position) => ({ length: rowHeight, offset: rowHeight * position, index: position })}
      initialScrollIndex={index > 2 ? index - 2 : undefined}
      extraData={marks}
      contentContainerStyle={styles.list}
      renderItem={({ item: track, index: position }) => row(track, position)}
    />
  )
}

const styles = StyleSheet.create({
  sample: { opacity: 0 },
  noButton: { width: touchTarget },
  list: { paddingBottom: space.md },
})
