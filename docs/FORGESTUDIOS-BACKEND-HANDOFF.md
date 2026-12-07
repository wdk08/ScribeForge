# ScribeForge integration handoff

Implementation changes belong exclusively to ScribeForge; the owner authorized committing and pushing the release preparation. Version stays 1.0.2 pending approval for the 2.0.0 release. ScriptForge and backend are read-only references.

## Updated contracts: implemented locally in the backend

The updated backend documentation and source now provide the required ScribeForge contracts. No further backend code changes were needed for these client workflows:

- New accounts receive `settings.scribeForgeSync={enabled:true,version:1}` independently of ScriptForge. `setScribeForgeSync({enabled,resolveLegacy?})` persists the authoritative choice across devices. Existing accounts without a saved preference choose explicitly; Not now pauses locally without writing a preference.
- Immutable project snapshot/image reservations carry `managedManifest:true`. `commitCompressedProject({projectId,expectedRevision,title,manifest})` validates ownership, active account/session, scoped preference, revision and managed file descriptors, and atomically commits the parent and manifest. Identical retries are idempotent; stale writes return `functions/aborted`.
- The backend retains current manifest references and schedules obsolete/abandoned assets for cleanup after its grace period. The client makes no manual `removeUpload` calls and creates no retirement queue. A returning retry re-reserves uncommitted hash slots, renewing leases or uploading reclaimed bytes; unchanged current assets need no reservation.
- `downloadManaged` authenticates private downloads. Compressed size/hash, bounded expansion, restored artwork and native schema are validated before local replacement. Native STF remains compatible.

Emulator checks verify defaults/notices, independent opt-out, legacy choice, managed activation, denied direct writes, exact round trips, reused images, commit replay, server revision conflicts, quota refusal, tombstones, suspension/session revocation, reference-aware cleanup and exact released byte accounting. Tests use the existing backend source without modifying it and only mutate demo-forgestudios emulator data.

## Production backend status

The owner confirmed successful production deployment and verification, including 58 backend emulator tests. Independent read-only checks confirmed required Functions, web registration and callable authentication protection. The following procedure remains the rollback/redeployment reference; no backend deployment was performed by this frontend preparation. Follow backend `docs/production-deployment.md`: deploy the updated Firestore rules before managed reservations, then deploy the documented account/preference/commit/upload/cleanup Functions together. Keep the new client unreleased until approved smoke tests pass. Once activated, projects require the managed commit contract even during rollback.

No new indexes, Storage rules, quotas, feature flags, billing changes or IAM grants are requested. Existing 10 MB snapshot/object, 48 MB expanded snapshot and current artwork limits remain enforced. Backend user/global/monthly limits remain authoritative. Storage usage is released only after verified object removal. Administrative projectFile reporting remains the backend's existing ledger contract.

## Publishing and selectable PDF text

Existing preparePdf/publish/update, publicationPdf/publicationCover and reader-grant contracts support books without exposing editable source. Only explicit publishing updates the publication. Retry associations remain account-scoped.

Automatic publishing currently uses raster pages. See [the PDF investigation](PDF-PUBLISHING.md) for native-print evidence, formatting differences, and the work needed before using selectable text in automatic uploads. Existing 10 MB/300-page limits are unchanged.

## Hosting boundary: not approved

The sole destination remains `forge-62b54/scribe-forgestudios`, served at https://scribe-forgestudios.web.app. The automatic deployment job is explicitly disabled in source (`if: false && ...`), in addition to its enable-variable gate. No Firebase project, credentials or production IAM were created or changed.

The prepared broker client is not a deployed security boundary. Before enabling it, an independently trusted service must verify GitHub issuer/audience, immutable repository/owner IDs, approved workflow/protected environment, stable release/resolved commit, and a build attestation binding the artifact digest to that source (or use a trusted isolated builder). It must enforce destination, replay, safe paths, digests and size/count limits and control Hosting configuration itself. The service's underlying Hosting permission remains project-scoped; accepting that trust boundary requires approval. Do not copy ScriptForge's broad Hosting grants. Keep SCRIBEFORGE_FIREBASE_DEPLOY_ENABLED off and SCRIBEFORGE_HOSTING_BROKER_URL unset until approved.

Confirm Email/Password and Google providers plus authorized origins for the existing registered ScribeForge Firebase web app before production activation. Live OAuth and installed macOS/Windows session persistence still require platform checks. No production authentication data was used in testing.
