// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Remote key events typed as both platforms send them, with a numeric key action that the stock useTVEventHandler types as a string

import { useEffect, useRef } from 'react'
import { TVEventHandler } from 'react-native'

type RemoteEventHandler = Parameters<typeof TVEventHandler.addListener>[0]

export function useRemoteEvents(handler: RemoteEventHandler) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    const subscription = TVEventHandler.addListener((event) => handlerRef.current(event))
    return () => subscription.remove()
  }, [])
}
