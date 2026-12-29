// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Browses the home network for _matinee._tcp with NsdManager on Android and NWBrowser on iOS and tvOS. src/discovery.ts turns the services into servers

import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core'

// One service as one network interface resolved it, so a server on two interfaces arrives twice
export interface NativeService {
  name: string
  interfaceName: string
  host: string
  addresses: string[]
  port: number
  txt: Record<string, string>
}

type DiscoveryEvents = {
  onServiceFound: (service: NativeService) => void
  onServiceLost: (service: { name: string; interfaceName: string }) => void
}

declare class ServerDiscoveryModule extends NativeModule<DiscoveryEvents> {
  startBrowsing(): Promise<void>
  stopBrowsing(): Promise<void>
}

export default requireOptionalNativeModule<ServerDiscoveryModule>('MatineeServerDiscovery')
