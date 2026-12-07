#!/usr/bin/env python3
"""Regression checks for browser releases layered over preserved Unity exports."""
import importlib.util
import json
from pathlib import Path
import unittest
from unittest import mock


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), Path(__file__).with_name(name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


fixtures = load("test-import-cloud-build")
packager = load("package-web-shell")
validator = packager.validator


class ShellReleaseTests(unittest.TestCase):
    def setUp(self):
        self.fixture = fixtures.ImportTests(methodName="runTest")
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.project, self.output = self.fixture.project, self.fixture.export
        self.source = self.project / validator.SHELL_SOURCE
        self.write(self.source / "index.html", "{{{ LOADER_FILENAME }}} {{{ FRAMEWORK_FILENAME }}} {{{ DATA_FILENAME }}} {{{ CODE_FILENAME }}}")
        for name in validator.importer.LOBBY_FILES:
            self.write(self.source / name, "old browser source")
        self.write(self.output / "Menu/obsolete.png", b"old unused art")
        # The importer fixture includes an arbitrary absent metadata path. Shell
        # releases permit only specifically identified Unity-generated inputs.
        self.fixture.manifest["sources"] = [item for item in self.fixture.manifest["sources"] if item["path"] != "Assets/Generated.meta"]
        self.fixture.manifest["sources"].extend(self.fixture.describe(f, self.project) for f in self.source.rglob("*") if f.is_file())
        self.fixture.seal()
        self.native_manifest = (self.output / "build-manifest.json").read_bytes()
        self.native_files = {f.relative_to(self.output).as_posix(): f.read_bytes() for f in self.output.rglob("*")
                             if f.is_file() and not validator.shell_path(f.relative_to(self.output).as_posix())}
        self.write(self.source / "Menu/menu.js", "const newMenu = true;")
        self.write(self.source / "Menu/assets/new-art.png", b"new recovered art fixture")

    def write(self, path, content):
        self.fixture.write(path, content)

    def package(self):
        return packager.package(self.project, self.output)

    def release(self):
        return json.loads((self.output / validator.RELEASE_NAME).read_text())

    def save_release(self, release):
        self.write(self.output / validator.RELEASE_NAME, json.dumps(release))

    def assert_native_unchanged(self):
        self.assertEqual((self.output / "build-manifest.json").read_bytes(), self.native_manifest)
        for name, value in self.native_files.items():
            self.assertEqual((self.output / name).read_bytes(), value, name)

    def test_publish_exact_sources_and_preserve_original_unity_export(self):
        result = self.package()
        self.assertTrue(result["validated"])
        self.assertTrue(result["nativeBuildReused"])
        self.assertFalse(result["unityRebuilt"])
        self.assertFalse(result["unityRebuiltThisRelease"])
        self.assertIn("Menu/assets/new-art.png", result["addedArtifacts"])
        self.assertEqual(result["removedExportArtifacts"], ["Menu/obsolete.png"])
        self.assert_native_unchanged()
        release = self.release()
        item = next(i for i in release["artifacts"] if i["path"] == "Menu/menu.js")
        self.assertEqual(item["sourcePath"], validator.SHELL_SOURCE + "/Menu/menu.js")
        self.assertEqual(item["sourceSha256"], item["sha256"])
        self.assertNotIn("{{{", (self.output / "index.html").read_text())
        # A shell overlay is never accepted as a fresh, untouched Unity export.
        with self.assertRaisesRegex(ValueError, "inventory differs"):
            validator.importer.validate_export(self.output, None)

    def test_repackage_after_source_edits_and_remove_stale_output(self):
        self.package()
        self.write(self.source / "Menu/menu.js", "const menuRevision = 2;")
        (self.source / "Menu/assets/new-art.png").unlink()
        with self.assertRaisesRegex(ValueError, "source inventory differs"):
            validator.validate_release(self.output, self.project)
        self.package()
        self.assertEqual((self.output / "Menu/menu.js").read_text(), "const menuRevision = 2;")
        self.assertFalse((self.output / "Menu/assets/new-art.png").exists())
        self.assert_native_unchanged()

    def test_native_corruption_rejected_before_output_changes(self):
        self.write(self.output / "Build/CloudGame.data", "corrupt native bytes")
        old_menu = (self.output / "Menu/menu.js").read_bytes()
        with self.assertRaisesRegex(ValueError, "checksum"):
            self.package()
        self.assertEqual((self.output / "Menu/menu.js").read_bytes(), old_menu)
        self.assertFalse((self.output / validator.RELEASE_NAME).exists())

    def test_overlay_cannot_override_native_files(self):
        self.package()
        release = self.release()
        release["artifacts"].append(self.fixture.describe(self.output / "Build/CloudGame.data", self.output))
        self.save_release(release)
        with self.assertRaisesRegex(ValueError, "protected"):
            validator.validate_release(self.output, self.project)

    def test_unlisted_output_and_changed_shell_bytes_rejected(self):
        self.package()
        self.write(self.output / "extra.js", "unlisted")
        with self.assertRaisesRegex(ValueError, "inventory differs"):
            validator.validate_release(self.output, self.project)
        (self.output / "extra.js").unlink()
        self.write(self.output / "Menu/menu.js", "unexpected bytes")
        with self.assertRaisesRegex(ValueError, "checksum"):
            validator.validate_release(self.output, self.project)

    def test_changed_native_input_is_not_misrepresented_as_a_rebuild(self):
        self.write(self.project / "Assets/Scripts/Game.cs", "class ChangedNativeGame {}")
        with self.assertRaisesRegex(ValueError, "Changed native input requires a Unity rebuild"):
            self.package()
        self.assert_native_unchanged()
        self.assertFalse((self.output / validator.RELEASE_NAME).exists())

    def test_new_and_removed_native_inputs_require_rebuild(self):
        new = self.project / "Assets/Resources/new-native-art.png"
        self.write(new, b"native art")
        with self.assertRaisesRegex(ValueError, "New native input requires"):
            self.package()
        new.unlink()
        (self.project / "Assets/Scripts/Game.cs").unlink()
        with self.assertRaisesRegex(ValueError, "Removed native input requires"):
            self.package()

    def test_native_code_cannot_be_hidden_in_browser_source_folder(self):
        self.write(self.source / "Menu/NativeGame.cs", "class NativeGame {}")
        with self.assertRaisesRegex(ValueError, "Unsupported browser source type"):
            self.package()
        (self.source / "Menu/NativeGame.cs").unlink()
        self.write(self.source / "NativeGame.cs", "class NativeGame {}")
        with self.assertRaisesRegex(ValueError, "New native input requires"):
            self.package()

    def test_missing_authored_metadata_requires_rebuild(self):
        (self.project / "Assets/Scripts/Game.cs.meta").unlink()
        with self.assertRaisesRegex(ValueError, "Removed native input requires"):
            self.package()

    def test_current_browser_source_mismatch_is_rejected(self):
        self.package()
        self.write(self.source / "Menu/menu.js", "source changed after publishing")
        with self.assertRaisesRegex(ValueError, "current authored source"):
            validator.validate_release(self.output, self.project)
        self.assertTrue(validator.validate_release(self.output, None)["validated"])

    def test_wrong_source_mapping_and_original_manifest_pin_rejected(self):
        self.package()
        release = self.release()
        saved = json.loads(json.dumps(release))
        release["artifacts"][0]["sourcePath"] = "Assets/Scripts/Game.cs"
        self.save_release(release)
        with self.assertRaisesRegex(ValueError, "source mapping"):
            validator.validate_release(self.output, self.project)
        saved["nativeExport"]["manifestSha256"] = "0" * 64
        self.save_release(saved)
        with self.assertRaisesRegex(ValueError, "manifest pin"):
            validator.validate_release(self.output, self.project)

    def test_unknown_template_directive_preserves_previous_release(self):
        self.package()
        previous = (self.output / validator.RELEASE_NAME).read_bytes()
        self.write(self.source / "index.html", "{{{ UNKNOWN_NEW_CONFIGURATION }}}")
        with self.assertRaisesRegex(ValueError, "unresolved Unity template"):
            self.package()
        self.assertEqual((self.output / validator.RELEASE_NAME).read_bytes(), previous)
        self.assert_native_unchanged()

    def test_metadata_is_not_published_and_symlinks_are_rejected(self):
        self.write(self.source / "Menu/menu.js.meta", "guid: fixture")
        self.package()
        self.assertFalse((self.output / "Menu/menu.js.meta").exists())
        (self.source / "Menu/linked.js").symlink_to(self.source / "Menu/menu.js")
        with self.assertRaisesRegex(ValueError, "Linked (shell source|authored input)"):
            self.package()
        (self.source / "Menu/linked.js").unlink()
        (self.output / "Menu/linked.js").symlink_to(self.output / "Menu/menu.js")
        with self.assertRaisesRegex(ValueError, "symbolic link"):
            validator.validate_release(self.output, self.project)

    def test_transport_remains_pinned_to_original_native_bytes(self):
        fixtures.packer.prepare(self.output, pack=True)
        self.package()
        self.assertTrue(validator.validate_release(self.output, self.project)["validated"])
        packed = self.output / "Build/packed-player.json"
        value = json.loads(packed.read_text())
        value["sha256"] = "0" * 64
        self.write(packed, json.dumps(value))
        with self.assertRaisesRegex(ValueError, "metadata differs"):
            validator.validate_release(self.output, self.project)

    def test_native_and_report_changes_cannot_be_hidden_by_shell_inventory(self):
        self.package()
        self.write(self.output / "BuildReports/ui-test-report.txt", "checks=2 failures=1")
        with self.assertRaisesRegex(ValueError, "Preserved Unity artifact"):
            validator.validate_release(self.output, None)

    def test_install_failure_rolls_back_previous_release(self):
        self.package()
        previous = (self.output / validator.RELEASE_NAME).read_bytes()
        self.write(self.source / "Menu/menu.js", "new revision")
        replace = packager.os.replace
        def fail_install(source, target):
            if Path(source).name == "output" and Path(source).parent.name.startswith(".shell-release-"):
                raise OSError("simulated install failure")
            return replace(source, target)
        with mock.patch.object(packager.os, "replace", side_effect=fail_install):
            with self.assertRaisesRegex(OSError, "simulated install failure"):
                self.package()
        self.assertEqual((self.output / validator.RELEASE_NAME).read_bytes(), previous)
        self.assert_native_unchanged()

    def test_failed_install_and_failed_rollback_retain_previous_bytes(self):
        self.package()
        previous = (self.output / validator.RELEASE_NAME).read_bytes()
        self.write(self.source / "Menu/menu.js", "new revision")
        replace = packager.os.replace
        def fail_install_and_restore(source, target):
            if Path(source).name == "output":
                raise OSError("simulated install and restore failure")
            return replace(source, target)
        with mock.patch.object(packager.os, "replace", side_effect=fail_install_and_restore):
            with self.assertRaisesRegex(RuntimeError, "Previous verified release is retained at"):
                self.package()
        self.assertFalse(self.output.exists())
        retained = list(self.output.parent.glob(".shell-previous-*/output"))
        self.assertEqual(len(retained), 1)
        self.assertEqual((retained[0] / validator.RELEASE_NAME).read_bytes(), previous)
        self.assertEqual((retained[0] / "build-manifest.json").read_bytes(), self.native_manifest)


if __name__ == "__main__":
    unittest.main()
