// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Matinee servers announced on the home network, turned from the native service records into base URLs for the phone and TV connect screens

import ServerDiscovery, { type NativeService } from '../modules/server-discovery'
import { isLocalHost, serverAddress } from './serverCheck'

// baseUrl is the address on the home network, and publicUrl the one the admin set for use away from home, empty when the server announces none
export interface DiscoveredServer {
  id: string
  name: string
  baseUrl: string
  address: string
  version: string
  publicUrl: string
}

// Starts browsing, reports found and lost services, and stops on the returned call. Tests and a device without the module pass their own
export interface DiscoverySource {
  start(found: (service: NativeService) => void, lost: (service: { name: string; interfaceName: string }) => void): () => void
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/

function isLinkLocalV6(address: string): boolean {
  return /^fe[89ab][0-9a-f]:/i.test(address) || address.includes('%')
}

// IPv4 first, then routable IPv6, then the .local name. A link-local IPv6 address cannot be used in a URL
export function preferredHost(service: Pick<NativeService, 'host' | 'addresses'>): string | null {
  const candidates = [...service.addresses, service.host].map((value) => value.trim()).filter(Boolean)
  const v4 = candidates.map((value) => value.replace(/%.*$/, '')).find((value) => IPV4.test(value))
  if (v4) return v4
  const v6 = candidates.find((value) => value.includes(':') && !isLinkLocalV6(value))
  if (v6) return `[${v6}]`
  const named = candidates.find((value) => !value.includes(':') && !value.includes('%'))
  return named ? named.replace(/\.$/, '') : null
}

const urlHost = (url: string) => url.match(/^https?:\/\/(\[[^\]]*\]|[^/:?#]+)/i)?.[1] ?? ''

// Empty for anything but a plain http or https address without credentials, since the record comes from whichever device answers on the network
function announcedUrl(value: string | undefined): string {
  const url = serverAddress(value ?? '')
  return /^https?:\/\/[^/?#@\s]+(\/[^?#@\s]*)?$/i.test(url) && urlHost(url) ? url : ''
}

// Null for a record of another version or one without a usable address, which the list leaves out
export function serverFromService(service: NativeService): DiscoveredServer | null {
  const txt = service.txt ?? {}
  if ((txt.txtvers ?? '').trim() !== '1') return null
  const host = preferredHost(service)
  if (!host || !Number.isInteger(service.port) || service.port <= 0 || service.port > 65535) return null
  const scheme = (txt.scheme || 'http').trim().toLowerCase()
  if (scheme !== 'http' && scheme !== 'https') return null
  const path = (txt.path ?? '').trim().replace(/\/+$/, '')
  const prefix = path && !path.startsWith('/') ? `/${path}` : path
  const address = `${host}:${service.port}`
  return {
    id: service.name,
    name: (txt.name ?? '').trim() || service.name,
    baseUrl: `${scheme}://${address}${prefix}`,
    address,
    version: (txt.version ?? '').trim(),
    publicUrl: announcedUrl(txt.url),
  }
}

// Routers without NAT loopback drop a request to their own public address instead of refusing it, so the home network address takes over after this long
const PUBLIC_PATIENCE_MS = 6000

// homeAfterFailure means the public address gave no answer and the home address is used
export interface LastingAddress {
  baseUrl: string
  reach: 'anywhere' | 'home' | 'homeAfterFailure'
}

// Prefers the public address, so the phone keeps its server away from home
export async function lastingAddress(
  server: Pick<DiscoveredServer, 'baseUrl' | 'publicUrl'>,
  resolve: (address: string, signal?: AbortSignal) => Promise<string>,
  signal?: AbortSignal,
  patienceMs = PUBLIC_PATIENCE_MS,
): Promise<LastingAddress> {
  if (!server.publicUrl) return { baseUrl: await resolve(server.baseUrl, signal), reach: 'home' }
  const patience = new AbortController()
  const giveUp = () => patience.abort()
  signal?.addEventListener('abort', giveUp, { once: true })
  const timer = setTimeout(giveUp, patienceMs)
  try {
    const baseUrl = await resolve(server.publicUrl, patience.signal)
    return { baseUrl, reach: isLocalHost(urlHost(baseUrl)) ? 'home' : 'anywhere' }
  } catch (error) {
    if (signal?.aborted) throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', giveUp)
  }
  return { baseUrl: await resolve(server.baseUrl, signal), reach: isLocalHost(urlHost(server.publicUrl)) ? 'home' : 'homeAfterFailure' }
}

// Keyed by name and interface, so a server seen on two interfaces lists once and stays until both lose it
type DiscoveryState = ReadonlyMap<string, DiscoveredServer>

const entryKey = (name: string, interfaceName: string) => `${name}\n${interfaceName}`

function serviceFound(state: DiscoveryState, service: NativeService): DiscoveryState {
  const next = new Map(state)
  const server = serverFromService(service)
  if (server) next.set(entryKey(service.name, service.interfaceName), server)
  else next.delete(entryKey(service.name, service.interfaceName))
  return next
}

// Android reports a loss without the interface, which then ends every entry of that name
function serviceLost(state: DiscoveryState, service: { name: string; interfaceName: string }): DiscoveryState {
  const next = new Map(state)
  for (const key of state.keys()) {
    const [name, interfaceName] = key.split('\n')
    if (name === service.name && (!service.interfaceName || interfaceName === service.interfaceName)) next.delete(key)
  }
  return next
}

const DETOUR_INTERFACE = /^(lo|utun|ipsec|ppp|tun|tap|gif|stf)\d*$/i
const LOOPBACK = /^(127\.|\[::1\]$|localhost$)/i

// Tunnel and loopback interfaces rank below the LAN one the server is reachable on from any device, and IPv4 above IPv6
function entryRank(interfaceName: string, server: DiscoveredServer): number {
  const host = server.address.replace(/:\d+$/, '')
  let rank = IPV4.test(host) ? 1 : 0
  if (DETOUR_INTERFACE.test(interfaceName) || LOOPBACK.test(host)) rank -= 2
  return rank
}

// One entry per server, the best ranked one where the server was seen on several interfaces, sorted by name
function discoveredServers(state: DiscoveryState): DiscoveredServer[] {
  const byId = new Map<string, { server: DiscoveredServer; rank: number }>()
  for (const [key, server] of state) {
    const rank = entryRank(key.split('\n')[1] ?? '', server)
    const kept = byId.get(server.id)
    if (!kept || rank > kept.rank) byId.set(server.id, { server, rank })
  }
  return [...byId.values()].map((entry) => entry.server).sort((a, b) => a.name.localeCompare(b.name))
}

type Owner = { found: (service: NativeService) => void; lost: (service: { name: string; interfaceName: string }) => void }

const owners = new Set<Owner>()
const known = new Map<string, NativeService>()
let subscriptions: { remove: () => void }[] = []

// One search serves every screen. The system reports a server once, so later screens get the known ones again
const nativeSource: DiscoverySource = {
  start(found, lost) {
    const native = ServerDiscovery
    if (!native) return () => {}
    const owner: Owner = { found, lost }
    owners.add(owner)
    if (owners.size === 1) {
      subscriptions = [
        native.addListener('onServiceFound', (service) => {
          known.set(entryKey(service.name, service.interfaceName), service)
          owners.forEach((each) => each.found(service))
        }),
        native.addListener('onServiceLost', (service) => {
          for (const [key, entry] of known) {
            if (entry.name === service.name && (!service.interfaceName || entry.interfaceName === service.interfaceName)) known.delete(key)
          }
          owners.forEach((each) => each.lost(service))
        }),
      ]
      void native.startBrowsing().catch(() => {})
    } else {
      known.forEach((service) => found(service))
    }
    return () => {
      if (!owners.delete(owner) || owners.size > 0) return
      subscriptions.forEach((subscription) => subscription.remove())
      subscriptions = []
      known.clear()
      void native.stopBrowsing().catch(() => {})
    }
  },
}

// Browses while the caller holds the returned stop, and reports the whole list after every change
export function browseServers(onChange: (servers: DiscoveredServer[]) => void, source: DiscoverySource = nativeSource): () => void {
  let state: DiscoveryState = new Map()
  let stopped = false
  const publish = (next: DiscoveryState) => {
    if (stopped) return
    state = next
    onChange(discoveredServers(state))
  }
  const stop = source.start((service) => publish(serviceFound(state, service)), (service) => publish(serviceLost(state, service)))
  return () => {
    stopped = true
    stop()
  }
}
