// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Which addresses a typed server is tried at, and which API levels this app can talk to

const SUPPORTED_API_LEVEL = 3

// Drops trailing slashes and /api and puts a bare IPv6 address in brackets. Port 3000 of the web interface becomes port 8080
export function serverAddress(input: string): string {
  return input.trim().replace(/\/+$/, '').replace(/\/api$/, '')
    .replace(/^(https?:\/\/)?([0-9a-f]*:[0-9a-f]*:[0-9a-f:.]*)(?=\/|$)/i, '$1[$2]')
    .replace(/^((?:https?:\/\/)?(?:\[[^\]]+\]|[^/:]+)):3000(?=\/|$)/i, '$1:8080')
}

export function privateIPv4(host: string): boolean {
  const parts = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)?.slice(1).map(Number)
  if (!parts || parts.some((part) => part > 255)) return false
  const [a, b] = parts
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

function privateIPv6(address: string): boolean {
  if (address === '::1') return true
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return privateIPv4(mapped[1])
  const first = address.startsWith('::') ? 0 : parseInt(address.split(':')[0], 16)
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80
}

// Hosts no public certificate authority signs for, where a home server may answer over plain http only
export function isLocalHost(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, '')
  if (name.startsWith('[')) return privateIPv6(name.slice(1, -1).replace(/%.*$/, ''))
  if (/^[\d.]+$/.test(name)) return privateIPv4(name)
  return !name.includes('.') || ['.local', '.lan', '.home.arpa', '.internal'].some((suffix) => name.endsWith(suffix))
}

// Bare hosts go over https, and over http as well only on a local network, so a hostile network cannot strip TLS from a public server
export function baseUrlCandidates(input: string): string[] {
  const url = serverAddress(input)
  if (/^https?:\/\//i.test(url)) return [url]
  const host = url.match(/^(\[[^\]]*\]|[^/:?#]+)/)?.[1] ?? ''
  if (!isLocalHost(host)) return [`https://${url}`]
  // Without a port or a path the server itself may be meant, which listens on port 8080
  return url === host ? [`https://${url}`, `http://${url}`, `http://${url}:8080`] : [`https://${url}`, `http://${url}`]
}

// iOS allows http only for IP addresses, .local names and names without a dot
export function ipAddressMayHelp(input: string, ios: boolean): boolean {
  const [, scheme = '', host] = serverAddress(input).match(/^(?:(https?):\/\/)?(\[[^\]]*\]|[^/:?#]+)/i) ?? []
  if (!host || scheme.toLowerCase() === 'https' || host.startsWith('[') || /^[\d.]+$/.test(host)) return false
  const name = host.toLowerCase().replace(/\.$/, '')
  if (ios) return name.includes('.') && !name.endsWith('.local')
  return !scheme && !isLocalHost(name)
}

export type VersionVerdict = 'ok' | 'incompatible' | 'outdated' | 'unreachable'

// Anything but a JSON level is no Matinee server. A server without min_api_version serves its own level only
export function versionVerdict(ok: boolean, body: unknown): VersionVerdict {
  const answer = (body && typeof body === 'object' ? body : {}) as { api_version?: unknown; min_api_version?: unknown }
  const level = answer.api_version
  if (!ok || typeof level !== 'number') return 'unreachable'
  const floor = typeof answer.min_api_version === 'number' ? answer.min_api_version : level
  if (level < SUPPORTED_API_LEVEL) return 'incompatible'
  if (floor > SUPPORTED_API_LEVEL) return 'outdated'
  return 'ok'
}

// The probe answers null where nothing replied. The http addresses are asked at once, so a silent one costs no second wait
export async function findServer(input: string, probe: (baseUrl: string) => Promise<VersionVerdict | null>): Promise<{ baseUrl: string; verdict: VersionVerdict } | null> {
  const [secure, ...plain] = baseUrlCandidates(input)
  const verdict = await probe(secure)
  if (verdict || plain.length === 0) return verdict && { baseUrl: secure, verdict }
  return new Promise((resolve, reject) => {
    let open = plain.length
    let found: { baseUrl: string; verdict: VersionVerdict } | null = null
    for (const baseUrl of plain) {
      probe(baseUrl).then((answer) => {
        open--
        // Matinee servers of another version say more than the page of another program
        if (answer && (!found || answer === 'ok' || found.verdict === 'unreachable')) found = { baseUrl, verdict: answer }
        if (answer === 'ok' || open === 0) resolve(found)
      }, reject)
    }
  })
}
