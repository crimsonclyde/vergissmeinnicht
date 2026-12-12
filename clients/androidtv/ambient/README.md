# Ambient Mode

Open **Settings → Ambient Mode → Choose a scene**. **My Scenes** holds the bundled
fireplace, still landscape and samples, plus installed catalogue scenes and personal videos.
The **Ambient** page lists the playable videos directly. **Discover** also lists
the seven bundled videos and checks the online catalogue when configured. Four
new 720p loops animate the shared scene references. The painted Northern Coast,
Ligurian Mist and Riverside Evening remain available. **Still images** is a single
slideshow that switches between the four shared views every 30 seconds.

**Import** adds
a private copy from a direct HTTPS link or the TV's file picker. Choose **Activate** to set the scene. Open **Ambient** with the top
navigation or Channel keys, then select **Play ambient scene**. Set an idle delay
with the **Start after** buttons in Settings. Manual playback uses the sound, source and volume in Settings. Idle
playback is silent. Back returns to the picker or dashboard, and any remote key
dismisses playback. Reduced motion uses a still image.

## Build and configure

The preview deliberately ships with an empty catalogue endpoint. Set the build
property `vmnAmbientCatalogueUrl` to an approved direct HTTPS JSON endpoint. For
example, after editing the placeholder:

```sh
./gradlew -PtvAmbientPreview=true -PvmnAmbientCatalogueUrl=https://media.example.invalid/catalogue.json \
  :app:assembleDebug :app:lintDebug :app:testDebugUnitTest
```

The example host is reserved for documentation. `tvAmbientPreview` builds
`org.vergissmeinnicht.tv.ambient`, which can be installed alongside the existing
offline preview and the regular APK. Its first installation has its own app storage,
pins and sign-in. Building the regular app with the same package and signing key
reads the existing TV screensaver settings and fills in the new audio defaults.

The four preview loops were made from the owner's shared images. Each MP4 is a
12-second, silent H.264 loop with local motion in the aurora, light, water or
clouds. The same source views supply the slideshow. Their posters and clips
add about 5 MB. To re-render the pack, run
`python3 clients/androidtv/ambient/render-scene-pack.py apps/web/public/tv-media AURORA FOREST COAST MOUNTAINS`
from the repository root with Pillow, NumPy and FFmpeg installed. The three
earlier paintings come from the [VMN Places artwork](../../../apps/web/src/places/ARTWORK.md).
Remote scenes continue to use separate catalogue downloads.

## Catalogue and publishing

[Version 1 schema](catalogue.schema.json) · [Fictional example](catalogue.example.json)

The empty catalogue is `{"schemaVersion":1,"scenes":[]}`. The example illustrates
the shape with reserved domains, fabricated sizes and placeholder checksums. It
provides no artwork, media or rights claims for a real scene.

1. Choose material whose licence allows redistribution and editing, including every
   poster, preview and audio track. Prefer owned media, CC0, public-domain or CC BY
   material. Record the verified author, original source, licence and licence URL.
   v1 also accepts CC BY-SA 4.0 when the derivative and distribution meet its terms.
   Keep the media rights record with the catalogue and its assets. The VMN source
   licence does not grant rights to the media.
2. Produce an MP4 with H.264 and optional AAC at 1080p. Supply another variant at
   3840 × 2160 in H.264 or HEVC where appropriate. Provide a H.264 preview no
   longer than 30 seconds, up to 1280 × 720 and 24 MiB. Keep a JPEG, PNG or WebP
   thumbnail at or below 1280 × 720 and 384 KiB. An optional M4A file adds an
   independently looped AAC track. Prepare the visual seam and audio tails in the
   source edit before encoding and test the rendered output. Use `repeat` for a
   clip that has not been authored as a seamless loop.
3. Host the immutable, versioned media files on a static HTTPS origin that returns
   their full bodies with HTTP 200 on the final URL. GitHub Pages or a separate
   static project can serve the catalogue. Put large media on a suitable direct
   HTTPS static host. Redirect-only links, playlists and pages embedding players
   are unsuitable. Use `stat -c %s FILE` and `sha256sum FILE` to populate every
   asset's byte size and digest, including thumbnails, previews and audio.
