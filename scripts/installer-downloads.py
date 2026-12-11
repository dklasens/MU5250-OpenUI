"""Generate links from the actual verified package names in a draft release."""
import os
from pathlib import Path
from urllib.parse import quote


def downloads(root, repo, tag, mac_signed, windows_signed):
    def link(title, pattern):
        matches = list(root.glob(pattern))
        if len(matches) != 1:
            raise ValueError(f'Expected one asset matching {pattern}')
        url = f'https://github.com/{repo}/releases/download/{quote(tag, safe="")}/{quote(matches[0].name)}'
        return f'[{title}]({url})'

    mac = 'Developer ID signed and notarized' if mac_signed else 'ad-hoc signed without Apple notarization'
    windows = 'publisher signed' if windows_signed else 'unsigned'
    return f"""## Download Open U60 Pro Installer

| Your computer | Recommended download |
|---|---|
| macOS 15+ with Apple Silicon | {link('Mac Apple Silicon DMG', '*aarch64.dmg')} |
| macOS 15+ with Intel | {link('Mac Intel DMG', '*x64.dmg')} |
| Windows x64 | {link('Windows Setup EXE', '*-setup.exe')} |

Mac packages are {mac}. Windows packages are {windows}.
Choose **About This Mac** from the Apple menu if you are unsure which Mac you have.

<details><summary>Other packages and verification</summary>

{link('Windows MSI', '*.msi')} · {link('Windows portable ZIP', '*-portable.zip')} · {link('Apple Silicon app ZIP', '*aarch64.app.zip')} · {link('Intel app ZIP', '*x86_64.app.zip')} · [SHA-256 checksums](https://github.com/{repo}/releases/download/{quote(tag, safe="")}/sha256sums.txt)

The desktop app fetches the agent, helper and dashboard for you. The portable Windows app needs WebView2 and its extracted platform-tools folder.

For offline setup, extract the {link('offline software bundle', '*-offline-bundle.zip')} and select the folder containing `bundle.json` under **Offline bundle and diagnostics**.

</details>

<!-- end installer downloads -->"""


if __name__ == '__main__':
    header = downloads(Path('release-assets'), os.environ['GITHUB_REPOSITORY'], os.environ['RELEASE_TAG'],
                       os.environ['MAC_SIGNED'] == 'true', os.environ['WINDOWS_SIGNED'] == 'true')
    notes = Path('release-notes.md')
    body = notes.read_text().split('<!-- end installer downloads -->')[-1].lstrip()
    notes.write_text(f'{header}\n\n{body}')
