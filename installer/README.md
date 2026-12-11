# Open U60 Pro desktop installer

A lightweight Tauri application for installing, repairing and updating the Rust
agent and web dashboard on a ZTE U60 Pro (MU5250). No terminal, Python, Node.js,
Rust toolchain or separately installed ADB is needed by end users.

## Downloads and requirements

Download from [GitHub Releases](https://github.com/dklasens/MU5250-OpenUI/releases/latest).

| Computer | Recommended download | Alternatives |
|---|---|---|
| macOS 15+ · Apple Silicon | `aarch64.dmg` | `aarch64.app.zip` |
| macOS 15+ · Intel | `x64.dmg` | `x86_64.app.zip` |
| Windows x64 | `x64-setup.exe` | MSI for managed installation; portable ZIP |

Check the release notes for package signing status. Without signing credentials,
Mac builds are ad-hoc signed without notarization and Windows packages are
unsigned. Download only from the project release and verify the checksums.

Windows requires a compatible modem USB driver and OpenSSH Client (Windows
Settings → Optional features). Setup installs WebView2 when required; this may
need internet access. The portable ZIP requires an existing WebView2 runtime
(version 105 or newer) and must be extracted with its `platform-tools` directory.
Neither package installs a modem USB driver automatically.

Both Mac architectures are built and tested on macOS 15 runners. Windows checks
run on GitHub's Windows runner; they do not establish compatibility with every
Windows client configuration or USB driver.

## Connect → Settings → Review → Finish

For routine updates on the same computer, keep the current sign-in settings
and select **Check device → Update → Open dashboard**. A matching release
offers **Repair**. You can close the app if no changes are needed.

### First installation

1. Join the modem Wi-Fi or connect through USB tethering. For unlocking or ADB
   installation, also connect a USB data cable. Keep this computer connected to
   the modem network throughout installation.
2. Wait for automatic detection. After a connection change select **Detect**. If more than one compatible modem is attached, select it.
3. For a locked device, enter the router admin password and backup-key suffix.
   The key is available in the
   [upstream issue #8 discussion](https://github.com/jesther-ai/open-u60-pro/issues/8).
   The installer does not embed the suffix.
4. Choose a dashboard password for a new installation. Updates and repairs
   default to **Keep existing password** and **Keep existing PIN setting**.
   Password changes, setting a six-digit PIN and removing a PIN are separate,
   explicit choices.
5. Select **Check device**. The installer checks host prerequisites, downloads
   or reuses verified files and verifies the device. Review the model, firmware
   and software version. The review shows the file source, sign-in choices and
   reboots. **Edit settings** returns to configuration and requires a new check.
   If the installed version is unknown, check the target yourself before choosing
   to continue. A known newer installation blocks the downgrade.
6. Select **Install**, **Repair** or **Update**. This deploys the agent, helper
   and dashboard, sets up key-only SSH and disables automatic firmware updates.
   Dashboard access may pause while the agent restarts. Locked devices receive a separate
   confirmation after the actual backup and downloads have been prepared and
   verified, immediately before upload/restore.
7. A locked modem restarts during restore. A final reboot normally restores USB
   tethering. Keep the data cable connected and rejoin Wi-Fi if needed.
   Wait for verification, then select **Open dashboard**. Connection details can
   also be copied. The dashboard password is separate from the stock router
   admin password.

A locked-device check uses the normal temporary configuration export and prepares
an unlock backup locally; it does not upload or restore it. Storage and shell
checks become available after unlocking. This limitation is not a guarantee of
compatibility with every firmware. Read [SAFETY.md](../docs/SAFETY.md) first.

## If you cannot continue

| What you see | What to do |
|---|---|
| Check device unavailable | Read the issue on the settings panel. On Windows, add OpenSSH Client under Settings → Optional features if missing. Check the network and device address, then select **Detect again**. |
| USB reconnection delayed | Stay on modem Wi-Fi, use a USB data cable and check the modem driver on Windows. Keep the app open while verification is running. |
| Files unavailable or too old | Reconnect to the internet or select a trusted matching folder under **Offline bundle and diagnostics**. |
| Existing version unknown | Earlier terminal installs may have no release label. Check your installation record. Close the app if the selected release could be older. |
| Previous installation interrupted | Follow the recovery prompt before trying a new installation. |

Detecting again or changing the address or modem clears credential fields and
resets the offline selection. Entered credentials are masked again during checks
and cleared after a deployment attempt. Select **Retry check** after fixing
a check error. This only runs the check.

## Safe stopping and recovery

**Stop after current check** is available during preparation. It stops at a safe
boundary, so an in-flight bounded download or check may finish first. Once device
changes begin, normal window close and application quit are blocked until
verification or recovery finishes. Force termination, power loss and unplugging
cannot be prevented by the application.

Detection finds pending on-device deployment transactions after reopening. It
blocks a new installation and offers to restore the previous installation, or
clear an incomplete preparation where the recovery records prove that no live
files were activated. Recovery rechecks the device identity and recovery helper;
ambiguous or incompatible records require manual inspection. A failed deployment
also attempts recovery automatically.

Retain recovery snapshots until the installation has been checked. The installer
does not automatically prune recovery data. An interrupted unlock is handled by
the stock backup/restore mechanism; the deployment snapshot covers subsequent
agent/dashboard installation, not a firmware-level restore.

## Offline files and SSH identity

Verified bundles are cached automatically by content. Later checks reuse a
matching valid bundle, including when online release selection is unavailable.
Use **Offline bundle and diagnostics → Browse** to choose a separate bundle.
Files are checked again before use. The payload must match the installer major and minor
versions and be at least as recent as its patch. The installer uses the newest
compatible cached version when release lookup fails. The checked release and
file hashes are pinned through installation. Use only trusted offline folders.

For pre-release testing, run `bash scripts/build-offline-bundle.sh dist/test-bundle`
from a clean checkout with the cross-compiler and Node installed. Choose the
folder containing `bundle.json` in the app. Run
`U60_TEST_BUNDLE="$PWD/dist/test-bundle" cargo test -p mu5250-installer --locked loads_builder_output_when_supplied`
to verify the manifest and payload formats without a modem.

The installer owns a dedicated SSH key in the operating system's local application
data directory under `open-u60-pro/ssh/id_ed25519`. It does not replace the user's
personal SSH key. Existing default keys can be used to connect to an older
installation for migration; encrypted keys must already be available through the
SSH agent, otherwise use ADB. The newly installed dedicated key is verified
explicitly. Keep a private backup of that identity if SSH maintenance is needed
from a replacement computer. Copy connection details for the matching SSH command.

Original encrypted modem backups are retained under `open-u60-pro/recovery` in
local application data. Temporary decrypted files are removed on normal success
or failure. **Keep temporary files** is an explicit diagnostic option and may
retain sensitive modem configuration. Never publish these files or SSH keys.

## Implementation and validation

- React UI with a constrained Tauri command interface, native folder picker,
  keyboard-contained dialogs and single-instance handling.
- Bounded native subprocess execution, immutable request validation and
  authenticated device identity checks.
- Pinned Google ADB 37.0.1: only ADB, required libraries and notices are bundled.
  The cache stages files atomically and validates their hashes before execution.
- Staged agent/dashboard activation, startup-script syntax checks, rollback
  snapshots and key-only SSH verification.
- Native unit tests, UI workflow tests, package startup diagnostics and Windows
  setup/uninstall checks in GitHub Actions.

Package startup diagnostics launch the real WebView and execute `adb version`.
They disable modem commands and do not perform physical deployment. UI tests and
published wireframes use sample data. The v2.5.1 terminal deployment and desktop startup checks cover different parts of the process. A full desktop installation still needs hardware verification. Dashboard/API traffic remains
HTTP on the LAN.

## Build and test

Developer prerequisites: Node.js `^20.19.0 || >=22.12.0`, Rust and the Tauri
platform build prerequisites. From the repository root:

```sh
python3 scripts/prepare-installer-tools.py darwin  # use windows on Windows
npm ci --prefix installer
npm run build --prefix installer
npm test --prefix installer
cargo test -p mu5250-installer -p process-runner --locked
cargo clippy -p mu5250-installer -p process-runner --all-targets --locked -- -D warnings
npm run tauri --prefix installer -- build
```

A native executable launched with `--startup-check <report.json>` performs the
package startup diagnostic and exits; modem commands are disabled in that mode.

The manual installer workflow checks out its explicit `release_tag` for both
checks and builds. A blank tag produces build-only artifacts. Tagged production
releases include checksums for every published download.

## Optional release signing

Unsigned/ad-hoc builds remain supported and must be labelled in release notes.
To enable Apple Developer ID signing and notarization, configure GitHub secrets
`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `KEYCHAIN_PASSWORD`, `APPLE_ID`,
`APPLE_PASSWORD` (app-specific password), and `APPLE_TEAM_ID`. Configured Developer
ID builds require complete notarization credentials and pass Gatekeeper checks.

For certificate-based Windows signing, configure `WINDOWS_CERTIFICATE` (base64
PFX) and `WINDOWS_CERTIFICATE_PASSWORD`. The workflow imports it temporarily,
configures SHA-256 Authenticode signing with timestamping, verifies the publisher for each package and installed executable and removes temporary credentials. Certificates requiring a remote
signing service or hardware token need that provider's integration separately.
Do not put certificates or passwords in source or issue comments.

## Wireframes

[View the v2.5.1 installer screens](../docs/INSTALLER-WIREFRAMES.md). They render
the actual React interface through a separate sample-only bridge, which is not
included in the desktop bundle.

To regenerate, run `npm run wireframes --prefix installer` in one terminal, then
`npm run capture:wireframes --prefix installer` in another. Install Playwright's
Chromium with `npx --prefix installer playwright install chromium` first.
