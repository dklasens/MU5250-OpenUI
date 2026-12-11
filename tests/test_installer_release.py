from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
downloads = runpy.run_path(str(ROOT / 'scripts/installer-downloads.py'))['downloads']


class InstallerReleaseTests(unittest.TestCase):
    def test_downloads_match_real_asset_patterns_and_signing_state(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for suffix in ('aarch64.dmg', 'x64.dmg', 'x64-setup.exe', 'x64_en-US.msi',
                           'x64-portable.zip', 'aarch64.app.zip', 'x86_64.app.zip'):
                (root / f'Installer_2.5.1_{suffix}').touch()
            (root / 'Open-U60-Pro-2.5.1-offline-bundle.zip').touch()
            for signed in (True, False):
                text = downloads(root, 'owner/project', 'v2.5.1', signed, signed)
                self.assertEqual(text.count('/releases/download/v2.5.1/'), 9)
                self.assertEqual('unsigned' in text, not signed)
                self.assertEqual('ad-hoc' in text, not signed)
                self.assertIn('Mac Intel DMG](https://github.com/owner/project/releases/download/v2.5.1/Installer_2.5.1_x64.dmg)', text)
            (root / 'duplicate_x64.dmg').touch()
            with self.assertRaises(ValueError):
                downloads(root, 'owner/project', 'v2.5.1', False, False)

    def test_setup_rejects_secret_arguments_before_dependencies(self):
        result = subprocess.run(['bash', 'setup.sh', 'placeholder', 'placeholder'], cwd=ROOT,
                                capture_output=True, text=True, timeout=5)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('placeholder', result.stdout + result.stderr)
        self.assertIn('hidden prompts', result.stdout)

    def test_setup_dry_run_with_mocked_tools(self):
        # Use an isolated home and stub every command that could contact a device or download files.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ('adb', 'ssh', 'curl', 'openssl', 'python3'):
                tool = root / name
                tool.write_text('#!/bin/sh\nexit 0\n')
                tool.chmod(0o700)
            env = {'HOME': directory, 'PATH': f'{directory}:/usr/bin:/bin',
                   'ZTE_DRY_RUN': '1', 'ZTE_GATEWAY': '192.0.2.1'}
            result = subprocess.run(['bash', 'setup.sh'], cwd=ROOT, env=env, capture_output=True,
                                    input='1\nexample only\nexample only\n\n', text=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('No installation was performed', result.stdout)
            self.assertNotIn('key-only SSH verified', result.stdout)
            self.assertNotIn('example only', result.stdout + result.stderr)
