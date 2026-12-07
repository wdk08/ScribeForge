# ScribeForge 2.0.0 release preparation

The source version remains **1.0.2**. The owner will run `npm run release`, select major/2.0.0 and confirm the tag. No 2.0.0 version bump, tag, installer packaging, release publication or Hosting deployment is part of this preparation.

## Backend compatibility

The owner confirmed successful production deployment, all 58 backend emulator tests and production verification checks. Independent read-only checks confirmed the required production Functions are present: initializeAccount, completeAccountSetup, setScribeForgeSync, commitCompressedProject, reserveUpload, uploadReserved, downloadManaged, publishing and cleanUploads. All registered ScribeForge Firebase web configuration fields match the client. Both new callable endpoints reject anonymous requests with HTTP 401/UNAUTHENTICATED.

Client emulator tests exercise the current source contracts for independent defaults/choices, managed manifests, callable revision commits, idempotent retries, stale-write rejection, quota refusal, asset cleanup, authenticated reads, suspension/session controls, cross-device offline conflicts and publication permissions. No authenticated production writing or test-account creation was performed during frontend preparation; authenticated production verification is the owner's reported backend result.

## Final validation

- Release identity/version/storage preflight and JavaScript syntax checks pass.
- 36 JavaScript regressions, 22 browser regressions and eight native Rust tests pass. The normally ignored native callback fixture is explicitly exercised by the authentication acceptance tests.
- The complete 12-workflow ScribeForge emulator acceptance suite passed in one final run against the updated backend source.
- Production Pages/browser and root-URL Hosting builds pass, with offline smoke checks. They contain the registered production app configuration and exclude the demo configuration/test entry points.
- Existing STF formatting, IDs, cover artwork and local-storage isolation remain compatible. Compression round trips and performance measurements are in storage-benchmarks.json.

## Desktop distribution and updater signing

The workflow targets aarch64-apple-darwin, x86_64-apple-darwin and x86_64-pc-windows-msvc and requires all three installers before publishing. Asset upload retries, integrity readback and version-bound updater signature verification are implemented. The production bundle ID remains com.scribeforge.desktop, the development ID stays separate, and the updater endpoint is the ScribeForge GitHub release's latest.json.

Updater signing setup is complete. The configured application key matches the repository SCRIBEFORGE_UPDATER_PUBLIC_KEY variable; both TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD secret names are present. GitHub checks expose metadata only, not secret contents. No private key or password was read or committed by this preparation. Actual CI signing/verifying remains the check that the encrypted key/password and produced artifacts match. The existing v1.0.2 installers lack updater trust configuration; install the first updater-enabled 2.0.0 manually. The explicit manual-only fallback remains available, but is not selected for this release.

No installers were built in this preparation. Local native tests validate the updater against controlled signed fixtures; actual Intel/Windows packaging and installed-update/restart checks remain platform release validation.

## Hosting and known limitations

Automatic Hosting deployment remains explicitly disabled (`if: false && ...`) and the intended destination remains scribe-forgestudios.web.app. Pages deployment is manual. No production IAM, quotas, billing or flags were changed. The secure Hosting boundary remains separately approved infrastructure work.

Publication PDFs remain rasterized; native print produces selectable text, but automatic byte capture and print-layout parity are not implemented. Dust jackets/flaps are unsupported by the current schema. Real native Google OAuth and installed-app update/platform checks remain manual. See PDF-PUBLISHING.md and FORGESTUDIOS-VALIDATION.md.

## Owner release steps

After the approved source commit is pushed and the checkout is clean, run `npm run release`, select major or 2.0.0, review validation and type v2.0.0 only when ready. The script synchronizes versions, commits and atomically pushes the tag; GitHub Actions then builds the three installer targets. Configure updater signing first if automatic delivery is required. Keep Hosting disabled through this desktop release.

## Signed-updater preparation follow-up

Public-key configuration/preflight now supports a committed ScribeForge key, encrypted GitHub secrets and a matching public variable. CI verifies actual bytes and signed version with the official plugin, and assembly prevents Mac architecture name collisions and retains manifest release notes. All local regression and signature-fixture checks pass; the owner completed the real key setup and public/GitHub readiness checks pass. See UPDATER-SIGNING.md for exact commands and validation boundaries. No private key was generated/read and no release, version change, Hosting deployment or IAM change was performed.

## Final configured-key preflight

The validation-only `npm run release -- --check v1.0.2` checks GitHub public-key/secret-name setup, release identity, syntax, all 36 JavaScript tests, the production browser build/Pages smoke test, 22 browser cases and eight native Rust tests. No version bump, tag or publication occurs in this mode. A staged-source audit checks for private keys, service-account credentials, password literals and credential files before the authorized main-branch commit/push. Only the public verification key belongs in the Tauri configuration. Hosting remains disabled and no production IAM changes are made.
