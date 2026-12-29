// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks which device the install script picks, since a paired phone on the network must never get a build unasked

import assert from 'node:assert/strict'
import test from 'node:test'
import { cabledDevice, reachableDevices } from './ios-device.mjs'

function device(udid, platform, transport, tunnelState = 'connected', reality = 'physical') {
  return {
    hardwareProperties: { udid, platform, reality },
    connectionProperties: transport ? { transportType: transport, tunnelState } : { tunnelState },
    deviceProperties: { name: `Device ${udid}` },
  }
}

function listing(...devices) {
  return { result: { devices } }
}

test('the one phone on the cable is picked', () => {
  const devices = reachableDevices(listing(device('A', 'iOS', 'wired'), device('B', 'iOS', 'localNetwork', 'disconnected')), 'iOS')
  assert.equal(cabledDevice(devices), 'A')
})

test('a paired phone on the network is listed and never picked', () => {
  const devices = reachableDevices(listing(device('B', 'iOS', 'localNetwork', 'disconnected')), 'iOS')
  assert.deepEqual(devices, [{ udid: 'B', transport: 'localNetwork', name: 'Device B' }])
  assert.equal(cabledDevice(devices), null)
})

test('two phones on cables need a choice', () => {
  const devices = reachableDevices(listing(device('A', 'iOS', 'wired'), device('C', 'iOS', 'wired')), 'iOS')
  assert.equal(cabledDevice(devices), null)
})

test('simulators, unavailable devices and the other platform are left out', () => {
  const all = listing(
    device('S', 'iOS', 'wired', 'connected', 'simulated'),
    device('U', 'iOS', undefined, 'unavailable'),
    device('T', 'tvOS', 'localNetwork'),
  )
  assert.deepEqual(reachableDevices(all, 'iOS'), [])
  assert.deepEqual(reachableDevices(all, 'tvOS').map((entry) => entry.udid), ['T'])
})
