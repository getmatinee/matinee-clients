// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Deletes the account after its password and a question, along with the downloads it keeps on this device

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { removeDownload, useCatalogItems } from '../../../offline'
import { deleteAccount } from '../../api/account'
import { confirm, showToast } from '../../feedback'
import { useSession } from '../../session'
import { space } from '../../theme'
import Button from '../Button'
import ListRow from '../ListRow'
import Section from '../Section'
import Sheet from '../Sheet'
import TextField from '../TextField'
import Txt from '../Txt'
import { failureText } from './accountRules'

function DeleteAccountForm() {
  const { signOut } = useSession()
  const downloads = useCatalogItems()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    const ok = await confirm({ title: t('common.deleteAccount'), message: t('phone.accountDeleteConfirm'), confirmLabel: t('common.delete'), destructive: true })
    if (!ok) return
    setBusy(true)
    try {
      await deleteAccount(password)
      // Nobody can sign in as a deleted account again to see or remove its files
      for (const item of downloads) await removeDownload(item).catch(() => {})
      setBusy(false)
      showToast(t('userSettings.accountDeleted'))
      await signOut(t('userSettings.accountDeleted'))
    } catch (error) {
      setBusy(false)
      showToast(failureText(error, t('toast.accountDeleteFailed')), 'error')
    }
  }

  return (
    <View style={styles.body}>
      <Txt variant="secondary">{t('userSettings.deleteAccountHint')}</Txt>
      <TextField label={t('userSettings.currentPassword')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" />
      <Button label={t('common.deleteAccount')} kind="danger" busy={busy} disabled={!password} onPress={() => void remove()} />
    </View>
  )
}

export default function DeleteAccountSection() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Section>
        <ListRow title={t('common.deleteAccount')} danger chevron onPress={() => setOpen(true)} />
      </Section>
      <Sheet visible={open} onClose={() => setOpen(false)} title={t('common.deleteAccount')}>
        <DeleteAccountForm />
      </Sheet>
    </>
  )
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.lg },
})
