# ScribeForge 2.0.0 preparation

## Local implementation

Shared account dialogs, profile/menu/settings, badges, publishing and About/updater behavior reuse ScriptForge's implementation with ScribeForge's indigo styling. Authentication now incorporates ScriptForge's local 2.0.2 corrections: independent accessible password visibility toggles, registration confirmation, inline validation/autofill attributes, preinitialized Google popup handling, and cancellable native callback transport. The callback accepts delayed/preconnected HTTP sockets, reports initialization failures with retry/cancel, uses temporary in-memory browser credentials, checks secret paths/origins, and cleans up on cancellation/timeout. A cancellation/loading-error race found during ScribeForge tests is also fixed.

The unified library preserves originals and stable IDs, separates account caches, supports anonymous/offline writing, resumes local pending changes, and makes recoverable copies before conflict replacement. Signing in from an anonymous editor saves and returns to the library. Local STF format and production/development native identifiers remain unchanged.

New signed-in users have default-enabled ScribeForge sync but see the device upload notice before any transfer. Legacy users without the independent preference choose explicitly or defer. ScriptForge's preference is never changed. Preferences are refreshed on foreground/reconnect and before uploads.

## Synchronization and storage

Cloud writes wait for five seconds of inactivity, with a two-minute checkpoint during continuous writing. The previous 30-second checkpoint is removed. Foreground account refresh no longer forces immediate uploads. Local autosave/recovery timing is unchanged. Changes arriving during uploads remain queued, transient failures back off, and stale revisions preserve local content for conflict review. Idle/unchanged manuscripts upload nothing. Discovery remains incremental and foreground-throttled without continuous Firestore polling/listeners.

Snapshots are versioned compact JSON/gzip with separately hashed, managed binary artwork. Gzip runs in a worker; bounded decompression yields to the editor. Native STF fields, rich styles, text/Unicode, settings and cover geometry round-trip exactly. Immutable hash slots reuse unchanged artwork. Reservations use managedManifest and manifests commit only through commitCompressedProject. Backend cleanup replaces client retirement calls. Downloads use the authenticated proxy and validate integrity before replacement.

Run `node scripts/benchmark-cloud.mjs --download` once to cache the public-domain corpus, then `node scripts/benchmark-cloud.mjs` to reproduce the report. The corpus is varied Austen/Melville prose rather than repeated filler; source URLs and hashes are recorded in [storage-benchmarks.json](storage-benchmarks.json). It includes mixed fonts/marks/colors, paragraph indents/spacing, Unicode/emoji, manual breaks and front/two-panel/wrap covers. Artwork referenced twice is stored once. No private manuscripts are read.

Dust jackets, flaps and inline manuscript image nodes do not exist in the current editor schema. Unknown native fields are rejected rather than silently discarded; no dust-jacket preservation claim is made.

## Local testing

Use Node 22 and Java 21+. From `/Users/williamkapadia/Developer/ForgeStudios/scribeForge`:

```sh
SCRIBEFORGE_EMULATOR_PORT_OFFSET=5000 npm run forge:emulators
```

In a second terminal:

```sh
SCRIBEFORGE_EMULATOR_PORT_OFFSET=5000 npm run dev:browser
# Browser: http://localhost:4273
# Or use the same offset with npm run dev:mac
```

Development uses demo emulators and never silently falls back to production. Browser anonymous writing works without emulators. Existing local files are not migrated into production by tests. Choose Continue on the new-account upload notice to exercise automatic sync; use a second browser profile for another device, and disable network to check offline recovery. Test legacy choices with emulator-only fixtures rather than editing production profiles.

Automated checks:

```sh
npm test
npm run test:browser
npm run test:desktop
SCRIBEFORGE_EMULATOR_PORT_OFFSET=5000 npm run forge:emulators -- 'cd /Users/williamkapadia/Developer/ForgeStudios/scribeForge && npx playwright test --config playwright.forge.config.js'
npm run build:browser
npm run build:hosting
npm run test:pages
npm run test:hosting
```

The contract-test server fixes its emulator offset to 5000 and blocks production browser requests. Native auth tests use the actual Rust loopback fixture against the Auth emulator, including credential handoff, cancellation and missing-module handling. They never install or update the actual application.

On this machine, available temporary toolchains are `/tmp/forge-firebase-tooling/node-v22.23.5-darwin-arm64/bin` and `/tmp/forge-firebase-tooling/jdk-21.0.13.1+2/Contents/Home/bin`; add both to PATH and set FIREBASE_EMULATORS_PATH=/tmp/forge-firebase-tooling/emulators if they are not already configured. These external tooling paths are optional machine-specific conveniences.

## PDF, releases and Hosting

[PDF-PUBLISHING.md](PDF-PUBLISHING.md) records the selectable-text investigation. System PDF printing preserves embedded selectable text; automatic publication still uses raster pages until print-byte capture and layout parity are implemented safely.

Versions stay at 1.0.2. The owner authorized committing and pushing the prepared source. No version tag, release run or Hosting deployment is part of this preparation. See RELEASE-READINESS.md for final checks and the missing repository updater signing configuration. Existing signing/updater and manual release infrastructure remain intact. Browser production builds exclude emulator configuration and test entry points. Pages retains /ScribeForge/; Hosting targets root / on the existing scribe-forgestudios site. Automatic Hosting deployment is disabled in source until approval of the secure boundary described in [the backend handoff](FORGESTUDIOS-BACKEND-HANDOFF.md).

Pages and Hosting have different browser origins. Keep the old origin accessible and explain STF export/import or approved synchronization before cutover; the new origin cannot read old-origin IndexedDB directly.

## Usage and rollout

Continuous writing now produces about 30 periodic snapshot uploads/hour, versus about 120 at 30 seconds, excluding edits after pauses, artwork and publishing. A five-second pause can flush earlier, so this is not an absolute hourly cap. Unchanged snapshots incur no upload. Managed snapshot commits add backend validation/ledger reads and transactional writes; each newly uploaded blob consumes the existing monthly upload operation allowance. Reused images do not. Quota cleanup is backend-owned and does not immediately refund still-staged objects. No quotas were raised.

Recommended order: approve/deploy the documented backend rules and Functions together; complete production provider/domain and isolated smoke checks; verify native OAuth, custom fonts, Windows/Intel and installed updater behavior; approve version/release preparation; then approve and verify the existing-site Hosting trust boundary before enabling automatic deployment. Keep browser-origin migration and recovery instructions available throughout.
