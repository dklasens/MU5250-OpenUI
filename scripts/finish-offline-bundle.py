#!/usr/bin/env python3
"""Write a desktop-compatible manifest after staging all five payloads."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def finish(root):
    version = json.loads((ROOT / 'installer/package.json').read_text())['version']
    names = ['zte-agent', 'zte-esim', 'dashboard-dist.tar.gz', 'dropbear.ipk', 'uhttpd.ipk']
    files = {name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in names}
    sums = ''.join(f'{files[name]}  {name}\n' for name in names[:3]).encode()
    (root / 'sha256sums.txt').write_bytes(sums)
    files['sha256sums.txt'] = hashlib.sha256(sums).hexdigest()
    manifest = {'format_version': 1, 'release': f'v{version}', 'files': files}
    (root / 'bundle.json').write_text(json.dumps(manifest, indent=2))
    (root / 'origin.txt').write_text(f'Local build of v{version} from a working tree.\n')


if __name__ == '__main__':
    finish(Path(sys.argv[1]))
