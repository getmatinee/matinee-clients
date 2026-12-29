// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Switch profile from the More tab, with adding another account to this device

import { useSession } from '../session'
import type { RootScreenProps } from '../navigation'
import ProfilePicker from '../components/account/ProfilePicker'

export default function ProfilesScreen({ navigation, route }: RootScreenProps<'Profiles'>) {
  const { connection } = useSession()
  return (
    <ProfilePicker
      pending={route.params?.pending}
      onClose={() => { if (navigation.canGoBack()) navigation.goBack() }}
      onAdd={connection ? () => navigation.navigate('Login', { serverUrl: connection.baseUrl, addProfile: true }) : undefined}
    />
  )
}
