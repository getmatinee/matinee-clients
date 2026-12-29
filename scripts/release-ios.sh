#!/usr/bin/env bash
# Copyright (C) 2024-2026 Swissmakers GmbH
# Author: Michael André Reber
# License: AGPL-3.0-or-later
# https://github.com/getmatinee/matinee

# Archives the app for the App Store. export writes the ipa, upload sends it, MATINEE_BUILD sets the build number
set -euo pipefail
cd "$(dirname "$0")/.."

usage() {
  echo "Usage: $0 tv|phone [export|upload]" >&2
  exit 2
}

target="${1:-}"
action="${2:-export}"
case "$action" in
  export|upload) ;;
  *) usage ;;
esac
case "$target" in
  tv)
    export EXPO_TV=1
    destination='generic/platform=tvOS'
    # Signing a tvOS archive needs a development profile, which exists only once an Apple TV is registered with the team. The export signs the archive either way
    signing=(CODE_SIGNING_ALLOWED=NO)
    ;;
  phone)
    unset EXPO_TV
    destination='generic/platform=iOS'
    signing=(-allowProvisioningUpdates)
    ;;
  *) usage ;;
esac

if [ ! -d node_modules ]; then
  echo "==> Installing dependencies"
  npm ci
fi

echo "==> Generating the native $target project"
npx expo prebuild --platform ios --clean

out="dist/appstore/$target"
rm -rf "$out"
mkdir -p "$out"
team="$(node -e 'console.log(require("./app.config.js").expo.ios.appleTeamId)')"

cat > "$out/ExportOptions.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key>
	<string>app-store-connect</string>
	<key>destination</key>
	<string>$action</string>
	<key>teamID</key>
	<string>$team</string>
	<key>signingStyle</key>
	<string>automatic</string>
	<key>uploadSymbols</key>
	<true/>
	<key>manageAppVersionAndBuildNumber</key>
	<false/>
</dict>
</plist>
EOF

echo "==> Archiving the Release build"
xcodebuild archive \
  -workspace ios/Matinee.xcworkspace \
  -scheme Matinee \
  -configuration Release \
  -destination "$destination" \
  -archivePath "$out/Matinee.xcarchive" \
  "${signing[@]}"

echo "==> Running the $action of the archive"
xcodebuild -exportArchive \
  -archivePath "$out/Matinee.xcarchive" \
  -exportOptionsPlist "$out/ExportOptions.plist" \
  -exportPath "$out/export" \
  -allowProvisioningUpdates

info="$out/Matinee.xcarchive/Info.plist"
version="$(/usr/libexec/PlistBuddy -c 'Print :ApplicationProperties:CFBundleShortVersionString' "$info")"
build="$(/usr/libexec/PlistBuddy -c 'Print :ApplicationProperties:CFBundleVersion' "$info")"
echo
if [ "$action" = upload ]; then
  echo "==> Done: uploaded version $version build $build to App Store Connect"
else
  echo "==> Done: $out/export/Matinee.ipa, version $version build $build"
fi
