// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Library as a picture tile with its name and how much it holds, the picture of its newest title or two square covers side by side

import { StyleSheet, View } from 'react-native'
import type { Library } from '../../../api'
import { countText } from '../../../countText'
import { libraryNoun } from '../../../libraryNoun'
import { t } from '../../../i18n'
import { radius, space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Artwork from '../Artwork'
import Icon, { type IconName } from '../Icon'
import MediaCard from '../MediaCard'
import { tilePictures } from './model'
import type { LibraryPreview } from './useLibraryPreviews'

const typeIcons: Record<string, IconName> = {
  movie: 'film',
  tv: 'tv',
  documentary: 'video',
  music: 'music',
  audiobooks: 'headphones',
  other: 'folder',
}

function LibraryArt({ library, preview, width }: { library: Library; preview: LibraryPreview | undefined; width: number }) {
  const colors = useColors()
  const height = Math.round((width * 9) / 16)
  const { wide, covers } = tilePictures(preview?.recent ?? [])
  if (!wide && covers.length === 0) {
    return (
      <View style={[styles.frame, styles.empty, { width, height, backgroundColor: colors.fill2 }]}>
        <Icon name={typeIcons[library.library_type] ?? 'folder'} size={24} color="textMuted" />
      </View>
    )
  }
  if (wide) return <Artwork path={wide.backdrop_url} title="" shape="still" width={width} version={wide.updated_at} />
  return (
    <View style={[styles.frame, { width, height }]}>
      {covers.map((item) => (
        <Artwork key={item.id} path={item.poster_url} title={item.title} shape="cover" width={width / covers.length} version={item.updated_at} style={[styles.half, { height }]} />
      ))}
    </View>
  )
}

export default function LibraryTile({ library, preview, width, onPress }: { library: Library; preview: LibraryPreview | undefined; width: number; onPress: () => void }) {
  return (
    <MediaCard
      title={library.name}
      subtitle={preview ? countText(t, libraryNoun(library.library_type), preview.total) : undefined}
      width={width}
      art={<LibraryArt library={library} preview={preview} width={width} />}
      onPress={onPress}
    />
  )
}

const styles = StyleSheet.create({
  frame: { flexDirection: 'row', gap: space.xxs, borderRadius: radius.card, overflow: 'hidden', alignItems: 'center' },
  empty: { justifyContent: 'center' },
  half: { borderRadius: 0 },
})
