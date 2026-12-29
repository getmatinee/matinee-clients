// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// How the account signs in, one row each for password, two-factor sign-in and profile PIN that opens its form

import { useState } from 'react'
import { t } from '../../../i18n'
import type { AccountDetails } from '../../api/account'
import ListRow from '../ListRow'
import Section from '../Section'
import Sheet from '../Sheet'
import PasswordForm from './PasswordForm'
import ProfilePinForm from './ProfilePinForm'
import TwoFactorForm from './TwoFactorForm'

type Form = 'password' | 'twoFactor' | 'pin'

export default function SignInSection({ account, onChanged }: { account: AccountDetails; onChanged: () => Promise<void> }) {
  const [form, setForm] = useState<Form | null>(null)
  const close = () => setForm(null)
  const changed = async () => {
    close()
    await onChanged()
  }
  const state = (on: boolean) => t(on ? 'common.on' : 'common.off')
  const pinSet = account.profile_pin_set === true

  return (
    <>
      <Section title={t('userSettings.signIn')}>
        {account.auth_provider ? (
          <ListRow title={t('common.password')} subtitle={t('userSettings.directoryManaged')} />
        ) : (
          <ListRow title={t('common.password')} chevron onPress={() => setForm('password')} />
        )}
        <ListRow title={t('userSettings.twoFactorTitle')} value={state(account.two_factor_enabled)} chevron onPress={() => setForm('twoFactor')} />
        <ListRow title={t('profilePin.title')} value={state(pinSet)} chevron onPress={() => setForm('pin')} />
      </Section>
      <Sheet visible={form === 'password'} onClose={close} title={t('userSettings.changePassword')}>
        <PasswordForm />
      </Sheet>
      <Sheet visible={form === 'twoFactor'} onClose={close} title={t('userSettings.twoFactorTitle')}>
        <TwoFactorForm enabled={account.two_factor_enabled} onChanged={changed} />
      </Sheet>
      <Sheet visible={form === 'pin'} onClose={close} title={t('profilePin.title')}>
        <ProfilePinForm pinSet={pinSet} twoFactor={account.two_factor_enabled} onChanged={changed} />
      </Sheet>
    </>
  )
}
