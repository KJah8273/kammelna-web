#!/usr/bin/env python3
"""Focused, offline regression tests for build import and publication integrity."""
import importlib.util
import hashlib
import gzip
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

    def pinned_metadata_fixture(self):
        name = "Assets/Resources/Art/Table/fixture.png.meta"
        file = self.project / name
        self.write(file, "fileFormatVersion: 2\nguid: fixture\nTextureImporter: {}\n")
        authored = self.describe(file, self.project)
        built = b"fileFormatVersion: 2\r\nguid: fixture\r\nTextureImporter: {generated: true}\r\n"
        built_entry = {"path": name, "sizeBytes": len(built), "sha256": hashlib.sha256(built).hexdigest()}
        self.manifest["sources"].append(built_entry)
        self.seal()
        player = next(item for item in self.manifest["artifacts"] if item["path"].endswith(".wasm"))
        policy = {"schemaVersion": 1, "builds": [{
            "manifestSha256": importer.digest(self.export / "build-manifest.json"),
            "playerSha256": player["sha256"],
            "verificationLimit": "Fixture-only exception; rewritten metadata bytes are not independently verified.",
            "metadataRewrites": [{"path": name, "authoredSizeBytes": authored["sizeBytes"],
                                  "authoredSha256": authored["sha256"], "builtSizeBytes": built_entry["sizeBytes"],
                                  "builtSha256": built_entry["sha256"]}],
        }]}
        policy_file = self.root / "known-build-metadata.json"
        self.write(policy_file, json.dumps(policy))
        return name, file, policy, policy_file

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

    def test_utf8_line_endings_match_exact_size_and_hash_in_both_directions(self):
        name = "Assets/Scripts/Game.cs"
        file = self.project / name
        lf = "class Game {\n// تعليق عربي\n}\n".encode("utf-8")
        crlf = lf.replace(b"\n", b"\r\n")
        entry = next(item for item in self.manifest["sources"] if item["path"] == name)
        for local, exported, label in ((lf, crlf, "CRLF"), (crlf, lf, "LF")):
            with self.subTest(manifestLineEndings=label):
                self.write(file, local)
                entry.update(sizeBytes=len(exported), sha256=hashlib.sha256(exported).hexdigest())
                self.seal()
                result = importer.import_build(self.zip(), self.project, validate_only=True)
                self.assertEqual(result["lineEndingEquivalentSources"], [{"path": name, "manifestLineEndings": label}])
                self.assertEqual(file.read_bytes(), local, "Comparison must not rewrite checkout inputs")
                self.assert_old_output()
        # A matching digest alone is insufficient: the manifest size must match.
        entry["sizeBytes"] += 1
        self.seal()
        with self.assertRaisesRegex(ValueError, "authored source"):
            importer.import_build(self.zip(), self.project, validate_only=True)

    def test_line_ending_comparison_still_rejects_semantic_text_changes(self):
        name = "Assets/Scripts/Game.cs"
        self.write(self.project / name, b"class NewGame {}\n")
        exported = b"class Game {}\r\n"
        entry = next(item for item in self.manifest["sources"] if item["path"] == name)
        entry.update(sizeBytes=len(exported), sha256=hashlib.sha256(exported).hexdigest())
        self.seal()
        with self.assertRaisesRegex(ValueError, "authored source"):
            importer.import_build(self.zip(), self.project)
        self.assert_old_output()

    def test_binary_or_invalid_utf8_newlines_cannot_use_text_equivalence(self):
        for name, data in (
            ("Assets/payload.bin", b"ASCII binary\nbytes"),
            ("Assets/image.png", b"ASCII binary\nbytes"),
            ("Assets/payload.asset", b"\x00binary\nbytes"),
            ("Assets/payload.meta", b"\xffinvalid UTF-8\nbytes"),
        ):
            with self.subTest(path=name):
                file = self.project / name
                self.write(file, data)
                entry = self.describe(file, self.project)
                self.manifest["sources"].append(entry)
                self.seal()
                # Raw bytes remain valid, even for binary serialized Unity data.
                importer.import_build(self.zip(), self.project, validate_only=True)
                altered = data.replace(b"\n", b"\r\n")
                entry.update(sizeBytes=len(altered), sha256=hashlib.sha256(altered).hexdigest())
                self.seal()
                with self.assertRaisesRegex(ValueError, "authored source"):
                    importer.import_build(self.zip(), self.project, validate_only=True)
                self.assert_old_output()
                self.manifest["sources"].remove(entry)
                file.unlink()

    def test_pinned_metadata_exception_is_explicit_and_still_requires_artifact_hashes(self):
        name, file, policy, policy_file = self.pinned_metadata_fixture()
        with mock.patch.object(importer, "KNOWN_METADATA_PATH", policy_file):
            result = importer.import_build(self.zip(), self.project, validate_only=True)
            self.assertEqual(result["documentedMetadataRewriteCount"], 1)
            self.assertEqual(result["documentedMetadataRewrites"], [name])
            self.assertEqual(result["comparedSourceFiles"], 4, "Unverified rewritten metadata is not counted as hash-matched")
            self.assertIn("not independently verified", result["sourceComparison"])
            self.assertEqual(result["metadataVerificationLimit"], policy["builds"][0]["verificationLimit"])
            self.assert_old_output()
            self.write(self.export / "Build/CloudGame.data", "damaged payload")
            with self.assertRaisesRegex(ValueError, "checksum"):
                importer.import_build(self.zip(), self.project)
            self.assert_old_output()

    def test_pinned_metadata_rejects_changed_authoring_manifest_or_player_pin(self):
        name, file, policy, policy_file = self.pinned_metadata_fixture()
        original = file.read_bytes()
        with mock.patch.object(importer, "KNOWN_METADATA_PATH", policy_file):
            self.write(file, original + b"changed: true\n")
            with self.assertRaisesRegex(ValueError, "authored source"):
                importer.import_build(self.zip(), self.project, validate_only=True)
            self.write(file, original)
            policy["builds"][0]["playerSha256"] = "0" * 64
            self.write(policy_file, json.dumps(policy))
            with self.assertRaisesRegex(ValueError, "authored source"):
                importer.import_build(self.zip(), self.project, validate_only=True)
            policy["builds"][0]["playerSha256"] = next(item["sha256"] for item in self.manifest["artifacts"] if item["path"].endswith(".wasm"))
            self.write(policy_file, json.dumps(policy))
            self.manifest["builtAtUtc"] = "2026-12-07T00:00:00Z"
            self.seal()
            with self.assertRaisesRegex(ValueError, "authored source"):
                importer.import_build(self.zip(), self.project, validate_only=True)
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

    def test_dynamic_player_and_data_pack_restore_and_manifest_validation(self):
        packer.prepare(self.export, pack=True)
        wasm = self.export / "Build/CloudGame.wasm"
        data = self.export / "Build/CloudGame.data"
        original_data = data.read_bytes()
        metadata = json.loads((self.export / "Build/packed-data.json").read_text())
        self.assertEqual(metadata, {"file": "CloudGame.data", "bytes": len(original_data),
                                    "sha256": hashlib.sha256(original_data).hexdigest()})
        wasm.unlink()
        data.unlink()
        with self.assertRaisesRegex(ValueError, "inventory differs"):
            importer.validate_export(self.export, self.project)
        packer.prepare(self.export)
        self.assertEqual(wasm.read_bytes(), b"\0asm\1\0\0\0")
        self.assertEqual(data.read_bytes(), original_data)
        self.assertTrue(importer.validate_export(self.export, self.project)["validated"])
        # An already restored WASM must not prevent independently restoring data.
        wasm_mtime = wasm.stat().st_mtime_ns
        data.unlink()
        packer.prepare(self.export)
        self.assertEqual(data.read_bytes(), original_data)
        self.assertEqual(wasm.stat().st_mtime_ns, wasm_mtime)
        self.assertTrue(importer.validate_export(self.export, self.project)["validated"])
        self.write(self.export / "Build/CloudGame.wasm.gz", b"bad gzip")
        with self.assertRaises(OSError):
            importer.validate_export(self.export, self.project)

    def test_legacy_wasm_only_packing_keeps_uncompressed_data_supported(self):
        packer.prepare(self.export, pack=True)
        (self.export / "Build/packed-data.json").unlink()
        (self.export / "Build/CloudGame.data.gz").unlink()
        (self.export / "Build/CloudGame.wasm").unlink()
        packer.prepare(self.export)
        self.assertTrue(importer.validate_export(self.export, self.project)["validated"])
        self.assertEqual((self.export / "Build/CloudGame.data").read_bytes(), b"data fixture")

    def test_corrupt_compressed_data_fails_import_and_restore_without_writing_output(self):
        packer.prepare(self.export, pack=True)
        archive = self.export / "Build/CloudGame.data.gz"
        data = self.export / "Build/CloudGame.data"
        self.write(archive, b"invalid gzip")
        with self.assertRaises(OSError):
            importer.validate_export(self.export, self.project)
        data.unlink()
        with self.assertRaises(OSError):
            packer.prepare(self.export)
        self.assertFalse(data.exists())
        self.assertFalse(data.with_name(data.name + ".tmp").exists())
        # Valid gzip with wrong original bytes must fail the size/hash gate too.
        self.write(archive, gzip.compress(b"fake fixture", mtime=0))
        with self.assertRaisesRegex(ValueError, "checksum"):
            packer.prepare(self.export)
        with self.assertRaisesRegex(ValueError, "checksum"):
            importer.validate_export(self.export, self.project)
        self.assertFalse(data.exists())


if __name__ == "__main__":
    unittest.main()
