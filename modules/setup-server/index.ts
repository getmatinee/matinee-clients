// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tiny HTTP server of the TV app that serves the phone setup page under a random path and hands the page's requests to JavaScript

import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core'

// body is the raw JSON the page posted, and every request has to be answered with respond under its id within 30 seconds
interface SetupRequest {
  id: string
  body: string
}

type SetupServerEvents = {
  onRequest: (request: SetupRequest) => void
}

declare class SetupServerModule extends NativeModule<SetupServerEvents> {
  start(options: { page: string }): Promise<{ url: string }>
  respond(id: string, status: number, body: string): Promise<void>
  stop(): Promise<void>
}

// Null on the phone build for Apple, which does not link the tvOS pod
export default requireOptionalNativeModule<SetupServerModule>('MatineeSetupServer')
