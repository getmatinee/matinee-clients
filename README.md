# Matinee clients

The phone, tablet and TV apps for [Matinee](https://github.com/getmatinee/matinee). For better maintainability this is one React Native project (Expo on react-native-tvos) that builds two app variants:

| App | Platforms | Application id | Selected by |
|---|---|---|---|
| Phone and tablet | Android, iOS, iPadOS | `ch.matinee.mobile` | `EXPO_TV` unset |
| TV | Android TV, Google TV, Apple TV | `ch.matinee.tv` | `EXPO_TV=1` |

The interface and the media players are native. Currently online trailers are a open TODO and play still in a web view and redirect sign-in opens still the system browser.

You need a running Matinee server. To set one up, see the [main repository](https://github.com/getmatinee/matinee).

## Requirements

| Item | Requirement |
|---|---|
| Android phone, tablet or TV | Android 7.0 (API level 24) or newer |
| iPhone or iPad | iOS or iPadOS 16.4 or newer |
| Apple TV | tvOS 16.4 or newer |
| Server | API level 3, reported by `GET /api/version`. The apps refuse any other server |
| Android build | Linux or macOS with Node 24, JDK 17 or 21 and the Android SDK, or Linux on x86_64 with rootless podman |
| Apple build | macOS with Xcode, CocoaPods, Node 24 and the simulator runtimes |

A server supports level 3 when 3 lies between its `min_api_version` and its `api_version`. A server without `min_api_version` must report `api_version` 3.

## Build

Run every command from the project root. The scripts take the target, `tv` or `phone`, as their first argument.

### Android

```bash
scripts/build-apk.sh phone
scripts/build-apk.sh tv
```

The results are `dist/matinee-mobile.apk` and `dist/matinee-tv.apk`, each with an `.aab` for Google Play. The script installs the dependencies when `node_modules/` is missing, generates the Android project, runs the module unit tests and builds the release. It looks for the SDK in `ANDROID_HOME`, then in `~/Library/Android/sdk` and `~/Android/Sdk`. Gradle uses the JDK of `JAVA_HOME`.

Install the result:

```bash
adb install -r dist/matinee-mobile.apk

adb connect <tv-ip>:5555
adb install -r dist/matinee-tv.apk
```

Without a signing key the build is signed with the debug key. See [Signing](#signing).

### Android in a container

The same build in rootless podman, for a Linux host without Node, JDK and SDK:

```bash
scripts/build-apk-container.sh phone
scripts/build-apk-container.sh tv
```

Do not run it as root. It refuses to start when the host has less free memory than the container may use. The caches stay in the podman volumes `matinee-clients-*`. These variables set the limits:

| Variable | Default | Meaning |
|---|---|---|
| `BUILD_IMAGE` | `docker.io/reactnativecommunity/react-native-android:v21.0` | Builder image |
| `BUILD_MEMORY_MB` | `6144` | Memory and swap limit in MiB |
| `BUILD_MIN_FREE_MB` | `BUILD_MEMORY_MB` | Free memory the host must have |
| `BUILD_SKIP_PREFLIGHT` | `0` | `1` skips the memory check |
| `BUILD_CPUS` | `4` | CPUs the build may use |
| `BUILD_MAX_WORKERS` | `1` | Gradle `--max-workers` |
| `BUILD_NODE_MAX_OLD_SPACE_MB` | `1024` | Node heap limit in MiB |
| `BUILD_PIDS_LIMIT` | `2048` | Process limit of the container |
| `BUILD_TIMEOUT` | `7200` | Time limit in seconds |

### iOS and Apple TV

Every script generates `ios/` for its target from scratch, so the directory holds one target at a time.

| Command | Result |
|---|---|
| `scripts/build-ios.sh <target>` | Unsigned simulator app in `ios/build/Build/Products/`. Release by default, Debug with `Debug` as second argument |
| `scripts/install-ios.sh <target>` | Signed Release build, installed and started on a connected device |
| `scripts/release-ios.sh <target>` | App Store build, `dist/appstore/<target>/export/Matinee.ipa` |
| `scripts/release-ios.sh <target> upload` | App Store build, uploaded to App Store Connect |

Install a simulator build with `xcrun simctl install booted <app>`.

To install on a device:

1. Set your own team and bundle id as described in [Signing](#signing), and sign in to that team under Xcode, Settings, Accounts.
2. On an iPhone or iPad, turn on Developer Mode under Settings, Privacy and Security. Pair an Apple TV in the Devices and Simulators window of Xcode.
3. Connect the device by cable and trust the Mac. For a device on the network, or with several devices connected, set `MATINEE_IOS_DEVICE` to a UDID from `xcrun devicectl list devices`.
4. Run `scripts/install-ios.sh phone` or `scripts/install-ios.sh tv`.

An App Store ipa installs only through TestFlight or the App Store. An upload needs the app record in App Store Connect and a build number that is new for the version, for example `MATINEE_BUILD=3 scripts/release-ios.sh phone upload`.

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `EXPO_TV` | unset | `1` selects the TV app when you run `expo prebuild` yourself. The scripts set it |
| `MATINEE_PHONE_ID` | `ch.matinee.mobile` | Application id of the phone app. Another id, such as `ch.matinee.mobile.next`, installs beside the store app with its own storage |
| `MATINEE_BUILD` | `2` | Build number, 2 to 99 |
| `MATINEE_IOS_DEVICE` | the one device connected by cable | Device UDID for `install-ios.sh` |
| `MATINEE_IOS_SIMULATOR` | iPhone 15, else the newest iPhone | Simulator id for the module tests |
| `MATINEE_SKIP_TESTS` | `0` | `1` skips the module tests in `build-ios.sh` |
| `MATINEE_TRANSLATIONS` | `../../matinee-translations` | Checkout of matinee-translations |
| `MATINEE_WEB` | `../../matinee-web` | Checkout of matinee-web |

The version comes from `package.json`. The Android version code is major * 1000000 + minor * 10000 + patch * 100 + build, so 2.3.0 with build 2 is 2030002. iOS and tvOS use the build number alone.

### Signing

| Build | Key |
|---|---|
| Android, Google Play | The upload key in `MATINEE_UPLOAD_KEYSTORE`, `MATINEE_UPLOAD_KEYSTORE_PASSWORD` and `MATINEE_UPLOAD_KEY_ALIAS`. Set `MATINEE_UPLOAD_KEY_PASSWORD` when the key has a password of its own |
| Android phone, sideload | `MATINEE_SIDELOAD_KEYSTORE`, by default `../matinee-mobile/android/sideload.keystore`, and `storePassword` in a `sideload.properties` beside it. `keyAlias` and `keyPassword` are optional there. Used only without an upload key |
| Android, no key found | The debug key |
| iOS and tvOS | The team in `appleTeamId` in `app.config.js` |

For your own Apple developer account, change `appleTeamId` and the bundle id. The phone app takes the id from `MATINEE_PHONE_ID`, the TV app from `bundleIdentifier` in `app.config.js`.

Android updates an installed app only when the application id and the signing key match and the version code is not lower. Compare the certificates with `apksigner verify --print-certs <apk>` before you install over an existing app. Uninstalling the app deletes its downloads and settings.

### Development

These commands start the phone app with live reload on a connected Android device or emulator. For the TV app, run `EXPO_TV=1 npx expo prebuild --platform android --clean` instead of the second line.

```bash
npm ci
npx expo prebuild --platform android --clean
npx expo run:android
```

On a Mac, use `--platform ios` and `npx expo run:ios --device`.

## Phone and tablet app

- **Library.** Home with Continue watching and Continue listening, a grid per library with sort and genre filters, and pages for films, series, people, artists, albums, audiobooks, watchlists and playlists. Hold a card of Continue watching to remove it.
- **Video.** Direct play when the device can decode the file, HLS otherwise. Audio, subtitle and quality selection, chapters, seek previews, skip prompts, next episode, picture in picture and a double tap that seeks 10 seconds. Starting the same title on a second device pauses it on the first.
- **Subtitles.** Size, color and background belong to the account. The timing moves in steps of 0.25 seconds and is saved per account and file. Burned-in subtitles ignore both.
- **Music and audiobooks.** A native player that keeps playing with the screen locked. Queue, lyrics, sleep timer, speed and favorites.
- **Trailers and extras.** Local extras play in the video player. An online trailer opens a page with the player of YouTube or Vimeo.
- **Settings.** The account settings of the web interface, including two-factor authentication, devices and Kids mode. Server administration stays in the web interface.
- **Languages.** English, German, Bernese German, French, Italian and Spanish.

### Connecting to a server

The connect page lists the servers that announce themselves on the home network. You can type an address instead.

- The address is that of the API, by default port 8080, or that of your reverse proxy. Port 3000 of the web interface is changed to 8080.
- An address without `http://` or `https://` is tried over HTTPS. A local address, such as a private IP address or a name ending in `.local` or `.lan`, is then also tried over HTTP.
- iOS and tvOS allow plain HTTP only for IP addresses, `.local` names and names without a dot. Names such as `nas.fritz.box` or `matinee.lan` need HTTPS. Use the IP address otherwise.
- A server in a container on a bridge network is not announced. Type its address.
- When the administrator has set a public address, the phone app connects through it if it answers within six seconds. Otherwise the app uses the home network address and says that it only works at home.
- `CORS_ORIGIN` on the server does not affect the apps.

Each sign-in creates a device token, which the app keeps in the Keychain on Apple devices and in its private storage on Android. The password is not stored. The device appears under **Settings**, **Security**, **My devices**, where you can revoke it.

Accounts of a redirect provider such as OpenID Connect sign in through the browser of the phone. When the server checks passwords against a directory, "Sign in with a local Matinee account" is for the accounts that exist only in Matinee.

To sign in a TV, open **More**, **Connect your TV** and scan the QR code on the TV. The phone and the TV must be in the same network.

### Downloads

Transfers run natively and continue in the background.

- The original file is downloaded when the device can play it. Otherwise the server converts it first. The limits for conversions are `DOWNLOAD_MAX_CONCURRENT` and `DOWNLOAD_AUDIO_MAX_CONCURRENT`, see [DOCKER.md](https://github.com/getmatinee/matinee/blob/main/docs/DOCKER.md#configuration).
- A download that would leave less than 500 MB free is refused.
- "Download on Wi-Fi only" is on by default. A waiting download shows "Waiting for Wi-Fi".
- A downloaded playlist follows changes on the server, checked at most every ten minutes. It is deleted when the playlist no longer exists.
- Without a connection, Home shows the downloads, and films and audiobooks resume at the last known position. Progress is sent when the server answers again.
- Downloads and queued progress belong to one account on one server. Another profile does not see them.
- Android shows a notification with the progress and a Cancel action. iOS posts "Downloads finished" when the last one finishes in the background. On iOS, a file the server has to convert starts only while the app is running.

### Profiles

Several accounts can stay signed in on one device. With two or more, the app starts with "Who is watching?". Add, switch and remove profiles under **More**, **Switch profile**.

A profile can have a PIN of four to six digits, set under **Settings**, **Security**, **Profile PIN**. The PIN keeps family members out of a profile. It does not protect the device against an attacker. In Kids mode "Switch profile" is hidden until Kids mode is turned off with its own PIN.

### Locking the player for children

In Kids mode the video player offers "Lock controls". To unlock, hold the padlock for about 1.5 seconds until "Release to unlock" appears, then let go.

On Android, locking also asks for [app pinning](https://support.google.com/android/answer/9455138), which blocks Home and Recents. If you decline, only the player controls are locked.

On iPhone and iPad, use [Guided Access](https://support.apple.com/en-us/111795) to block leaving the app:

1. Turn on Guided Access under Settings, Accessibility, and set a passcode.
2. Open the film in Matinee and triple-click the side, top or Home button.
3. Under Options, turn off the hardware buttons and keep Touch on.
4. Start the session.

### Links

The phone app opens these links while it is signed in:

| Link | Opens |
|---|---|
| `matinee://downloads` | Downloads |
| `matinee://search?q=<text>` | Search |
| `matinee://movies/detail?id=<id>`, `documentaries/detail`, `media/detail` | Film |
| `matinee://tv/detail?id=<id>` | Series |
| `matinee://music/detail?id=<id>` | Album |
| `matinee://audiobooks/detail?id=<id>` | Audiobook |
| `matinee://people/detail?id=<id>` | Person |

### Android Auto

Android Auto lists and plays music and audiobooks, including downloads while the server cannot be reached. Voice requests such as "play <artist> on Matinee" work.

Android Auto hides apps that do not come from Google Play. To show a build of your own:

1. Open the Android Auto settings on the phone, on most phones under Settings, Connected devices.
2. Tap the version row ten times to turn on developer mode.
3. Open the developer settings from the menu and turn on "Unknown sources".
4. Reconnect the car.

To test without a car, install the SDK package `extras;google;auto`, tap "Start head unit server" in the developer settings, connect the phone over USB and run:

```bash
adb forward tcp:5277 tcp:5277
$ANDROID_HOME/extras/google/auto/desktop-head-unit
```

`adb logcat -s MatineeMedia` shows browse errors, and `adb shell dumpsys media_session` lists the media sessions.

### CarPlay

CarPlay is not active. The code is present, but Apple has to grant the `com.apple.developer.carplay-audio` entitlement first. Without it CarPlay does not show the app, not even in the CarPlay Simulator.

To turn on CarPlay:

1. Request the entitlement for your bundle id through [Apple's CarPlay form](https://developer.apple.com/contact/carplay/).
2. Add `entitlements: { 'com.apple.developer.carplay-audio': true }` to the `ios` section of the phone app in `app.config.js`.
3. Regenerate the provisioning profile so that it carries the entitlement.
4. Run `npx expo prebuild --platform ios --clean` and build the app.
5. Connect the iPhone over USB and test with the CarPlay Simulator from Xcode's Additional Tools.
6. If the app does not connect, set `UIApplicationSupportsMultipleScenes` to `true` in `plugins/withCarPlay.js`. An iPad can then open a second app window.

### Update from the Capacitor app

The phone app replaces the older Capacitor app, [matinee-mobile](https://github.com/getmatinee/matinee-mobile). It installs over it as an update when the application id and the signing key are the same. A device on iOS 15.0 to 16.3 keeps the old version.

At its first start the app takes over:

- the sign-in
- the downloads
- playback progress that was not sent yet

Language and theme come back from the account. Sort orders, download and stream quality, volume leveling, repeat and the audiobook speed return to their defaults, and the music queue starts empty.

## TV app

- **Library.** Home with Continue watching and Continue listening and a row per library, search, and pages for films, series, people, artists, albums, audiobooks, watchlists and playlists. Library grids have an A-Z bar.
- **Video.** Direct play when the TV can decode the file, HLS otherwise. Chapters, seek previews, audio and subtitle selection, and the next episode after a countdown of 3 to 60 seconds, set under "Autoplay countdown (seconds)".
- **Music and audiobooks.** Playback continues while you browse, and "Now playing" in the header leads back to the player. Starting a video, signing out or switching the profile stops it.
- **Profiles.** As on the phone. The profile picture is set on the phone or on the web.
- **Trailers.** Online trailers show a QR code, because a TV has no browser. Kids mode hides them.
- **Languages.** The same as on the phone. The language belongs to the account.

The TV app has no downloads.

### Signing in

Use the remote, or scan the QR code on the connect screen with the Matinee app or with the camera of a phone in the same network. An account of a redirect provider needs the Matinee app.

- With the Matinee app, the TV is signed in as the account of the phone. No password is sent.
- With the camera, a page opens that the TV itself serves. There you enter the server address, the username, the password and the two-factor code if the account has one.

**Warning:** The page sends the password to the TV without encryption. On a network you do not trust, use the Matinee app or the remote.

### Remote control

| Key | Action |
|---|---|
| Back | One step back. On Home it asks "Close Matinee?" on Android TV and leaves the app on Apple TV |
| OK, held | Menu of an entry, for example to remove a title from Continue watching |
| Play/Pause | Pauses and continues music on every screen |
| Left and Right in the player | Move the cursor with a preview. OK seeks, Back cancels |

One press moves the cursor by 10 seconds. After three quick presses the step is 30 seconds, after seven it is 60 seconds. Holding the key moves the cursor continuously and gets faster after 2 and after 5 seconds.

## Known limits

- The Apple TV app runs in the tvOS simulator. It has not been tested on an Apple TV.
- Android Auto was tested with Google's Desktop Head Unit and a phone, not in a car.
- CarPlay is not active, and its code has unit tests only.
- The update over an installed Capacitor app has not been tested on a device.
- Picture in picture, app pinning and the relaunch by iOS after a background download have not been tested on a device.
- Android 16 ignores the landscape lock of the player on tablets, so the video follows the orientation of the tablet.
- The music queue is not restored after a restart of the phone app.
- Trailers and extras cannot be downloaded.

## Development notes

The server API is documented in [API.md](https://github.com/getmatinee/matinee/blob/main/docs/API.md). Contributions follow the [contributor guide](https://github.com/getmatinee/matinee/blob/main/CONTRIBUTING.md).

### Where the code lives

| Path | Content |
|---|---|
| `App.tsx`, `src/screens/`, `src/components/`, `src/hooks/` | TV app |
| `src/phone/` | Phone and tablet app, root component `PhoneApp.tsx` |
| `src/offline/` | Offline catalog and download manager. Screens import only `index.ts` |
| `src/audio/` | Music player of the phone app. Screens import only `index.tsx` |
| `src/` | Code of both apps, such as the API client `api.ts`, seek rules and progress queue |
| `src/theme.ts`, `src/layout.ts`, `src/phone/theme.ts` | Colors, type and sizes |
| `app.config.js` | Expo configuration of both apps |
| `plugins/` | Expo config plugins that edit the generated projects |
| `android/`, `ios/` | Generated by `expo prebuild`. Changes there are lost |

| Module in `modules/` | App | Content |
|---|---|---|
| `codec-support` | both | Codecs the device can decode |
| `server-discovery` | both | Browses for `_matinee._tcp` |
| `navigation-sound` | TV | Focus sound of Android TV |
| `downloads` | phone | Background transfers |
| `media-player` | phone | Music player, Android Auto and CarPlay |
| `phone-system` | phone | Orientation, app pinning and network changes |
| `qr-scanner` | phone, Android | QR code reader on ZXing. The iPhone uses `expo-camera` |
| `setup-server` | TV | Sign-in page the TV serves |
| `tv-keychain` | Apple TV | Token storage |
| `tv-scroll-view` | Apple TV | Switches off the reuse of native scroll views |

### Texts and shared code

The interface texts come from [matinee-translations](https://github.com/getmatinee/matinee-translations), and several modules in `src/` are copies from `lib/` in [matinee-web](https://github.com/getmatinee/matinee-web). Change them there, then run:

```bash
npm run sync-i18n
```

The command writes the catalogs, the language lists, the system texts of iOS and tvOS and the copied modules. The list of copies is in `scripts/sync-i18n.mjs`. Generated files say so in their header, except `src/i18n.system.json`. A new text needs no entry in this project. Call `t()` with its catalog key.

The A-Z order in `src/sortLetter.ts` must match the `sortExpr` SQL expression in `internal/api/media.go` of matinee-server.

### TV layout and focus

- tvOS lays out in 1920 x 1080 points, Android TV in 960 x 540 dp. Write sizes as tokens from `src/theme.ts` or `src/layout.ts`, or as `dp(n)` with the Android TV value. Do not pass measured values through `dp()`.
- Keep `removeClippedSubviews` off in `PosterGrid.tsx`. Android cannot move the focus to a clipped row.
- Android treats a `FocusGuide` without focus as one rectangle of its full width. A button beside it needs a guide of its own.
- Use `FocusPressable` or set `android_disableSound` on a `Pressable`. The app plays the click itself, controlled by "Button sounds".
- tvOS may delete AsyncStorage while the app is closed. Store what must survive with `src/durableStorage.ts`.
- Animations use the primitives in `src/components/motion.tsx`, which follow the reduce motion setting of the system.

### Generated projects

- `plugins/withMinimalPermissions.js` removes the permissions the Expo template adds. The TV app requests only `INTERNET` and `ACCESS_NETWORK_STATE`.
- `plugins/withNoBackup.js` keeps the app data, and with it the device token, out of Android backups.
- `expo.autolinking` in `package.json` excludes `expo-file-system` on both platforms. On iOS it would break background downloads.
- `react-native.config.js` leaves `react-native-webview` out of the tvOS build. A component library whose podspec does not list tvOS crashes the TV app as soon as the generated component list loads, so add it there.
- Leave `android.builtInKotlin` and `android.newDsl` at `false`. The build fails to configure otherwise.
- Keep the pixel sizes when you replace an image in `assets/`.
- Test background downloads on a device. The iOS simulator behaves differently.

### Tests

```bash
npm run typecheck
npm test
npm run lint:dead
```

`npm test` checks that the generated files are current, checks the use of texts and type sizes, and runs the unit tests. It needs matinee-translations and matinee-web:

```bash
MATINEE_TRANSLATIONS=/path/to/matinee-translations MATINEE_WEB=/path/to/matinee-web npm test
```

The build scripts run the native module tests. To run them alone on Android, generate the project of the target and run its command in `android/`, the first for the phone app and the second for the TV app:

```bash
./gradlew :downloads:testDebugUnitTest :media-player:testDebugUnitTest :phone-system:testDebugUnitTest :qr-scanner:testDebugUnitTest
./gradlew :codec-support:testDebugUnitTest :setup-server:testDebugUnitTest
```

On a Mac, `scripts/test-ios-modules.sh` runs the XCTest suites on an iPhone simulator and writes the logs to `ios/build/test-<pod>.log`.

`node ../../matinee-web/scripts/check-comments.mjs .` checks the comment rules.

### CI

`.github/workflows/build-android.yml` runs on pushes to `dev` and `main`, on pull requests, on `v*` tags and by hand. It runs the type check and the tests, builds both Android apps and uploads `matinee-tv-apk` and `matinee-mobile-apk`. Branch builds are signed with the debug key and only meant for testing.

A `v*` tag must match the version in `package.json`. Its build signs each app with its own upload key and attaches both APKs and a `SHA256SUMS` file to the GitHub release. The keys come from the repository secrets `MATINEE_UPLOAD_KEYSTORE_B64`, `MATINEE_UPLOAD_KEYSTORE_PASSWORD` and `MATINEE_UPLOAD_KEY_ALIAS` for the TV app, and from the same names with `MATINEE_PHONE_UPLOAD_` for the phone app. A missing secret stops the build. No workflow uploads to a store or builds the Apple apps.

An APK from the GitHub release and an installation from Google Play cannot update each other when Google Play signs the app with its own key. Uninstall one before you install the other.

## Support the project

Matinee is free software. You can support its maintenance through [GitHub Sponsors](https://github.com/sponsors/getmatinee) or [Ko-fi](https://ko-fi.com/matinee). The phone and tablet apps cost CHF 3 once in the Apple App Store and on Google Play, which goes toward store fees, hosting, server rent and electricity. The TV app is free of charge, and so is building any of the apps from source.

## License

AGPL-3.0-or-later. The name and the logo are covered by [TRADEMARKS.md](https://github.com/getmatinee/matinee/blob/main/TRADEMARKS.md).
