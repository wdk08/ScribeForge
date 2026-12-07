# ScribeForge signed desktop updates

Version stays 1.0.2 until the owner runs the existing release command. The owner completed the separate ScribeForge key setup. The application public key is configured, signed updater artifacts are enabled, and GitHub readiness checks confirm the matching public variable plus both secret names. The private key and its password were not read, printed or added to source during preparation. Keep the existing pair; do not regenerate it. The instructions below are retained for setup reference.

## Architecture and identity

This follows ScriptForge's public-key-in-application, private-key-in-Actions architecture, including its official Tauri plugin artifact verifier. ScribeForge must use its own key pair. Its identifier remains `com.scribeforge.desktop`, repository is `wdk08/ScribeForge`, and its updater endpoint is:

`https://github.com/wdk08/ScribeForge/releases/latest/download/latest.json`

The public-key helper writes the public verification key to `src-tauri/tauri.conf.json` and enables `bundle.createUpdaterArtifacts`. It reads only the supplied `.pub` file. Signed builds require the committed public key and repository public variable to match. Missing/mismatched setup stops CI before packaging. Manual-only packaging remains an explicit option.

## 1. Generate the separate ScribeForge pair locally

Run this yourself in a trusted interactive terminal. Choose a strong password at the hidden Tauri prompt. Never pass the password with `--password`, place it in shell history, paste it into chat or print the private file. Do not reuse ScriptForge's pair or generate another pair for each release.

```sh
cd /Users/williamkapadia/Developer/ForgeStudios/scribeForge
umask 077
mkdir -p "$HOME/.config/scribeforge-signing"
chmod 700 "$HOME/.config/scribeforge-signing"
env -u CI npm run tauri -- signer generate -w "$HOME/.config/scribeforge-signing/updater.key"
chmod 600 "$HOME/.config/scribeforge-signing/updater.key" "$HOME/.config/scribeforge-signing/updater.key.pub"
```

Always use `-w` and never use `--force`. The pinned Tauri CLI refuses to overwrite existing keys without force; with `-w` it prints file paths rather than the private key. Removing CI from this one command preserves interactive password prompting. Keep the encrypted private file outside the repository, back it up encrypted/offline, and store its password separately in your password manager. Losing either prevents future updates trusted by already-installed apps. No change to ScriptForge's files is needed.

