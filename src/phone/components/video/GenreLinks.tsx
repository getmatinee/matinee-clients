// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Genres of a detail page, each opening the title's library filtered by that genre, as on the web

import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { getLibraries, type Genre, type Library } from '../../../api'
import type { RootStackParamList } from '../../navigation'
import { space } from '../../theme'
import { libraryParams } from '../browse/model'
import Txt from '../Txt'

export default function GenreLinks({ genres, libraryId }: { genres?: Genre[] | null; libraryId?: string | null }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const [library, setLibrary] = useState<Library | null>(null)

  useEffect(() => {
    let live = true
    setLibrary(null)
    if (!libraryId) return
    getLibraries()
      .then((list) => {
        if (live) setLibrary(list.find((entry) => entry.id === libraryId) ?? null)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [libraryId])

  if (!genres || genres.length === 0) return null
  if (!library) return <Txt variant="secondary" numberOfLines={2}>{genres.map((genre) => genre.name).join(', ')}</Txt>
  return (
    <View style={styles.line}>
      {genres.map((genre, index) => (
        <Pressable
          key={genre.id}
          onPress={() => navigation.push('Library', { ...libraryParams(library), genreId: genre.name })}
          accessibilityRole="link"
          accessibilityLabel={genre.name}
          style={({ pressed }) => [styles.link, pressed && styles.pressed]}
        >
          <Txt variant="secondary" color="primaryText">
            {genre.name}
            {index < genres.length - 1 ? <Txt variant="secondary">,</Txt> : null}
          </Txt>
        </Pressable>
      ))}
    </View>
  )
}

// The links keep the line height of text and reach the touch target through padding their negative margin takes back
const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs },
  link: { paddingVertical: space.md, marginVertical: -space.md, paddingHorizontal: space.xs, marginHorizontal: -space.xs },
  pressed: { opacity: 0.6 },
})
