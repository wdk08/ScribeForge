# ScribeForge v2.0.0 run #5: failure analysis and recovery

## Evidence inspected

The complete GitHub CLI logs for run 47927397448 (attempt 1, commit d1d6416de309f9c24ef0c78dc68f077384eb455f) were downloaded and reviewed, including all 1,027 Intel and 1,024 Apple Silicon job-log lines. The Windows log and artifact metadata were inspected as well.

- [Intel job](https://github.com/wdk08/ScribeForge/actions/runs/47927397448/job/147006320452): failed in step 9, Package ScribeForge.
- [Apple Silicon job](https://github.com/wdk08/ScribeForge/actions/runs/47927397448/job/147006320524): same step and cause.
- [Windows job](https://github.com/wdk08/ScribeForge/actions/runs/47927397448/job/147006319856): packaging, official-plugin signature/version verification and artifact upload succeeded.
- Publish job was skipped. A read-only release API lookup found no draft or published v2.0.0 release. The existing tag still resolves to the original d1d6416 commit.

The complete local logs are /tmp/scribe-run5-complete.log, /tmp/scribe-run5-intel-complete.log and /tmp/scribe-run5-arm64-complete.log. They are diagnostics, not source or release assets.

## Exact root cause

The release helper passed only `--bundles dmg` to Tauri for both macOS targets while expecting a signed .app.tar.gz afterward. Compilation, ad-hoc app signing and DMG creation succeeded. Tauri then reported:

> The bundler was configured to create updater artifacts but no updater-enabled targets were built.

It cleaned the intermediate .app and reported only one finished bundle, the DMG. The helper then correctly stopped with `Expected one x86_64-apple-darwin updater archive, found 0.` or the equivalent aarch64 error. The later signature-validation/upload steps were never reached on macOS.

The pinned Tauri CLI/bundler 2.12.3 source confirms that updater archiving checks whether MacOsBundle/app was explicitly selected. A DMG's intermediate app does not satisfy that check. See [the pinned bundler](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.3/crates/tauri-bundler/src/bundle.rs), especially the updater branch around lines 221–258 and cleanup around 271–279.

This is a packaging-target selection defect in the prepared helper. There is no failed compiler, out-of-memory/runner termination, missing-key or incorrect-password error explaining these failures. Absence of Apple notarization credentials is an expected warning under the existing ad-hoc distribution policy, not this failure. Windows cryptographic success provides independent evidence the configured Tauri key pair/password worked for this run. Actual Mac updater signing still needs to run after the packaging correction.

## Local fix and validation

Signed macOS packaging now explicitly requests `--bundles app,dmg`. Manual-only Mac packaging retains dmg; Windows retains nsis. The helper still requires the updater archive/signature, preserves architecture-specific names, and the existing official-plugin verification, minisign assembly, signed-version checks and all-three-platform publication gate remain intact. No validation was removed.

New regression cases cover both signed Mac targets, explicit app selection, manual mode, unchanged Windows flags and unsupported-target rejection. All 38 JavaScript tests pass, along with syntax, release-identity and GitHub signing-readiness checks. The actual retained Windows executable was verified locally by the official Tauri plugin against the configured public key and signed version 2.0.0; it was never executed or installed. The fixed Mac installer/archive generation must still be confirmed in an approved CI packaging run; it has not been claimed as a locally built installer result.

## Reusable Windows artifact

- Original run: 47927397448; successful job: 147006319856.
- Artifact ID: 16109330349; name: scribeforge-x86_64-pc-windows-msvc.
- ZIP size: 5,504,012 bytes; API reports unexpired, expiring 2027-03-07T21:50:28Z.
- ZIP SHA-256: 376e6014cde48958323533e92f068a9da21abe7600c93190716d5e50a405d3f0 (download matched the GitHub artifact digest).
- Executable: ScribeForge_2.0.0_x64-setup.exe, 5,520,677 bytes.
- Executable SHA-256: e507ac02efc5347f610c9d3941c86017e171159a20bec0f0aedfdefd9d6a5d8c.
- Companion files: .exe.sig and metadata.json. The descriptor's `signing: unsigned` refers to absent Windows publisher/Authenticode signing, not absent updater signing. The updater signature passed the official verifier.
- The artifact metadata binds it to the original run and exact release commit. Recheck expiry, association and digests at recovery time; do not replace this with an arbitrary artifact from another run.

## Approved recovery procedure

Recovery is possible without a version increment, tag movement or rebuilding Windows. It requires a controlled recovery run rather than an ordinary retry of the broken tagged workflow.

1. Review/approve and commit/push the packaging-only fix to main. Leave v2.0.0 pointing to d1d6416. Do not rerun npm run release, which would start new-version preparation because that tag already exists.
2. Approve a one-off manual recovery workflow/controller on main. Keep it read-only unless/until the publication step is separately approved. Build only the two failed Mac targets. Check out the original tagged application source, apply only the reviewed packaging-helper patch, and record its exact fix commit/patch digest. Verify application sources, configuration, Cargo.lock and package-lock.json are unchanged from d1d6416. This makes the build-tool difference explicit instead of silently mixing application revisions. Alternatively use a controlled approved manual Mac build with the same source/patch provenance.
3. Download the successful Windows artifact by its original run/artifact ID with actions:read. Verify original source association and ZIP digest, then reverify its actual .exe signature/signed version. Preserve those bytes unchanged. Windows compilation/signing must not be rerun.
4. Package and sign app+DMG on both Mac architectures using the existing secrets and public key. Retain the official-plugin signed-byte/version checks and any platform checks. Upload corrected Mac artifacts with new recovery-run names; neither original failed Mac job retained a downloadable package, so their compiled output cannot be recovered from the original run.
5. Assemble the two new Mac packages plus the original Windows descriptor/installer/signature using the existing release assembly helper. Require all three targets, verified signatures, HTTPS ScribeForge URLs, version 2.0.0 and release notes in latest.json. Keep existing digest/readback and retry validation. Preserve the recovery source/patch/artifact provenance and make the build-tool patch available with the corresponding source/release notes.
6. Only after the owner authorizes publication, use the existing exact-tag draft creation/asset upload/publish logic for v2.0.0. The tag need not be moved or recreated. Do not bypass validation to publish partial assets. Keep Hosting disabled.

A GitHub failed-jobs rerun checks out the same tagged commit and workflow; pushing a fix to main does not change that snapshot. It would reproduce the dmg-only failure. Re-running all jobs also needlessly rebuilds the already successful Windows artifact. A recovery controller must explicitly select the corrected packaging behavior and reuse the retained artifact; the repository now contains that one-off recovery workflow, .github/workflows/recover-v2.0.0.yml. No rerun, workflow dispatch, release write, tag change, commit or source push was performed during this investigation.


## Approved automated controller

The owner approved committing/pushing the fix and executing the controlled recovery. The manual-only workflow is named **ScribeForge v2.0.0 controlled recovery** and takes the exact approved main commit as controller_sha. It refuses application/configuration/lockfile changes outside the reviewed packaging/controller allow-list and never changes the v2.0.0 tag.

Before building, it validates the exact original run/job/artifact association, retained ZIP digest and Windows updater signature. Only Mac ARM64 and Intel jobs compile packages, from the original d1d6416 application checkout plus the audited packaging-helper patch. Windows runs only a validation job for the original installer hash, embedded version and unsigned-publisher policy. Mac gates check the official updater signature/version, bundle identity/version, executable architecture, ad-hoc codesign, updater archive equivalence, DMG checksum and mounted app equivalence.

The publication job depends on all checks. It rechecks all package hashes/proofs and signatures, assembles the three-platform updater manifest, attaches both corresponding-source archives plus the exact patch/provenance, and generates SHA-256 checksums. It publishes only through the existing exact-tag publisher after those gates pass, and verifies all public downloads and the actual latest/download/latest.json endpoint afterward. Bounded asset-upload retries remain intact.

Expected release assets (14): three installers; two architecture-specific Mac updater archives; three updater signatures; latest.json; original-source and recovery-source tar.gz archives; packaging patch; provenance JSON; SHA256SUMS.txt. The original source archive corresponds to unchanged Windows bytes; the recovery source archive supplies the identical application sources with corrected Mac packaging tools and the controller. Release notes explicitly identify both source commits and the patch hash.

The workflow writes the release URL, asset checksums and remaining platform limits to its Actions summary. macOS remains ad-hoc/unnotarized and Windows remains unsigned by Authenticode, with all updater payloads cryptographically signed. It does not claim a real installed-app update test. Hosting remains disabled. The assistant stops after a successful dispatch; the owner monitors the workflow and reports any failure.


## Recovery run #1: bounded license response

Only the failed Mac logs from recovery run 47936162175 were inspected for this follow-up: Intel job 147037724382 and ARM64 job 147037724388. Both passed official updater-byte/public-key/signed-version verification and hdiutil DMG checksum verification. The mounted-image check then failed with `hdiutil: attach canceled`; captured stdout contains the bundled GNU GPL v3 license. The synchronous attach call supplied no stdin response, so the license prompt reached EOF and attachment cancelled.

The minimal controller fix supplies one `Y` plus newline to the app's license prompt. Attachment remains read-only; no disk-image option, signature, checksum, bundle identity/version, architecture or mounted-app comparison is disabled. Errors still propagate. Targeted tests reproduce EOF cancellation in a real child process and verify that the bounded stdin response succeeds with unchanged attach flags, while other mount failures remain fatal. No application/package source, version, tag, original Windows artifact or provenance contract changes are needed. The existing controlled recovery workflow is dispatched at the new reviewed controller commit; Windows is validated/reused, never rebuilt.
