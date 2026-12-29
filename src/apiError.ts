// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// API failures retain their machine code while presenting a translated message

export function apiResponseError(
  status: number,
  body: unknown,
  translate: (key: string, vars?: Record<string, string | number>) => string,
): Error & { status: number; code?: string; refused: boolean; expired?: boolean; reason?: string } {
  const payload = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : null
  const code = typeof payload?.code === 'string' ? payload.code : undefined
  // Only Matinee answers with a JSON error field, a proxy page for a stopped server does not
  const refused = typeof payload?.error === 'string'
  let message = typeof payload?.error === 'string' && payload.error
    ? payload.error : translate('tv.errHttp', { status })
  if (code && payload) {
    const translated = translate(code, payloadVars(payload))
    if (translated !== code) message = translated
  }
  const expired = status === 409 && payload?.status === 'expired'
  const reason = expired && typeof payload?.reason === 'string' ? payload.reason : undefined
  return Object.assign(new Error(message), { status, code, refused, ...(expired ? { expired, reason } : {}) })
}

// Every primitive field of the body can fill a placeholder, which is how the stream limit refusal names its limit
function payloadVars(payload: Record<string, unknown>): Record<string, string | number> {
  const vars: Record<string, string | number> = {}
  for (const [name, value] of Object.entries(payload)) {
    if (typeof value === 'string' || typeof value === 'number') vars[name] = value
    else if (typeof value === 'boolean') vars[name] = String(value)
  }
  return vars
}

export function apiErrorStatus(err: unknown): number | undefined {
  return (err as { status?: number } | null)?.status
}
