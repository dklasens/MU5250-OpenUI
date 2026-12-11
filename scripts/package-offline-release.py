"""Package only the verified deployment files and their notices for an Actions release."""
import hashlib
import json
from pathlib import Path
import sys
import zipfile


def package(folder, tag):
    manifest = json.loads((folder / 'bundle.json').read_text())
    if manifest['release'] != tag:
        raise ValueError('Offline version differs from the release tag')
    name = f'Open-U60-Pro-{tag.removeprefix("v")}-offline-bundle'
    expected = {'zte-agent', 'zte-esim', 'dashboard-dist.tar.gz', 'sha256sums.txt',
                'dropbear.ipk', 'uhttpd.ipk'}
    if set(manifest['files']) != expected:
        raise ValueError('Unexpected offline files')
    with zipfile.ZipFile(f'{name}.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
        for item, digest in manifest['files'].items():
            data = (folder / item).read_bytes()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(f'Invalid checksum for {item}')
            archive.writestr(f'{name}/{item}', data)
        archive.write(folder / 'bundle.json', f'{name}/bundle.json')
        archive.write('THIRD_PARTY_NOTICES.md', f'{name}/THIRD_PARTY_NOTICES.md')
        archive.write('euicc/LICENSE', f'{name}/LICENSE-LGPL-2.1.txt')
        archive.write('LICENSE', f'{name}/LICENSE')
        archive.writestr(f'{name}/origin.txt', f'Open U60 Pro {tag} from GitHub Actions.\n'
                         'Dropbear and uHTTPd are pinned packages from OpenWrt 23.05.4.\n'
                         'https://downloads.openwrt.org/releases/23.05.4/\n')
    return f'{name}.zip'


if __name__ == '__main__':
    print(package(Path(sys.argv[1]), sys.argv[2]))
