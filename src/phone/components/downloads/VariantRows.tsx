// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Quality and audio language of the film and series download pickers, a row each with the chosen value

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { languageName } from '../../../trackLanguage'
import { space } from '../../theme'
import Divider from '../Divider'
import Icon from '../Icon'
import ListRow from '../ListRow'
import Txt from '../Txt'
import { QUALITY_HEIGHTS } from './downloadText'

export function PickerHeading({ children }: { children: string }) {
  return <Txt variant="label" style={styles.heading}>{children}</Txt>
}

// One choice as a row with its value, opening its options right below, since a sheet cannot open another one on iOS
function ChoiceInPlace<V extends string | number>({ title, options, value, onChange }: { title: string; options: Array<{ value: V; label: string }>; value: V; onChange: (value: V) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ListRow
        title={title}
        value={options.find((option) => option.value === value)?.label}
        trailing={<Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color="textSubtle" />}
        onPress={() => setOpen((current) => !current)}
      />
      {open
        ? options.map((option) => (
          <View key={option.value} style={styles.option}>
            <ListRow
              title={option.label}
              selected={option.value === value}
              onPress={() => {
                setOpen(false)
                onChange(option.value)
              }}
            />
          </View>
        ))
        : null}
    </>
  )
}

// languages is null while they load and empty when the file names none
export default function VariantRows({
  maxHeight,
  onMaxHeight,
  languages,
  audioLang,
  onAudioLang,
}: {
  maxHeight: number
  onMaxHeight: (height: number) => void
  languages: string[] | null
  audioLang: string
  onAudioLang: (code: string) => void
}) {
  return (
    <>
      <ChoiceInPlace
        title={t('common.quality')}
        options={QUALITY_HEIGHTS.map((height) => ({ value: height, label: height === 0 ? t('quality.original') : `${height}p` }))}
        value={maxHeight}
        onChange={onMaxHeight}
      />
      <Divider />
      {languages === null ? (
        <ListRow title={t('common.audioLanguage')} value={t('common.loading')} />
      ) : languages.length > 1 ? (
        <ChoiceInPlace title={t('common.audioLanguage')} options={languages.map((code) => ({ value: code, label: languageName(code) || code }))} value={audioLang} onChange={onAudioLang} />
      ) : languages.length === 1 ? (
        <ListRow title={t('common.audioLanguage')} value={languageName(languages[0]) || languages[0]} />
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
  option: { paddingLeft: space.lg },
})
