#!/usr/bin/env python3
"""Package browser UI without editing the original Unity manifest or native bytes."""
import argparse
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import shutil
import tempfile

spec = importlib.util.spec_from_file_location("published_validator", Path(__file__).with_name("validate-published-webgl.py"))
validator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(validator)
PROJECT, require = validator.PROJECT, validator.require


def package(project=PROJECT, output=None):
    project = Path(project).resolve()
    output = Path(output or project / "Builds/WebGL")
    require(not output.is_symlink(), "Release destination cannot be a symbolic link")
    output = output.resolve()
    require(output != project and output not in project.parents and
            not any(output == project / n or project / n in output.parents for n in ("Assets", "Packages", "ProjectSettings")), "Unsafe release destination")
    require(output.is_dir(), "The verified Unity export must exist before packaging")
    # Verify existing output before touching it. A prior shell can predate the
    # current shell sources, but its recorded artifact hashes must remain valid.
    if (output / validator.RELEASE_NAME).is_file():
        validator.validate_release(output, None)
    else:
        validator.importer.validate_export(output, None)
    manifest, artifacts, sources = validator.native_manifest(output)
    compiled = validator.compiled_artifacts(artifacts)
    validator.verify_native_sources(project, output, sources, artifacts[compiled[".wasm"]])
    source_files = validator.source_outputs(project)
    expected_sources = {n: validator.describe(f, project) for n, f in source_files.items()}
    # A staging copy leaves the previous release intact on every validation
    # error. No hard links: shell writes cannot mutate the retained old release.
    with tempfile.TemporaryDirectory(prefix=".shell-release-", dir=output.parent) as temporary:
        scratch = Path(temporary)
        staged = scratch / "output"
        shutil.copytree(output, staged)
        shutil.rmtree(staged / "Menu")
        (staged / "Menu").mkdir()
        items = []
        for name, source in source_files.items():
            target = staged / name
            target.parent.mkdir(parents=True, exist_ok=True)
            if name == "index.html":
                target.write_bytes(validator.render_template(source, compiled))
            else:
                shutil.copyfile(source, target)
            original = expected_sources[name]
            require(source.stat().st_size == original["sizeBytes"] and validator.digest(source) == original["sha256"], "Source changed during packaging: " + name)
            items.append({**validator.describe(target, staged), "sourcePath": original["path"],
                          "sourceSizeBytes": original["sizeBytes"], "sourceSha256": original["sha256"],
                          "transform": "unity-template-v1" if name == "index.html" else "identity"})
        output_map = {i["path"]: i for i in items}
        original_shell = {n for n in artifacts if validator.shell_path(n)}
        release = {
            "schemaVersion": 1, "kind": "browser-shell-overlay",
            "packagedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "nativeBuildReused": True, "unityRebuiltThisRelease": False,
            "nativeExport": {"manifestPath": "build-manifest.json", "manifestSha256": validator.digest(output / "build-manifest.json"),
                             "builtAtUtc": manifest.get("builtAtUtc"), "buildKind": manifest.get("buildKind")},
            "replacedExportArtifacts": sorted(n for n in output_map if n in artifacts and
                                                (output_map[n]["sha256"], output_map[n]["sizeBytes"]) != (artifacts[n]["sha256"], artifacts[n]["sizeBytes"])),
            "addedArtifacts": sorted(set(output_map) - original_shell),
            "removedExportArtifacts": sorted(original_shell - set(output_map)),
            "artifacts": sorted(items, key=lambda i: i["path"]),
            "verificationScope": "Exact browser source/output mapping and preserved original Unity bytes. Browser gameplay tests run separately.",
        }
        (staged / validator.RELEASE_NAME).write_text(json.dumps(release, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        result = validator.validate_release(staged, project)
        # Keep the old release outside staging's automatic cleanup. If both
        # installation and restoration fail, its verified bytes remain available.
        backup_directory = Path(tempfile.mkdtemp(prefix=".shell-previous-", dir=output.parent))
        backup = backup_directory / "output"
        try:
            os.replace(output, backup)
        except BaseException:
            shutil.rmtree(backup_directory)
            raise
        try:
            os.replace(staged, output)
        except BaseException:
            try:
                os.replace(backup, output)
            except BaseException as restore_error:
                raise RuntimeError("Release installation and rollback failed. Previous verified release is retained at " + str(backup)) from restore_error
            shutil.rmtree(backup_directory)
            raise
        shutil.rmtree(backup_directory)
        result["output"] = str(output)
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", type=Path, default=PROJECT)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    print(json.dumps(package(args.project_root, args.output), indent=2))
