// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Head of the account page with the picture, name and user name. The picture is picked with the system photo picker and cut to a square there

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { profilePicture } from '../../../profilePicture'
import { removeAvatar, uploadAvatar, type AccountDetails } from '../../api/account'
import { showToast } from '../../feedback'
import { useSession } from '../../session'
import { failureText } from './accountRules'
import { space } from '../../theme'
import Button from '../Button'
import Txt from '../Txt'
import MenuSheet from './MenuSheet'
import ProfileAvatar from './ProfileAvatar'

export default function ProfilePictureRow({ account, onChanged }: { account: AccountDetails; onChanged: () => Promise<void> }) {
  const { connection, profilePictureChanged } = useSession()
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState(false)

  const apply = async (work: () => Promise<{ avatar_url: string | null }>, failedKey: string) => {
    setBusy(true)
    try {
      const answer = await work()
      await profilePictureChanged(answer.avatar_url)
      await onChanged()
    } catch (error) {
      showToast(failureText(error, t(failedKey)), 'error')
    } finally {
      setBusy(false)
    }
  }

  const pick = async () => {
    let asset: { uri: string; mimeType?: string } | null
    try {
      // tvOS links no photo picker and both apps share one bundle, so the package loads only when the phone opens it
      const picker = require('expo-image-picker') as typeof import('expo-image-picker')
      const result = await picker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 })
      asset = result.canceled ? null : result.assets[0]
    } catch {
      showToast(t('userSettings.pictureUploadFailed'), 'error')
      return
    }
    if (asset) await apply(() => uploadAvatar(asset.uri, asset.mimeType ?? 'image/jpeg'), 'userSettings.pictureUploadFailed')
  }

  const name = account.display_name || account.username
  return (
    <View style={styles.row}>
      <ProfileAvatar
        userId={account.id}
        name={name}
        size={72}
        picture={profilePicture({ baseUrl: connection?.baseUrl ?? '', avatarUrl: account.avatar_url ?? undefined })}
      />
      <View style={styles.identity}>
        <Txt variant="section" numberOfLines={2}>{name}</Txt>
        {name !== account.username ? <Txt variant="caption" numberOfLines={1}>{account.username}</Txt> : null}
      </View>
      <Button label={t('userSettings.changePicture')} kind="secondary" compact busy={busy} onPress={() => (account.avatar_url ? setMenu(true) : void pick())} />
      <MenuSheet
        visible={menu}
        title={t('userSettings.picture')}
        actions={[
          { label: t('userSettings.changePicture'), icon: 'image', onPress: () => void pick() },
          { label: t('userSettings.removePicture'), icon: 'trash-2', danger: true, onPress: () => void apply(removeAvatar, 'userSettings.pictureRemoveFailed') },
        ]}
        onClose={() => setMenu(false)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  identity: { flex: 1, gap: space.xxs },
})
