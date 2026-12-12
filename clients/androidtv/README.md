# VMN TV · Open horizon

A picturesque, remote-operated VMN dashboard and app launcher for Android TV and Fire TV.
First target: the owner's Fire OS 8.1.4.4 device (Android 11). Minimum Android API 26.

## Use

Sideload the debug APK and open **VMN · Open horizon**. It goes straight to the saved VMN
server, initially `https://vmn.alai-aldebaran.ts.net`. **Menu → Connection settings** lets
you change the server. Connectivity comes from the owner's Italy router.

For a new or expired sign-in, choose **Get a TV code**, open the address shown on a
phone or laptop, and approve the code while signed in there. A password and TOTP (when
enabled) still work directly on the TV. Older servers offer the password form. After
signing in, choose a Workspace. VMN keeps the normal WebView session and restores the
last Workspace for the account while the session and membership are valid. **Change
Workspace** opens the picker. Use **Sign out** before sharing a TV with another account.

The APK includes the dashboard and works with the existing 0.18.0 API. Code sign-in
requires the server's TV pairing endpoints and `/tv-pairing` page. The browser version
of the TV dashboard is also built at `/tv.html`.
`/tv.html?demo=1` is an explicitly labelled scenic demo, with fictional tasks/weather
and no API requests. The APK's **Preview offline demo** works without a VMN connection.

- Use Channel Up and Channel Down to cycle through Home, News, Calendar, Apps and
  Ambient. News and Calendar appear when their Workspace tools are enabled.
  The translucent CH arrows on the right show both directions. Remotes with a direction
  pad can focus and select an arrow or a page tab.
- Home always opens with scenery and a clock. During a VMN outage it shows the local moon
  phase and an offline message in What to do next. Apps stays available. A successful visit
  to a Workspace with a Celestial location saves that location on the TV for moonrise,
  moonset, sunset and public weather. A fully disconnected TV can show its last public
  reading for up to three hours. Home retries VMN when the app returns to the foreground,
  the network reconnects or its retry interval elapses.