4. Keep each slug stable and unique, and increment the integer scene version when
   changing media or published metadata. Supply English text under `en`. The app
   tries its full locale, language and then English. Validate the JSON against the
   schema and open it from a test build. The app also checks unique scene IDs,
   distinct variant tuples, URLs, text and downloaded media. Publish assets first
   and update the catalogue last. Owners choose if and when to install an update.

The client accepts at most 512 KiB of catalogue metadata, 80 entries and eight
variants per entry. HTTPS establishes the publisher connection and the app validates
the whole structure before it replaces the saved catalogue. Asset checksums validate
the bytes named by that catalogue. A failed refresh leaves the previous catalogue
available and disables online download actions until a refresh succeeds.

## Android storage and playback

The signed dashboard provides the picker. A per-WebView capability guards the
native Ambient routes. A local Android worker copies one user-requested transfer at
a time into an app-private, no-backup directory shared across Workspaces. Media
never enters the VMN backend. Local imports use only a temporary read grant from the
system picker. An HTTPS import does not save its URL or send VMN credentials.

Files use app-generated paths and fixed leaf names. The worker checks free space
and a 32 MiB reserve, streams and hashes staged files, checks metadata and codecs,
and publishes the complete scene directory with an atomic rename. Interrupted
staging is discarded on process restart. Retry starts a fresh transfer. A replaced
version stays playable until the replacement finishes. Removing a scene releases
its media storage. The library display counts the catalogue cache, thumbnails,
preview and installed bytes. The cached catalogue and the small preview and
thumbnail assets are independent of VMN connectivity. The last downloaded preview
is kept for the current process. The package's built-in assets use separate space.

The scene choice, delay, mute, audio source and volume use the existing device-local
screensaver preference for the configured VMN origin. Workspace scenery stays scoped
to its account and Workspace. The library uses stable IDs and versions, with
category, season and loop metadata available for future selection policies.

Playback reuses the bundled fireplace loop and maintains its baked video and audio
blend. Installed scenes use a native MediaPlayer surface. Automatic quality
selection uses the active display's physical mode and the device's decoder
capabilities. Discover also exposes explicit compatible variants. Native playback
opens local files only, and the dashboard pauses VMN and weather requests while it
plays. An explicit transfer started earlier can finish in the background. The TV
checks installed file lengths and verifies the hashes on the first play after
restart. Missing, damaged or rejected media falls back to a bundled still. Both
video and audio players are released on exit. AAC padding, timing and codec
behavior depend on the authoring and device, and a personal video uses basic repeat.

## File selection and device checks

Android's document picker shows only volumes exposed by installed providers. VMN
first tries `ACTION_OPEN_DOCUMENT`, then `ACTION_GET_CONTENT` if needed. If neither
is available it shows a message and leaves HTTPS import usable. USB needs a mounted
volume and a TV provider that exposes it to the picker. The captured
AFTCUD6595 Fire OS 8 inventory contains an enabled `com.android.documentsui`
package. Its presence does not establish that the video picker opens or enumerates
a USB drive on the current firmware. [Android Storage Access Framework](https://developer.android.com/training/data-storage/shared/documents-files) · [Fire TV platform and model identification](https://developer.amazon.com/docs/device-specs/identify-fire-tv-devices)

Use direct public HTTPS links to MP4 files, with no redirects. Videos use H.264 or
HEVC and optional AAC. Links are entered in the TV picker using its system keyboard.
Phone/browser handoff for a video URL would require a separate pairing path and
is outside this preview.

Physical checks remaining:

- On the target Fire TV, test remote focus through all three tabs, preview and Back,
  a TV-keyboard URL import, the picker, and a mounted USB drive.
- On a UHD-capable Android TV or Fire TV with a 4K display, verify display-mode
  selection, H.264 and HEVC decoding, aspect ratio and multi-hour playback.
- Use approved hosted media to test cancellation on a slow link, retry after a
  restart, and a complete video and independent audio loop. Listen for padding,
  gaps or clicks and verify both tracks stop when leaving Ambient Mode.
- Drop both internet and VMN connectivity after installation. Verify My Scenes,
  offline playback and cached Discover, then repeat with damaged media and low
  storage. Validate that the built-in fireplace still looks and sounds as expected.
