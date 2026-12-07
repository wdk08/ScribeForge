# ScribeForge 2.0.0 release preparation

The source version remains **1.0.2**. The owner will run `npm run release`, select major/2.0.0 and confirm the tag. No 2.0.0 version bump, tag, installer packaging, release publication or Hosting deployment is part of this preparation.

## Backend compatibility

The owner confirmed successful production deployment, all 58 backend emulator tests and production verification checks. Independent read-only checks confirmed the required production Functions are present: initializeAccount, completeAccountSetup, setScribeForgeSync, commitCompressedProject, reserveUpload, uploadReserved, downloadManaged, publishing and cleanUploads. All registered ScribeForge Firebase web configuration fields match the client. Both new callable endpoints reject anonymous requests with HTTP 401/UNAUTHENTICATED.

Client emulator tests exercise the current source contracts for independent defaults/choices, managed manifests, callable revision commits, idempotent retries, stale-write rejection, quota refusal, asset cleanup, authenticated reads, suspension/session controls, cross-device offline conflicts and publication permissions. No authenticated production writing or test-account creation was performed during frontend preparation; authenticated production verification is the owner's reported backend result.

## Final validation

- Release identity/version/storage preflight and JavaScript syntax checks pass.
- 32 JavaScript regressions, 22 browser regressions and eight native Rust tests pass. The normally ignored native callback fixture is explicitly exercised by the authentication acceptance tests.
- The complete 12-workflow ScribeForge emulator acceptance suite passed in one final run against the updated backend source.
- Production Pages/browser and root-URL Hosting builds pass, with offline smoke checks. They contain the registered production app configuration and exclude the demo configuration/test entry points.
- Existing STF formatting, IDs, cover artwork and local-storage isolation remain compatible. Compression round trips and performance measurements are in storage-benchmarks.json.

## Desktop distribution and updater gap

The workflow targets aarch64-apple-darwin, x86_64-apple-darwin and x86_64-pc-windows-msvc and requires all three installers before publishing. Asset upload retries, integrity readback and version-bound updater signature verification are implemented. The production bundle ID remains com.scribeforge.desktop, the development ID stays separate, and the updater endpoint is the ScribeForge GitHub release's latest.json.

GitHub currently reports no repository Actions secrets or variables. Therefore updater signing is **not configured**: TAURI_SIGNING_PRIVATE_KEY and SCRIBEFORGE_UPDATER_PUBLIC_KEY are missing, as is the optional private-key password secret. Platform signing credentials are also absent. The current v1.0.2 release contains only three manual installers. The existing workflow can produce manual installers (ad-hoc macOS, unsigned Windows), but will omit signed updater artifacts/latest.json until the owner supplies a ScribeForge-specific key pair. No key was read, generated or committed. Do not describe automatic update delivery as production-ready until this is resolved.

No installers were built in this preparation. Local native tests validate the updater against controlled signed fixtures; actual Intel/Windows packaging and installed-update/restart checks remain platform release validation.

## Hosting and known limitations

Automatic Hosting deployment remains explicitly disabled (`if: false && ...`) and the intended destination remains scribe-forgestudios.web.app. Pages deployment is manual. No production IAM, quotas, billing or flags were changed. The secure Hosting boundary remains separately approved infrastructure work.

Publication PDFs remain rasterized; native print produces selectable text, but automatic byte capture and print-layout parity are not implemented. Dust jackets/flaps are unsupported by the current schema. Real native Google OAuth and installed-app update/platform checks remain manual. See PDF-PUBLISHING.md and FORGESTUDIOS-VALIDATION.md.

## Owner release steps

After the approved source commit is pushed and the checkout is clean, run `npm run release`, select major or 2.0.0, review validation and type v2.0.0 only when ready. The script synchronizes versions, commits and atomically pushes the tag; GitHub Actions then builds the three installer targets. Configure updater signing first if automatic delivery is required. Keep Hosting disabled through this desktop release.
