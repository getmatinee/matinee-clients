// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Recovers a scrollToIndex that a FlatList without getItemLayout refuses because the row has not been measured yet

const RETRY_DELAY_MS = 100
const MAX_ATTEMPTS = 3

interface IndexScroller {
  scrollToIndex(params: { index: number; viewPosition?: number; animated?: boolean }): void
}

// Set while a retry runs. The list reports a refusal synchronously, so one raised inside the retry is the next attempt
let retrying: { list: IndexScroller; index: number; attempt: number } | null = null

// Meant for onScrollToIndexFailed. Scrolls to the last measured row to render the rows after it, then retries
export function retryScrollToIndex(
  listRef: { current: IndexScroller | null },
  failure: { index: number; highestMeasuredFrameIndex: number },
  viewPosition = 0,
): void {
  const list = listRef.current
  if (!list) return
  const attempt = retrying?.list === list && retrying.index === failure.index ? retrying.attempt + 1 : 1
  if (attempt > MAX_ATTEMPTS) return
  if (failure.highestMeasuredFrameIndex >= 0) {
    list.scrollToIndex({ index: failure.highestMeasuredFrameIndex, viewPosition, animated: false })
  }
  setTimeout(() => {
    if (listRef.current !== list) return
    retrying = { list, index: failure.index, attempt }
    try {
      list.scrollToIndex({ index: failure.index, viewPosition, animated: true })
    } catch {
    } finally {
      retrying = null
    }
  }, RETRY_DELAY_MS)
}
