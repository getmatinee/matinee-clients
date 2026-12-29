// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Quality and audio language of a video download, asked before it starts, as the web download options dialog does

import { useEffect, useState } from 'react'
import { StyleSheet } from 'react-native'
import { t } from '../../../i18n'
import type { DownloadRequest } from '../../../offline'
import { space } from '../../theme'
import Button from '../Button'
import Sheet from '../Sheet'
import Txt from '../Txt'
import { useAudioLanguages } from './useAudioLanguages'
import VariantRows from './VariantRows'

export interface DownloadChoice {
  maxHeight: number
  audioLang?: string
}

export default function DownloadOptionsSheet({
  visible,
  request,
  onConfirm,
  onClose,
}: {
  visible: boolean
  request: DownloadRequest
  onConfirm: (choice: DownloadChoice) => void
  onClose: () => void
}) {
  const [maxHeight, setMaxHeight] = useState(0)
  const firstFile = request.files[0]?.mediaFileId
  const { languages, audioLang, setAudioLang } = useAudioLanguages(firstFile, visible)

  useEffect(() => {
    if (visible) setMaxHeight(0)
  }, [visible, firstFile])

  const confirm = () => {
    onClose()
    onConfirm({ maxHeight, audioLang: audioLang || undefined })
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('offline.optionsTitle')}
      footer={<Button label={t('common.download')} icon="download" onPress={confirm} disabled={request.files.length === 0} />}
    >
      <Txt variant="secondary" numberOfLines={2} style={styles.subtitle}>{request.title}</Txt>
      <VariantRows maxHeight={maxHeight} onMaxHeight={setMaxHeight} languages={languages} audioLang={audioLang} onAudioLang={setAudioLang} />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  subtitle: { paddingHorizontal: space.lg, paddingBottom: space.sm },
})
