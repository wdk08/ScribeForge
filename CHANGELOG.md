# Changelog

## 2.0.0 — prepared, not yet released

### Added

- Shared ForgeStudios email/password and Google accounts, profile badges, account settings and account navigation, while retaining anonymous local writing.
- A unified, local-first project library with independent ScribeForge cloud sync preferences, initial upload notices, offline queues, cross-device discovery and recoverable conflict handling.
- Versioned lossless gzip snapshots, managed image assets, authenticated downloads, revision-controlled commits and backend-managed cleanup/accounting.
- Publish to ForgeStudios as a separate PDF snapshot, including metadata, public/private visibility, private reader permissions and explicit publication updates.
- Shared About/updater interface and bounded release-asset upload retries with digest verification.
- A production browser build for the existing scribe-forgestudios Hosting site; automatic deployment remains disabled pending approval.

### Fixed

- Tab and Shift+Tab change first-line indentation while preserving whole-paragraph margins, formatting, history and saved projects.
- Registration confirmation, independent password visibility controls, inline validation/autofill and native Google callback cancellation, retry and delayed-connection handling now follow ScriptForge's corrected implementation.
- Continuous writing uses two-minute cloud checkpoints, with five-second idle synchronization; local autosave and crash recovery remain independent.

### Compatibility and limitations

Existing STF files, stable IDs, local application data, custom styles and cover designs remain compatible. Published PDFs currently use raster manuscript pages; system PDF exports can preserve selectable text. Dust-jacket/flap editing is not part of the current document schema.

Desktop builds retain com.scribeforge.desktop. Signed automatic updater artifacts use the separately configured ScribeForge key pair, with only its public verification key in source and the private key/password in GitHub Actions secrets. The existing workflow can produce manual installers, using ad-hoc macOS signing and unsigned Windows packages when platform credentials are absent.

The source/configuration version stays at 1.0.2 until the owner runs the interactive release command and selects 2.0.0. No 2.0.0 release or tag has been created.

## 1.0.2

Desktop updater integration and safe release-script retry handling. See [release notes](releases/scribeforge/v1.0.2.md).

## 1.0.1

Prose pagination, configurable layouts, chapter detection/styles, cover editing and reusable styles. See [release notes](releases/scribeforge/v1.0.1.md).