Reference: [Tauri signing documentation](https://v2.tauri.app/plugin/updater/#signing-updates) and [the pinned CLI generation behavior](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.3/crates/tauri-cli/src/signer/generate.rs).

## 2. Embed only the public key

```sh
node scripts/set-updater-key.mjs "$HOME/.config/scribeforge-signing/updater.key.pub"
npm run verify:updater
npm run verify:release
```

This configures `plugins.updater.pubkey`, the ScribeForge HTTPS endpoint and signed-version protection, and sets `bundle.createUpdaterArtifacts=true`. It preserves the identifier/version, refuses accidental replacement of an already configured key, and never opens the neighboring private file. Public keys may be committed; private keys/passwords must not be committed. The helper and release preflight support the configured public key rather than requiring the old blank placeholder.

## 3. Set repository Actions secrets and the public variable

Use `wdk08/ScribeForge` → Settings → Secrets and variables → Actions. These are repository settings, not Firebase IAM changes.

| Kind | Exact name | Value |
| --- | --- | --- |
| Secret | `TAURI_SIGNING_PRIVATE_KEY` | Complete contents of the encrypted ScribeForge updater.key file |
| Secret | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password chosen above |
| Variable | `SCRIBEFORGE_UPDATER_PUBLIC_KEY` | Complete contents of updater.key.pub, matching the application's public key |

The CLI alternative reads the files through stdin without printing their contents. Enter the password only at GitHub CLI's hidden prompt:

```sh
gh secret set TAURI_SIGNING_PRIVATE_KEY --repo wdk08/ScribeForge < "$HOME/.config/scribeforge-signing/updater.key"
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo wdk08/ScribeForge
gh variable set SCRIBEFORGE_UPDATER_PUBLIC_KEY --repo wdk08/ScribeForge < "$HOME/.config/scribeforge-signing/updater.key.pub"
npm run verify:updater -- --github
```

The GitHub check reads secret metadata only, never secret values. It compares the public variable with the embedded public key and rejects manual-only mode. It cannot prove the encrypted key/password are correct until Tauri signs; the actual CI build and official-plugin verification provide that check. An unencrypted key technically does not need a password, but the documented setup intentionally uses an encrypted key and both secret names.

## 4. Commit the preparation and public configuration, then release yourself

Review and commit the signing workflow/helper/documentation changes plus the updated public `src-tauri/tauri.conf.json`, and push them to ScribeForge main. Keep source versions at 1.0.2 during setup. The interactive release preflight also checks the GitHub signing setup before asking to publish. Confirm the working tree is clean and run `npm run verify:updater -- --github` once more. Then run `npm run release`, select major or enter 2.0.0, and confirm only after validation. No release command, tag or workflow dispatch was run by this preparation.

The first updater-enabled 2.0.0 build must be installed manually on each device: the existing 1.0.2 installers were distributed without updater trust configuration. Subsequent signed releases can be discovered by that 2.0.0 installation. Native/browser development remains isolated from production update installation.

## Artifact and manifest verification

| Platform | Manual installer | Signed updater payload |
| --- | --- | --- |
| macOS Apple Silicon | DMG | arm64 .app.tar.gz + .sig |
| macOS Intel | DMG | x64 .app.tar.gz + .sig |
| Windows x64 | NSIS setup.exe | same setup.exe + .sig |

Mac archives receive version/architecture-specific release names so the two original ScribeForge.app.tar.gz basenames cannot collide; copying does not change signed bytes. Each packaging job verifies actual artifact bytes, embedded public key and signed version through `verify_updater.rs` using the official Tauri updater plugin before uploading its artifacts. Assembly separately runs minisign, requires all three platforms, checks signed version and artifact types, and creates `latest.json` with `version`, `notes`, `pub_date` and `darwin-aarch64`, `darwin-x86_64`, `windows-x86_64` entries. URLs point exclusively to ScribeForge release assets over HTTPS. Signatures are file contents, not signature download URLs. Existing upload digest verification/retries and manual installers remain intact.

CI installs minisign for final assembly. Local verification uses public upstream signature fixtures, not a production private key or installed test update. Real cross-platform installer generation and matching-key signing are verified when the owner runs the release workflow. Tauri updater signing is independent of Apple Developer ID/notarization or Windows Authenticode; those optional publisher credentials are not required for updater authenticity.

## Explicit manual-only fallback

For a deliberately manual-only release, set the optional repository variable `SCRIBEFORGE_MANUAL_INSTALLERS_ONLY=true`. The workflow then omits signed updater payloads/latest.json and retains the three manual installers. Unset it or set it to false before releasing signed updates. With it unset, release CI requires complete signing setup and will not silently publish an unsigned-updater release. Do not enable this fallback for the requested first updater-enabled 2.0.0 release.

Automatic Hosting deployment remains disabled in source. This setup creates no Hosting site, changes no production IAM and does not enable Hosting deployment.

## Local validation of this preparation

All 36 distinct JavaScript cases passed across the full regression run and focused signing follow-ups, along with 22 browser cases, 12 emulator acceptance workflows and eight native Rust tests. Browser/Pages and root-URL Hosting builds and offline smoke checks passed. The copied official verifier compiled and accepted public signed fixtures for both Mac archive targets and Windows; it rejected tampered bytes and wrong signed versions. No fixture was installed and no production signing key was used.

The manifest-layout test injects its verifier to test mapping/release notes separately; cryptographic acceptance/rejection is tested independently through the actual Tauri plugin. Real minisign assembly and platform signing run in release CI using the configured credentials. Local/GitHub public-key readiness now passes. Metadata checks cannot inspect secret values; the first actual CI signing/build verifies the private-key/password match. No Windows/Intel installer execution or actual installed update is claimed.
