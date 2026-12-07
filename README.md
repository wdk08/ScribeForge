# ScribeForge 1.0.2

ScribeForge is Forge Studios’ local writing room for novels, short fiction, poetry, and other manuscripts. Each manuscript is one continuous rich-text document with a read-only Chapter Navigator.

Use [ScribeForge in your browser](https://wdk08.github.io/ScribeForge/) or see the [desktop downloads](https://github.com/wdk08/ScribeForge/releases/latest).

See [RELEASE.md](RELEASE.md) for the manual release command and [CHANGELOG.md](CHANGELOG.md) for the prepared 2.0.0 update. Source versions remain 1.0.2 until that command is run.

## Development

Use Node.js 20.19+ or 22.12+ and run `npm ci` from this directory.

- Browser Dev — `npm run dev:browser`, then visit [localhost:4273](http://localhost:4273). Use this hostname consistently, since browser storage is origin-specific.
- macOS Dev — `npm run dev:mac`. Install the Xcode command line tools and Rust 1.90 or later first.
- Checks — `npm test`, `npm run test:browser`, and `npm run test:desktop`. The browser suite uses installed Google Chrome.
- Frontend assets — `npm run build:browser` or `npm run build:desktop:dev`. The Pages build uses the `/ScribeForge/` base path. Run `npm run test:pages` after the browser build to verify it locally.

The macOS development app uses `~/Library/Application Support/com.scribeforge.desktop.dev/`. A production desktop build would use the separate `com.scribeforge.desktop` identifier and app-data directory. On Windows the directories live under roaming AppData. Browser development uses an IndexedDB database with the development identifier. The standalone browser build caches its application shell on HTTPS or localhost for offline reopening. Use **Export → ScribeForge (.stf)** to create a portable backup. Managed saves and exports are separate. The Recovery Checkpoint opens the previous completed save as a separate manuscript.

On the first launch, ScribeForge copies the previous StoryForge manuscript library from the matching production or development profile. Open the new Pages address in the same browser profile to copy the previous browser library and preferences. Both original libraries remain available in their original storage. If a manuscript ID conflicts, ScribeForge retains both versions. Close the old app or browser tab before the first launch so its last save is included. Desktop preferences isolated in the previous OS webview profile may need to be set again.

## ForgeStudios integration prepared for 2.0.0

Sign in with email/password or Google to use the shared account, independent ScribeForge synchronization and PDF publishing. Local writing remains available without an account. New accounts see an upload notice before existing manuscripts synchronize; older accounts without a saved preference choose explicitly. Sync keeps local copies, checks revisions and preserves recoverable conflicts. Publication updates remain separate from automatic sync.

Development uses the isolated demo backend by default. For account/cloud testing, start `SCRIBEFORGE_EMULATOR_PORT_OFFSET=5000 npm run forge:emulators` with Node 22 and Java 21+, then use the same offset with `npm run dev:browser` or `npm run dev:mac`. See [integration testing](docs/FORGESTUDIOS-INTEGRATION.md#local-testing) and [release readiness](docs/RELEASE-READINESS.md).

The intended Firebase Hosting destination is https://scribe-forgestudios.web.app. Its build is validated, but automatic deployment is explicitly disabled. Pages and Hosting use separate browser storage origins; keep portable STF backups before changing origins.

## File formats

- **STF** preserves manuscript IDs, metadata, page settings, paragraph styles, formatting, manual page breaks, and editable covers. Importing a changed file whose ID is already present asks before creating a separate copy.
- **PDF** uses the system print panel. Choose **Save as PDF**, use 100% scale, and turn off browser-generated headers and footers. Support for custom PDF headers, footers, and page counters varies by print engine. The editor flows text across visible pages. The print engine calculates its own page breaks and may paginate differently.
- **DOCX** preserves supported run and paragraph formatting. Word and ScribeForge can lay out the same fonts differently. Tables become paragraphs, link labels become text, and advanced Word features such as embedded objects, tracked deletions, fields, and list numbering can require conversion. ScribeForge reports detected import limitations before creating a manuscript.
- **EPUB** uses reflowable sections and semantic headings. Reading apps control final fonts and page layout. EPUB import is unavailable.
- **TXT** uses UTF-8 and retains text, paragraphs, and form-feed page breaks.

The library card menu exports portable STF copies and supports undoable removal from the managed library. **Writing Statistics** shows library totals and recent activity. Typing and editing metrics are estimates based on local editor activity.

The paragraph-style selector includes **Create Style from Selection** and **Manage Styles**. A manuscript embeds applied style definitions. Editing or deleting a style in the shared library leaves existing manuscript definitions intact. The toolbar displays the selection’s resolved fonts, sizes, and alignment.

**Cover** opens the design workspace for the current manuscript. Choose a front cover, a front and back cover, or a full wrap with a spine based on manuscript page count and paper thickness. Cover PNG and raster PDF exports are separate from the manuscript and omit the editing guides.

**Read to Me** uses one installed local speech voice. Voice availability depends on the browser and operating system. The Profanity Analyzer uses the ScriptForge v1.2.0 dictionary, with chapter filters and links to prose occurrences. The existing ScriptForge GPL license and attribution are retained. Desktop updates use the release downloads.