- Online weather uses the existing VMN provider, location and unit rules. Offline weather
  uses [Open-Meteo](https://open-meteo.com/en/docs) from the TV using the cached rounded
  coordinates. Weather will be unavailable offline until a Workspace location has loaded.
- News shows a headline summary from the selected Workspace's published Daily Planet.
  Select it to open the full-screen edition. Use Up and Down to read, and Back to return.
  Calendar shows one week at a time, including projected repeating events. Home shows
  the first three due tasks and keeps their dates and assignees visible.
- Apps uses the dashboard header and channel controls. Select **Add apps** to choose
  installed apps. Hold Select on a pin to manage it. VMN supports up to 12 pins. YouTube Music opens
  the installed app when available, with YouTube as the fallback.
- **Settings → Appearance** saves the theme and scenery independently for each VMN
  account and Workspace on this TV. The startup logo stays in view while the TV verifies
  the last Workspace and loads its look. Offline Home uses the last available look.
  Galactic Guide uses the starfield and painted weather illustrations.
- **Settings → Ambient Mode** keeps the idle delay and manual playback sound, and adds
  **My Scenes**, **Discover** and **Import**. Open **Ambient** from the top row or by
  changing channel, then select **Play ambient scene**.
  Idle playback is silent and reduced motion displays a still. The existing blended
  fireplace is the default.
- **Menu** opens TV apps, Home and connection settings, local login removal and About.

### Ambient scene catalogue and imports

See the [Ambient Mode guide](ambient/README.md) for the catalogue schema, scene
publishing, local storage, supported media and Fire TV file picker limits.
Use `-PtvAmbientPreview=true` to build **VMN TV Ambient Preview** for side-by-side
installation with the original offline preview. Set `-PvmnAmbientCatalogueUrl`
when an approved catalogue is ready to use.

### Use VMN as Home

Open **TV Settings → Home button → Use VMN as Home → Choose the system Home app** and choose VMN if the TV
offers it. On Fire TV, **Enable Fire TV Home redirect** adds an optional Accessibility
service. Turn off any other launcher override before enabling **VMN Home redirect** in
Accessibility. Amazon Home stays registered with the system. When its Home screen
appears, the service opens VMN. The service receives Amazon Home window identifiers
only and has no screen-content or remote-key access. **Turn off Fire TV Home redirect**
disables the service from the same menu.
When opened as Home, Back at the connection screen opens the VMN menu and keeps the
setup screen available.

Some Fire OS builds hide the Accessibility service picker. After opting in inside VMN,
check the enabled components with `adb shell settings get secure enabled_accessibility_services`.
On your own ADB-connected TV, the component to enable is the installed package name
followed by `/org.vergissmeinnicht.tv.HomeRedirectService`. The base package is
`org.vergissmeinnicht.tv`; the Ambient preview package is `org.vergissmeinnicht.tv.ambient`. If VMN will be the
only enabled service, use the commands below. If other services are enabled, preserve
their colon-separated entries and remove any competing Home override before appending VMN.

```sh
adb shell settings put secure enabled_accessibility_services org.vergissmeinnicht.tv/org.vergissmeinnicht.tv.HomeRedirectService
adb shell settings put secure accessibility_enabled 1
```

## Build

Use the repository's locked pnpm install and web build, JDK 17+, Android SDK 35 and
Build Tools 35.0.0. Android Gradle Plugin 8.9.2, Kotlin 2.1.20 and Gradle 8.13 are pinned.
The wrapper pins the official Gradle SHA-256; resolved Android dependencies are locked.
The new runtime dependency is Kotlin standard library (Apache-2.0); JUnit 4.13.2
(EPL-1.0) is test-only. No UI, authentication, media or analytics library was added.

```sh
pnpm install --frozen-lockfile
pnpm build
node clients/androidtv/prepare-assets.mjs
cd clients/androidtv
./gradlew :app:assembleDebug :app:lintDebug :app:testDebugUnitTest
```

Set `ANDROID_HOME` or an ignored `local.properties` with `sdk.dir` for your SDK.
The APK is `app/build/outputs/apk/debug/app-debug.apk`. The debug signing key is local
and excluded from source; this is a development APK, not an app-store release. Updates
must use the same signing key or Android requires uninstall/reinstall. A production
signing/release workflow and app-store publication remain separate work.

Build with `-PtvPreview=true` on the Gradle invocation for a side-by-side installation
named **VMN TV Offline Preview**. Its local login and pins start fresh. The regular package
uses its original identifier when this property is omitted.

For optional ADB installation on your own connected TV:

```sh
adb connect YOUR_TV_IP:5555
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Enable ADB and unknown-app installation on the TV as required by its firmware. Alternatively
transfer the APK using your usual sideload tool.

## Verify and extend

```sh
pnpm --filter @vergissmeinnicht/web typecheck
pnpm exec eslint apps/web/src/tv apps/web/src/i18n/index.ts apps/web/vite.config.ts clients/androidtv/*.mjs
pnpm exec vitest run apps/web/src/tv/ambient.test.ts apps/web/src/tv/navigation.test.ts apps/web/src/moon.test.ts apps/web/src/precache-manifest.test.ts
# Serve apps/web/dist (or app/src/main/assets) on port 3000 first:
CHROMIUM_PATH=/usr/bin/chromium node clients/androidtv/check-dashboard.mjs
```

The repeatable browser check uses mocked API answers, never a real account. It checks
TV sizes 1920×1080, 1280×720 and 960×540, 320px layout, demo network isolation,
remote focus, scenery, fireplace exit/idle/reduced motion, the Ambient picker with
a mocked native library, escaped task text,
weather-off, Moon gate changes and revoked Workspace access. Android unit tests cover
origin validation/confusion and prohibited schemes/credentials. Android lint has
nonfatal TV-orientation, banner-raster and native string-localization warnings.

Browser checks also pass against the exact asset directory bundled into the APK.
Physical Fire TV navigation, sign-in over the Italy router, app launches, YouTube audio,
screen sleep and default Home selection remain device checks. No real credentials were
used and no server was deployed, released or changed. Full Android advisory/store review
is not claimed by the development build.

Keep future panels as bundled presentation components with a read adapter to existing
authorized APIs. The web dashboard keeps the existing focus navigation. Apps and Ambient use fixed
same-origin routes authenticated with a per-view capability. Android still controls
the installed-app picker and launches. The dashboard has no JavaScript interface for
invoking arbitrary native code.
Future playback controls, custom widgets and persisted layouts need explicit
design and tests; no downloaded plugin code or speculative framework is introduced.

Source and licence: https://github.com/crimsonclyde/vergissmeinnicht · AGPL-3.0-only.
Existing artwork provenance: `apps/web/src/places/ARTWORK.md`. Licence and web dependency
notices are included with the APK assets.


## GitHub Actions test APK

The **Android TV test APK** workflow (`.github/workflows/androidtv.yml`) runs on
TV/web/shared-domain/build-input pushes. After merging it to the default branch, it can
also be started from **Actions → Android TV test APK → Run workflow**, choosing a branch.
Open a successful run and download `vmn-tv-test-<run>-<attempt>` under **Artifacts**.
Unzip it to get `app-debug.apk`, its SHA-256 checksum and these setup notes. APK artifacts
expire after 14 days; check reports and fictional screenshots expire after seven days.

The job validates the exact bundled dashboard, builds/lints/tests Android and verifies
the APK signature before uploading it. Actions are pinned to verified release commit
SHAs, checkout does not retain credentials and the token is read-only. No secrets,
production signing key, live account, server deployment or GitHub Release is involved.
GitHub-hosted runners generate a fresh debug signing key each run: switching between
these APKs may require uninstall/reinstall, clearing the TV's saved login and pins.
