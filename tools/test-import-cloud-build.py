#!/usr/bin/env python3
"""Focused, offline regression tests for build import and publication integrity."""
import importlib.util
import json
import stat
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), Path(__file__).with_name(name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


importer = load("import-cloud-build")
packer = load("prepare-webgl")


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.project = self.root / "project"
        self.export = self.root / "export"
        self.output = self.project / "Builds/WebGL"
        self.output.mkdir(parents=True)
        (self.output / "old-player.txt").write_text("keep until validated")
        for name, content in {
            "Assets/Scripts/Game.cs": "class Game {}",
            "Assets/Scripts/Game.cs.meta": "guid: abc",
            "Packages/manifest.json": "{}",
            "ProjectSettings/ProjectVersion.txt": "m_EditorVersion: 6000.3.8f1",
            "ProjectSettings/ProjectSettings.asset": "local player settings",
        }.items():
            self.write(self.project / name, content)
        files = {
            "index.html": "Build/CloudGame.loader.js Build/CloudGame.framework.js Build/CloudGame.data Build/CloudGame.wasm",
            "Build/CloudGame.loader.js": "function createUnityInstance() {}",
            "Build/CloudGame.framework.js": "\n".join(importer.BRIDGE_MARKERS),
            "Build/CloudGame.data": "data fixture",
            "Build/CloudGame.wasm": b"\0asm\1\0\0\0",
            "BuildReports/test-report.json": json.dumps({"ok": True, "failures": 0, "checks": 1, "suites": [{"passed": True}]}),
            "BuildReports/test-report.txt": "PASS gameplay",
            "BuildReports/ui-test-report.txt": "checks=2 failures=0\n",
            "BuildReports/online-presentation-test-report.txt": "checks=3 failures=0\n",
            **{name: "fixture" for name in importer.LOBBY_FILES},
        }
        for name, value in files.items():
            self.write(self.export / name, value)
        self.manifest = {"schemaVersion": 2, "nativeBridgeVersion": 1, "unityVersion": "6000.3.8f1",
                         "target": "WebGL", "buildKind": "Unity Build Automation", "builtAtUtc": "2026-12-06T20:00:00Z",
                         "sources": [self.describe(file, self.project) for directory in ("Assets", "Packages", "ProjectSettings")
                                     for file in (self.project / directory).rglob("*") if file.is_file()]}
        self.manifest["sources"].append({"path": "Assets/Generated.meta", "sizeBytes": 0, "sha256": "a" * 64})
        self.seal()

    def write(self, file, content):
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(content if isinstance(content, bytes) else content.encode("utf-8"))

    def describe(self, file, root):
        return {"path": file.relative_to(root).as_posix(), "sizeBytes": file.stat().st_size, "sha256": importer.digest(file)}

    def seal(self):
        self.manifest["artifacts"] = [self.describe(file, self.export) for file in self.export.rglob("*")
                                      if file.is_file() and file.name != "build-manifest.json"]
        self.write(self.export / "build-manifest.json", json.dumps(self.manifest))

    def zip(self, extra=None, second_export=False):
        archive = self.root / "cloud.zip"
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as output:
            for file in self.export.rglob("*"):
                if file.is_file():
                    relative = file.relative_to(self.export).as_posix()
                    output.write(file, "download/WebGL/" + relative)
                    if second_export:
                        output.write(file, "another/WebGL/" + relative)
            if extra:
                output.writestr(*extra)
        return archive

    def assert_old_output(self):
        self.assertEqual((self.output / "old-player.txt").read_text(), "keep until validated")

    def test_validate_then_import_dynamic_export_and_generated_meta(self):
        archive = self.zip()
        result = importer.import_build(archive, self.project, validate_only=True)
        self.assertFalse(result["imported"])
        self.assertEqual(result["additionalGeneratedMetaFiles"], 1)
        self.assertEqual(result["comparedSourceFiles"], 4)
        self.assert_old_output()
        result = importer.import_build(archive, self.project)
        self.assertTrue(result["imported"])
        self.assertFalse((self.output / "old-player.txt").exists())
        self.assertTrue((self.output / "Build/CloudGame.wasm").is_file())

    def test_corrupt_or_unlisted_output_preserves_old_player(self):
        self.write(self.export / "Build/CloudGame.data", "corruption")
        with self.assertRaisesRegex(ValueError, "checksum"):
            importer.import_build(self.zip(), self.project)
        self.assert_old_output()
        self.seal()
        self.write(self.export / "unexpected.js", "unlisted code")
        with self.assertRaisesRegex(ValueError, "inventory differs"):
            importer.import_build(self.zip(), self.project)
        self.assert_old_output()

    def test_changed_authored_source_rejected_but_build_settings_can_change(self):
        self.write(self.project / "ProjectSettings/ProjectSettings.asset", "expected build rewrite")
        importer.import_build(self.zip(), self.project, validate_only=True)
        self.write(self.project / "Assets/Scripts/Game.cs", "class NewGame {}")
        with self.assertRaisesRegex(ValueError, "authored source"):
            importer.import_build(self.zip(), self.project)
        self.assert_old_output()

    def test_unsafe_archive_paths_and_links_are_rejected(self):
        symlink = zipfile.ZipInfo("symlink")
        symlink.create_system = 3
        symlink.external_attr = (stat.S_IFLNK | 0o777) << 16
        for entry in ("../escape", "/absolute", "C:/drive", "folder\\escape", "folder/../escape", symlink):
            with self.subTest(entry=str(entry)), self.assertRaises(ValueError):
                importer.import_build(self.zip((entry, "unsafe")), self.project)
            self.assert_old_output()
        self.assertFalse((self.root / "escape").exists())

    def test_duplicate_exports_and_size_limits_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "exactly one Unity export"):
            importer.import_build(self.zip(second_export=True), self.project)
        with mock.patch.object(importer, "MAX_TOTAL_BYTES", 20), self.assertRaisesRegex(ValueError, "oversized"):
            importer.import_build(self.zip(), self.project)
        self.assert_old_output()

    def test_native_bridge_and_editor_success_are_required(self):
        self.write(self.export / "Build/CloudGame.framework.js", "missing native bridge")
        self.seal()
        with self.assertRaisesRegex(ValueError, "bridge marker"):
            importer.import_build(self.zip(), self.project)
        self.write(self.export / "Build/CloudGame.framework.js", "\n".join(importer.BRIDGE_MARKERS))
        self.write(self.export / "BuildReports/ui-test-report.txt", "checks=2 failures=1\n")
        self.seal()
        with self.assertRaisesRegex(ValueError, "report failed"):
            importer.import_build(self.zip(), self.project)
        self.assert_old_output()

    def test_atomic_replacement_rolls_back_when_move_fails(self):
        original = importer.os.replace
        calls = 0
        def interrupted(source, target):
            nonlocal calls
            calls += 1
            if calls == 2:
                raise OSError("simulated destination failure")
            return original(source, target)
        with mock.patch.object(importer.os, "replace", side_effect=interrupted), self.assertRaises(OSError):
            importer.import_build(self.zip(), self.project)
        self.assert_old_output()

    def test_dynamic_player_pack_restore_and_manifest_validation(self):
        packer.prepare(self.export, pack=True)
        wasm = self.export / "Build/CloudGame.wasm"
        wasm.unlink()
        packer.prepare(self.export)
        self.assertEqual(wasm.read_bytes(), b"\0asm\1\0\0\0")
        self.assertTrue(importer.validate_export(self.export, self.project)["validated"])
        self.write(self.export / "Build/CloudGame.wasm.gz", b"bad gzip")
        with self.assertRaises(OSError):
            importer.validate_export(self.export, self.project)


if __name__ == "__main__":
    unittest.main()
