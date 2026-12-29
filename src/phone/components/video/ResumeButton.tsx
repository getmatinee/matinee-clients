// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Play button of a movie or series page, with the played share and the time left on one line below it once the title has started

import { StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { space } from '../../theme'
import Button from '../Button'
import ProgressBar from '../ProgressBar'
import Txt from '../Txt'

// progress is a percentage, and the line stays away at 0. remainingSeconds is absent when the length of a file is unknown
export default function ResumeButton({ label, progress, remainingSeconds, onPress }: { label: string; progress: number; remainingSeconds?: number; onPress: () => void }) {
  return (
    <View style={styles.block}>
      <Button label={label} icon="play" onPress={onPress} />
      {progress > 0 ? (
        <View style={styles.line}>
          <View style={styles.bar}>
            <ProgressBar value={progress / 100} />
          </View>
          {remainingSeconds !== undefined ? (
            <Txt variant="caption" tabular>{t('detailCommon.remaining', { minutes: Math.max(1, Math.round(remainingSeconds / 60)) })}</Txt>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  bar: { flex: 1 },
})
