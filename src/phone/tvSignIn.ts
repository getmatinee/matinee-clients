// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Signs in the TV whose QR code the phone scanned, by approving the code the TV asked the server for with the account of this phone

import { privateIPv4 } from '../serverCheck'

// Null for any code that is not a TV on a private network, so the server address never goes to the internet
export function tvSetupAddress(scanned: string): string | null {
  const match = scanned.trim().match(/^http:\/\/(\d{1,3}(?:\.\d{1,3}){3}):([1-9]\d{0,4})\/s\/[0-9a-f]{32}$/)
  if (!match || !privateIPv4(match[1]) || match[1].startsWith('127.') || Number(match[2]) > 65535) return null
  return match[0]
}

interface TvAnswer {
  status: number
  body: unknown
}

const POST_TIMEOUT_MS = 10000

// The address without the port http uses anyway, which some systems leave out of the answer
const plainAddress = (url: string) => url.replace(/^(http:[^:]+):80(?=\/)/, '$1')

async function postToTv(url: string, body: unknown): Promise<TvAnswer> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), POST_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    // React Native may follow a redirect in spite of the option, and only the address of the answer tells
    if (response.url && plainAddress(response.url) !== plainAddress(url)) throw new Error('The TV sent the request elsewhere')
    const text = await response.text()
    try {
      return { status: response.status, body: JSON.parse(text) }
    } catch {
      return { status: response.status, body: null }
    }
  } finally {
    clearTimeout(timer)
  }
}

// Catalog key for an approval the server refused. A 403 is the kids mode answer
export function approvalFailureKey(error: unknown): string {
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown }
  if (code === 'pairing.slowDown') return code
  if (status === 403) return 'pairing.forbidden'
  return 'pairing.failed'
}

// Failure is the catalog key of what went wrong. Device is the name of the approved TV, empty when the server names none
export type TvSignIn = { failure: string } | { failure: null; device: string }

// Approve confirms a code with the account of this phone and answers the name of the TV, and tests pass their own TV
export async function signInTv(
  scanned: string,
  server: string,
  approve: (code: string) => Promise<string>,
  post: (url: string, body: unknown) => Promise<TvAnswer> = postToTv,
): Promise<TvSignIn> {
  const address = tvSetupAddress(scanned)
  if (!address) return { failure: 'pairing.notTv' }
  let answer: TvAnswer
  try {
    answer = await post(`${address}/api`, { action: 'app', server })
  } catch {
    return { failure: 'pairing.unreachable' }
  }
  if (answer.status === 409) return { failure: 'tv.setupBusy' }
  const code = (answer.body as { code?: unknown } | null)?.code
  if (answer.status !== 200 || typeof code !== 'string' || !code) return { failure: 'pairing.failed' }
  try {
    return { failure: null, device: await approve(code) }
  } catch (error) {
    return { failure: approvalFailureKey(error) }
  }
}
