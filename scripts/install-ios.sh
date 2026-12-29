#!/usr/bin/env bash
# Copyright (C) 2024-2026 Swissmakers GmbH
# Author: Michael André Reber
# License: AGPL-3.0-or-later
# https://github.com/getmatinee/matinee

# Builds a development-signed app and starts it on a connected device. MATINEE_IOS_DEVICE picks one by UDID
set -euo pipefail
cd "$(dirname "$0")/.."

target="${1:-}"
case "$target" in
  tv)
    export EXPO_TV=1
    platform=tvOS
    sdk=appletvos
    ;;
  phone)
    unset EXPO_TV
    platform=iOS
    sdk=iphoneos
    ;;
  *)
    echo "Usage: $0 tv|phone" >&2
    exit 2
    ;;
esac

device="${MATINEE_IOS_DEVICE:-}"
if [ -z "$device" ]; then
  devices="$(mktemp)"
  trap 'rm -f "$devices"' EXIT
  xcrun devicectl list devices --json-output "$devices" > /dev/null
  device="$(node scripts/ios-device.mjs "$devices" "$platform")"
fi

if [ ! -d node_modules ]; then
  echo "==> Installing dependencies"
  npm ci
fi

echo "==> Generating the native $target project"
npx expo prebuild --platform ios --clean

echo "==> Building the signed Release app for device $device"
xcodebuild \
  -workspace ios/Matinee.xcworkspace \
  -scheme Matinee \
  -configuration Release \
  -destination "id=$device" \
  -derivedDataPath ios/build \
  -allowProvisioningUpdates \
  -allowProvisioningDeviceRegistration \
  build

app="ios/build/Build/Products/Release-$sdk/Matinee.app"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"

echo "==> Installing $app"
xcrun devicectl device install app --device "$device" "$app"
xcrun devicectl device process launch --device "$device" --terminate-existing "$bundle"
echo
echo "==> Done: $bundle runs on $device"
