// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Picks the device scripts/install-ios.sh installs on, from the JSON that xcrun devicectl list devices writes

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function reachableDevices(listing, platform) {
  return listing.result.devices
    .filter((device) => device.hardwareProperties?.reality === 'physical' && device.hardwareProperties?.platform === platform)
    .filter((device) => device.connectionProperties?.tunnelState !== 'unavailable')
    .map((device) => ({
      udid: device.hardwareProperties.udid,
      transport: device.connectionProperties?.transportType ?? 'unknown',
      name: device.deviceProperties?.name ?? '',
    }))
}

// Returns null unless exactly one device is on a cable. A paired device on the network can belong to someone else, so it is never picked without being named
export function cabledDevice(devices) {
  const wired = devices.filter((device) => device.transport === 'wired')
  return wired.length === 1 ? wired[0].udid : null
}

function main() {
  const [file, platform] = process.argv.slice(2)
  const devices = reachableDevices(JSON.parse(readFileSync(file, 'utf8')), platform)
  const udid = cabledDevice(devices)
  if (udid) {
    console.log(udid)
    return
  }
  console.error(`error: expected one ${platform} device on a cable, found these. Set MATINEE_IOS_DEVICE to a UDID`)
  for (const device of devices) console.error(`${device.udid} ${device.transport} ${device.name}`)
  if (devices.length === 0) console.error('none')
  process.exit(1)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
