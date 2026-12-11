# Desktop installer review for v2.5.1

Reviewed 12 December 2026 at `25ba52a`. This records the findings before the redesign.
The v2.5.1 working tree now addresses the five items below. See the
[updated workflow](INSTALLER-WIREFRAMES.md) and [release validation](releases/v2.5.1.md).
The local Intel app passed startup under Rosetta. Native Windows, signing with
publisher credentials and physical desktop deployment remain to be verified.

**Recommendation** — Keep the desktop installer as the default path. Before publishing, fix credential carryover, release selection and the check screen. Validate the exact packages against a modem. A larger redesign can wait.

## What an owner experiences

- **Returning owner on the same computer.** With working SSH access, detection runs automatically. The owner can choose **Check device → Update → Open dashboard**. The app keeps the dashboard password and PIN by default. A replacement computer may need the original installer SSH identity or an alternative connection.
- **First installation on a locked modem.** The owner needs a modem network connection, a USB data cable, the router admin password and a firmware-appropriate backup-key suffix sourced separately. They create a separate dashboard password and may set a PIN. The app bundles ADB. Windows also needs OpenSSH Client and may need a modem USB driver. The app asks again before the restore and reboot.
- **Interrupted installation.** The app checks for unfinished transactions, offers recovery and verifies the device again. Keep the recovery prompt and automatic rollback. Deployment snapshots cover the software installation after unlock, not the firmware restore.

## Before publishing

| Priority | Finding | Change and acceptance test |
|---|---|---|
| 1 | **Credentials follow the previous modem.** In the sample UI, after showing dummy credentials, completing installation, changing the gateway and detecting again, the old entries were still visible and **Check device** was enabled. This demonstrates in-memory form reuse. It does not establish that anything was saved to disk. | Clear sensitive fields and reset visibility on completion, gateway changes and modem switches. Omit unused values from requests. Test a second locked device with a different identity, including a change of USB selection. It must require fresh input. |
| 2 | **Update can offer older software.** The app selects GitHub's latest release or a compatible cache, then pins the result for installation. It accepts v2.5 and v2.5.1. GitHub served v2.5 on the review date. Detection classifies an update by available services and verified transport without comparing versions. | Show installed version, target and source. Block an ordinary downgrade, label equal versions as up to date and keep repair available. Where terminal installs lack a release label, show **Installed version unknown** and require review. Test with an older cache and no network. |
| 3 | **The local offline build cannot be selected.** The builder writes `local working tree` as the release. The desktop version check rejects that label. This affects pre-release rehearsals. It is separate from the app's own verified cache. | Generate the numeric version from release metadata and record local provenance separately. Pass the builder's actual output through the native loader in CI. Keep checksum and compatibility checks. |
| 4 | **A disabled button hides the fix.** With a simulated missing OpenSSH Client, **Check device** was disabled. The explanation appeared only after expanding **Connection details**. | Show the reason, platform-specific remedy and **Detect again** next to the blocked action. Keep technical diagnostics collapsed. Test missing SSH, missing cable or device, and multiple devices. |
| 5 | **The final action still describes a harmless check.** A locked check cannot yet verify post-reboot USB access, shell or storage. An SSH update begins making changes on the next click. Installation, repair and update all configure key-only SSH and disable automatic modem firmware updates. | Replace the check text with an operation-specific summary before any writes. Include credential choices, possible agent interruption, firmware update policy, pending checks and expected reboots. Keep the explicit unlock confirmation. |

Relevant code includes the [form and actions](../installer/src/App.tsx), [detection](../installer/src-tauri/src/device.rs), [release and deployment logic](../installer/src-tauri/src/deploy.rs), [bundle validation](../installer/src-tauri/src/bundle.rs), [offline builder](../scripts/build-offline-bundle.sh) and [terminal manifest](../scripts/deploy-components.py).

## Make first use easier

1. Put three prominent download choices in the release notes — **Mac Apple Silicon DMG**, **Mac Intel DMG** and **Windows x64 Setup EXE**. Group MSI, portable archives and developer files under alternatives. Explain signing status. Plan Developer ID signing and notarization for Mac and publisher signing for Windows.
2. Show the connection checklist before asking for passwords. Explain which password belongs to the modem and which one the owner is creating. Put the existing suffix help beside the field in plain language. Keep the key out of the distribution.
3. Keep the action visible at small window sizes. At 780 × 620 the sample install button extended 21 pixels below the viewport. At 940 × 720 it fit. Keep **Open dashboard** as the single primary success action and tuck SSH/API details under an expander.
4. Align the [README](../README.md) with [deployment instructions](DEPLOYMENT.md). The normal terminal path is `bash setup.sh` followed by `bash deploy-dashboard.sh`. Setup already handles unlock when required and SSH hardening. Reserve the individual tools for troubleshooting. Fix the unconditional success line in [setup.sh](../setup.sh) so an unlocked dry run never claims installation succeeded.

## Evidence at the time of review

| Scope | Result |
|---|---|
| v2.5.1 local checks | 28 installer Rust tests, 11 process-runner tests and 8 installer UI tests passed. Clippy passed with warnings treated as errors. |
| Apple Silicon v2.5.1 | Built the ad-hoc signed app. Packaged startup, WebView, version, resource allowlist and bundled ADB execution passed with modem communication disabled. This did not test a downloaded DMG or notarization. |
| Intel Mac and Windows | [v2.5 desktop CI](https://github.com/dklasens/MU5250-OpenUI/actions/runs/43543840092) passed for both Mac architectures and Windows x64, including [Windows portable startup and EXE/MSI installation and removal](https://github.com/dklasens/MU5250-OpenUI/actions/runs/43543840092/job/132296635823). Only version metadata changed in the installer directory since v2.5. Fresh v2.5.1 results are still needed on those platforms. |
| Sample walkthrough | Exercised the React UI using the sample bridge at both window sizes. Simulated install and update completed. Recovery prompted for confirmation. Reproduced credential reuse and the hidden prerequisite. The sample bridge bypasses native deployment. |
| Release selection | Checked the public asset list and exercised the native version predicate against the public tag, candidate version and locally generated bundle label. No software was installed on a modem in this review. |

Before release, run the candidate packages through CI and test a downloaded build on each platform. Use an approved test modem for a first install and a subsequent update from the same computer. Verify Windows USB reconnection after reboot, preserved sign-in settings, dashboard launch and the actual installed release. Exercise recovery with a simulated interrupted transaction. The earlier terminal deployment does not cover these desktop paths.
