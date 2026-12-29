// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// HTTP deadlines cover the response body and preserve cancellation from the caller

export interface HttpResponse {
  ok: boolean
  status: number
  body: string
}

export async function readResponse(url: string, options: RequestInit = {}, timeoutMs = 15000): Promise<HttpResponse> {
  const controller = new AbortController()
  const caller = options.signal
  let rejectAbort!: (reason: Error) => void
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject })
  const abort = (name: string) => {
    rejectAbort(Object.assign(new Error(name), { name }))
    controller.abort()
  }
  const onAbort = () => abort('AbortError')
  caller?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => abort('TimeoutError'), timeoutMs)
  try {
    if (caller?.aborted) {
      onAbort()
      return await aborted
    }
    return await Promise.race([
      aborted,
      fetch(url, { ...options, signal: controller.signal }).then(async (response) => ({
        ok: response.ok,
        status: response.status,
        body: await response.text(),
      })),
    ])
  } finally {
    clearTimeout(timer)
    caller?.removeEventListener('abort', onAbort)
  }
}
