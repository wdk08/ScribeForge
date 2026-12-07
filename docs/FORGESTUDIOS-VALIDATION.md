# ScribeForge integration validation — local follow-up

Version remains 1.0.2 while preparing 2.0.0. Work is in the actual scribeForge checkout. The owner subsequently approved committing/pushing this preparation while retaining version 1.0.2. No version tag, release, Hosting deployment, production data mutation, IAM change or sibling-repository edit is authorized here.

## Authentication verification

ScriptForge's local 2.0.2 authentication documentation and source were inspected directly. Password toggles are independent and retain values, confirmation rejects mismatches before registration, and autofill uses stable named fields with correct current/new-password attributes. Google setup, popup failures, initialization retry, cancellation, timeout and native listener cleanup are covered. The native callback uses the actual Rust HTTP server and official SDK with an Auth-emulator Google credential; restored browser sessions were verified. The delayed-socket regression and missing-module cancellation pass. An early-cancel/late-module-error race was found and fixed locally.

## Updated backend verification

New account defaults and upload notices, independent ScribeForge opt-out, explicit legacy choice/Not now, managed reservations and callable-only manifest commits pass against the updated local backend. Commit replay does not increment revisions; stale callable writes abort. Direct managed-project writes are denied. Image reuse, exact cloud round trips, user quota refusal, tombstones, suspension and session revocation pass.

Reference-aware cleanup was executed against emulator Storage using the existing backend cleanup implementation and an advanced test clock. Two obsolete snapshots, removed artwork and a completed uncommitted upload were removed; released usage exactly matched their recorded bytes. The current snapshot remained retained and downloadable. No frontend retirement calls remain.

Two isolated browser devices verified migration of an existing anonymous project, synchronization, offline edits, conflicting remote changes and recovery before accepting the cloud version. Publication creation/explicit update preserves publication identity; ungranted private readers are denied and authorized readers succeed. Source editing remains separate from publishing.

## Storage measurements

Real varied prose is sourced from Project Gutenberg's Austen/Melville editions, cached only in temporary storage with source hashes. Each project includes formatting/Unicode/manual breaks and editable cover artwork used twice. Every portable JSON round trip matched exactly. Snapshot ratio excludes separate artwork.

| Project | Words | Original pretty STF bytes | Extracted JSON bytes | Gzip bytes | JSON/gzip | Separate asset bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 1,566 | 4,825,836 | 43,616 | 5,748 | 7.59× | 1,773,931 |
| Medium | 127,360 | 7,513,530 | 1,524,401 | 308,068 | 4.95× | 1,773,931 |
| Large | 340,156 | 11,038,145 | 3,639,202 | 856,957 | 4.25× | 1,773,931 |

The report includes compact STF sizes, paragraph counts, front/two/wrap layouts, pack/restore times and corpus hashes: [storage-benchmarks.json](storage-benchmarks.json). Small/medium/large pack times on this machine were about 278/526/699 ms; restore times were 96/244/374 ms. Timings are indicative, not device guarantees. The largest project has approximately 340,000 words. One 1,773,931-byte image is retained per project despite two references. Existing STF, formatting, direct overrides, first-line/paragraph indents, geometry and settings remain unchanged by transport.

## Regression and build results

- 32 JavaScript unit/regression cases passed, including the new deterministic five-second idle/two-minute continuous-writing timing test.
- All 21 existing browser editor/export/style/library/updater cases passed; the additional selectable-PDF proof passed after correcting its heading-versus-body locator (22 distinct cases).
- All 12 distinct emulator authentication/integration workflows passed across the initial pass and focused failure rechecks. Final extensions for callable replay/conflicts, actual quota refusal and matching PDF proofs also passed. No already-successful full suite was repeatedly run.
- Eight native Rust tests passed; the normally ignored browser bridge fixture was explicitly exercised by authentication tests. The actual macOS Apple Silicon development binary compiled successfully after the callback correction.
- Pages and root-URL Hosting offline smoke tests passed. Browser and Hosting production build outputs compiled locally, without installers or deployment.
- Native selectable-print PDFs contained embedded/subset Georgia fonts and Unicode mappings; text extraction recovered café, 雪 and emoji. The same-source two-page publication proof was 41,721 raster bytes versus 19,606 native-print bytes. First-page renders were inspected: text remains legible and first-line indentation is retained, but heading/paragraph vertical placement differs between render paths. This is evidence of feasibility, not full print/publishing layout parity. See [PDF-PUBLISHING.md](PDF-PUBLISHING.md).

## Remaining boundaries

The owner now reports the backend deployed with 58 passing backend emulator tests and passing production verification. Read-only frontend checks confirmed required deployed Functions, the registered web configuration and authentication rejection on both new callables. No production test data was created. See RELEASE-READINESS.md for final preflight results and the missing updater signing configuration.

Automatic publication PDFs still contain raster manuscript pages. Implement safe print-byte capture and resolve print/frozen-render spacing differences before replacing them. Browser APIs cannot silently retrieve Save as PDF output. Native print and WebView behavior, custom installed fonts and real Google OAuth require macOS/Windows testing. Windows/Intel binaries and installed-app updates were not exercised here.

Dust jackets/flaps and inline manuscript images are not supported by the current native schema; no test pretends to cover them. Unknown content is rejected rather than dropped. The unchanged 10 MB/300-page publication limits still apply.

The intended Hosting destination stays scribe-forgestudios.web.app. Its deployment job is explicitly disabled in source until a secure boundary is approved. No new Firebase project or Hosting permissions were created. The broker and attestation/trusted-builder boundary remain infrastructure work requiring approval.

See [local launch/test instructions](FORGESTUDIOS-INTEGRATION.md#local-testing), [backend rollout requirements](FORGESTUDIOS-BACKEND-HANDOFF.md), and [usage/rollout guidance](FORGESTUDIOS-INTEGRATION.md#usage-and-rollout).
