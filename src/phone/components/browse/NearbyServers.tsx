// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Matinee servers that announce themselves on the home network, offered above the address field while the connect page is open

import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { browseServers, type DiscoveredServer, type DiscoverySource } from '../../../discovery'
import { t } from '../../../i18n'
import { space } from '../../theme'
import ListRow from '../ListRow'
import Txt from '../Txt'

// Nothing shows until a server answers, since most networks have none and the typed address stays the way in
export default function NearbyServers({ onPick, disabled = false, source }: { onPick: (server: DiscoveredServer) => void; disabled?: boolean; source?: DiscoverySource }) {
  const [servers, setServers] = useState<DiscoveredServer[]>([])
  useEffect(() => browseServers(setServers, source), [source])
  if (servers.length === 0) return null
  return (
    <View style={styles.list}>
      <Txt variant="label" accessibilityRole="header">{t('phone.authNearbyHeading')}</Txt>
      <View style={styles.rows}>
        {servers.map((server) => (
          <ListRow
            key={server.id}
            icon="server"
            title={t('phone.authNearbyServer', { name: server.name })}
            subtitle={server.publicUrl ? server.publicUrl.replace(/^https?:\/\//i, '') : server.address}
            chevron
            disabled={disabled}
            onPress={() => onPick(server)}
          />
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: space.xs },
  rows: { marginHorizontal: -space.lg },
})
