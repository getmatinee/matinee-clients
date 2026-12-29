// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The two moments of a download the app answers, the first one that starts, which asks for notifications, and one that finishes, which the phone feels

import { useEffect, useRef } from 'react'
import { Alert, Platform } from 'react-native'
import durable from '../durableStorage'
import { t } from '../i18n'
import { requestNotificationPermissionOnce, useCatalogItems } from '../offline'
import { successHaptic } from './haptics'

const EXPLAINED_KEY = 'matinee.phone.notificationsExplained'
// The sheet that started the download is still closing, and iOS refuses an alert over a closing sheet
const PROMPT_DELAY_MS = 600

type Status = 'queued' | 'downloading' | 'ready' | 'error'

// The first look at the catalog only takes note, so what was already stored or running at launch is no moment
export function downloadMoments(
  before: ReadonlyMap<string, Status> | null,
  items: ReadonlyArray<{ mediaId: string; status: Status }>,
): { started: boolean; finished: string[] } {
  if (!before) return { started: false, finished: [] }
  let started = false
  const finished: string[] = []
  for (const item of items) {
    const previous = before.get(item.mediaId)
    if (item.status === 'ready' && previous !== undefined && previous !== 'ready') finished.push(item.mediaId)
    if ((item.status === 'queued' || item.status === 'downloading') && previous !== 'queued' && previous !== 'downloading') started = true
  }
  return { started, finished }
}

// Android before 13 shows the downloader's notification without asking, so there is nothing to explain
export function needsNotificationPrompt(os: string, version: number | string): boolean {
  return os === 'ios' || (os === 'android' && Number(version) >= 33)
}

export interface PromptSteps {
  seen: () => Promise<boolean>
  markSeen: () => Promise<void>
  explain: () => Promise<void>
  request: () => Promise<void>
}

// The reason comes first and the system question right after it, once per installation
export async function promptOnce(steps: PromptSteps): Promise<void> {
  if (await steps.seen()) return
  await steps.markSeen()
  await steps.explain()
  await steps.request()
}

function explain(): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(t('phone.downloadsNotifyTitle'), t('phone.downloadsNotifyReason'), [{ text: t('register.continue'), onPress: () => resolve() }], {
      cancelable: true,
      onDismiss: () => resolve(),
    })
  })
}

const steps: PromptSteps = {
  seen: async () => Boolean(await durable.get(EXPLAINED_KEY)),
  markSeen: () => durable.set(EXPLAINED_KEY, '1'),
  explain,
  request: requestNotificationPermissionOnce,
}

export function useDownloadMoments(): void {
  const items = useCatalogItems()
  const before = useRef<Map<string, Status> | null>(null)
  const prompt = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (prompt.current) clearTimeout(prompt.current)
  }, [])

  useEffect(() => {
    const moments = downloadMoments(before.current, items)
    before.current = new Map(items.map((item) => [item.mediaId, item.status]))
    if (moments.finished.length > 0) successHaptic()
    if (moments.started && !prompt.current && needsNotificationPrompt(Platform.OS, Platform.Version)) {
      prompt.current = setTimeout(() => void promptOnce(steps).catch(() => {}), PROMPT_DELAY_MS)
    }
  }, [items])
}
