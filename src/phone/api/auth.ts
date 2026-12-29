// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sign-in calls around the shared connect, the server check, the setup and self-registration, the password reset and the approval of a TV

import { Platform } from 'react-native'
import { connect, request, type Connection } from '../../api'
import { apiResponseError } from '../../apiError'
import durable from '../../durableStorage'
import { readResponse, type HttpResponse } from '../../http'
import { t } from '../../i18n'
import { baseUrlCandidates, ipAddressMayHelp, versionVerdict, type VersionVerdict } from '../../serverCheck'

const PROBE_TIMEOUT_MS = 6000
const LAST_SERVER_KEY = 'matinee.phone.lastServer'

function parse(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

const verdictMessages: Record<Exclude<VersionVerdict, 'ok'>, string> = {
  unreachable: 'connect.error',
  incompatible: 'connect.incompatible',
  outdated: 'connect.appOutdated',
}

// The address rule and the level check are the ones connect applies to the same address
export async function resolveServerAddress(input: string, signal?: AbortSignal): Promise<string> {
  const candidates = input.trim() ? baseUrlCandidates(input) : []
  for (const baseUrl of candidates) {
    let response: HttpResponse
    try {
      response = await readResponse(`${baseUrl}/api/version`, { signal }, PROBE_TIMEOUT_MS)
    } catch (error) {
      if (signal?.aborted) throw error
      continue
    }
    const verdict = versionVerdict(response.ok, parse(response.body))
    if (verdict === 'ok') return baseUrl
    throw new Error(t(verdictMessages[verdict]))
  }
  throw new Error(t(ipAddressMayHelp(input, Platform.OS === 'ios') ? 'connect.useIpAddress' : 'connect.error'))
}

export async function lastServer(): Promise<string> {
  try {
    return (await durable.get(LAST_SERVER_KEY)) ?? ''
  } catch {
    return ''
  }
}

export function rememberServer(baseUrl: string): void {
  void durable.set(LAST_SERVER_KEY, baseUrl).catch(() => {})
}

export interface RedirectProvider {
  name: string
  startUrl: string
}

function redirectProvidersOf(list: unknown): RedirectProvider[] {
  if (!Array.isArray(list)) return []
  return list
    .map((provider: { name?: unknown; start_url?: unknown }) => ({ name: String(provider?.name ?? ''), startUrl: String(provider?.start_url ?? '') }))
    .filter((provider) => provider.name && /^https?:\/\//i.test(provider.startUrl))
}

export interface SignInStatus {
  needsSetup: boolean
  allowSelfRegistration: boolean
  requireRegistrationSecret: boolean
  passwordResetAvailable: boolean
  passwordProvider: string | null
  redirectProviders: RedirectProvider[]
}

export function signInStatusOf(body: unknown): SignInStatus {
  const data = (body && typeof body === 'object' ? body : {}) as Record<string, any>
  const sso = (data.sso && typeof data.sso === 'object' ? data.sso : {}) as Record<string, any>
  return {
    needsSetup: data.needs_setup === true,
    allowSelfRegistration: data.allow_self_registration === true,
    requireRegistrationSecret: data.require_registration_secret === true,
    passwordResetAvailable: data.password_reset_available === true,
    passwordProvider: typeof sso.password?.name === 'string' ? sso.password.name : null,
    redirectProviders: redirectProvidersOf(sso.redirect),
  }
}

async function call(baseUrl: string, path: string, options: { method?: string; body?: unknown; token?: string; signal?: AbortSignal } = {}): Promise<unknown> {
  let response: HttpResponse
  try {
    response = await readResponse(`${baseUrl}/api${path}`, {
      method: options.method ?? 'POST',
      signal: options.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new Error(t('connect.error'))
  }
  const body = parse(response.body)
  if (!response.ok) throw apiResponseError(response.status, body, t)
  return body
}

export async function getSignInStatus(baseUrl: string, signal?: AbortSignal): Promise<SignInStatus> {
  return signInStatusOf(await call(baseUrl, '/auth/status', { method: 'GET', signal }))
}

interface BrowserSession {
  token?: string
  refresh_token?: string
  user?: { id?: string; username?: string }
}

// Setup and registration answer with a browser session. It only proves the password, and a normal sign-in with that password mints the device token
async function signInWith(baseUrl: string, answer: unknown, identifier: string, password: string): Promise<Connection> {
  const session = (answer ?? {}) as BrowserSession
  if (session.token) {
    void call(baseUrl, '/auth/logout', { token: session.token, body: session.refresh_token ? { refresh_token: session.refresh_token } : {} }).catch(() => {})
  }
  const result = await connect(baseUrl, session.user?.username || identifier, password)
  if ('twoFactorRequired' in result) throw new Error(t('tv.errLoginFailed'))
  if ('kidsPinRequired' in result) {
    result.cancel()
    throw new Error(t('tv.errLoginFailed'))
  }
  return result
}

export async function createAdmin(baseUrl: string, input: { username: string; email: string; password: string }): Promise<Connection> {
  const answer = await call(baseUrl, '/auth/register', { body: input })
  return signInWith(baseUrl, answer, input.username, input.password)
}

function sessionIdOf(answer: unknown): string {
  const id = (answer as { session_id?: unknown } | null)?.session_id
  if (typeof id !== 'string' || !id) throw new Error(t('register.error'))
  return id
}

export async function validateRegistrationSecret(baseUrl: string, secret: string): Promise<string> {
  return sessionIdOf(await call(baseUrl, '/auth/registration/validate-secret', { body: { secret } }))
}

export async function startRegistration(baseUrl: string, input: { sessionId?: string; email: string; language: string }): Promise<string> {
  const body = { email: input.email, language: input.language, ...(input.sessionId ? { session_id: input.sessionId } : {}) }
  return sessionIdOf(await call(baseUrl, '/auth/registration/start', { body }))
}

export async function verifyRegistrationPin(baseUrl: string, sessionId: string, pin: string): Promise<void> {
  await call(baseUrl, '/auth/registration/verify-pin', { body: { session_id: sessionId, pin } })
}

// The server derives the username from the name, so the sign-in after it falls back to the email address
export async function completeRegistration(
  baseUrl: string,
  input: { sessionId: string; firstName: string; lastName: string; password: string; email: string },
): Promise<Connection> {
  const answer = await call(baseUrl, '/auth/registration/complete', {
    body: { session_id: input.sessionId, first_name: input.firstName, last_name: input.lastName, password: input.password },
  })
  return signInWith(baseUrl, answer, input.email, input.password)
}

export async function requestPasswordReset(baseUrl: string, identifier: string): Promise<void> {
  await call(baseUrl, '/auth/password-reset', { body: { identifier } })
}

export async function completePasswordReset(baseUrl: string, token: string, password: string): Promise<void> {
  await call(baseUrl, '/auth/password-reset/complete', { body: { token, password } })
}

// Answers the name the TV gave itself, or an empty text from a server that names none
export async function approvePairing(code: string): Promise<string> {
  const answer = await request<{ device_name?: unknown } | null>(`/me/device-pairing/${encodeURIComponent(code)}`, { method: 'POST', body: '{}' })
  return typeof answer?.device_name === 'string' ? answer.device_name.trim() : ''
}
