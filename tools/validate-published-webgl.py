#!/usr/bin/env python3
"""Validate a browser release that explicitly reuses an immutable Unity export.

Only index.html and Menu/ may change. Every output maps to its current authored
source. The strict Unity ZIP importer and original build manifest stay intact.
"""
import argparse
import gzip
import hashlib
import importlib.util
import json
import re
from pathlib import Path, PurePosixPath

PROJECT = Path(__file__).resolve().parents[1]
RELEASE_NAME = "shell-release.json"
SHELL_SOURCE = "Assets/WebGLTemplates/Kammelna"
GENERATED_INPUTS = frozenset({"Assets/csc.rsp", "Assets/gmcs.rsp", "Assets/smcs.rsp", "Assets/us.rsp"})
WEB_SUFFIXES = frozenset({".html", ".js", ".css", ".json", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".ico",
                          ".ttf", ".otf", ".woff", ".woff2", ".wav", ".ogg", ".mp3", ".mp4", ".webm", ".txt", ".md"})
spec = importlib.util.spec_from_file_location("cloud_importer", Path(__file__).with_name("import-cloud-build.py"))
importer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(importer)
require, digest = importer.require, importer.digest
safe_relative, inventory, json_file = importer.safe_relative, importer.inventory, importer.json_file


def shell_path(name):
    return name == "index.html" or name.startswith("Menu/")


def shell_source_path(name):
    return name in {SHELL_SOURCE + ".meta", SHELL_SOURCE + "/index.html", SHELL_SOURCE + "/index.html.meta", SHELL_SOURCE + "/Menu.meta"} or name.startswith(SHELL_SOURCE + "/Menu/")


def ignored_source(path):
    return path.suffix in (".meta", ".pyc", ".pyo") or "__pycache__" in path.parts


def describe(file, root):
    return {"path": file.relative_to(root).as_posix(), "sizeBytes": file.stat().st_size, "sha256": digest(file)}


def source_outputs(project):
    project = Path(project).resolve()
    template = project / SHELL_SOURCE
    require(template.is_dir() and not template.is_symlink(), "Missing or linked web template")
    result = {"index.html": template / "index.html"}
    menu = template / "Menu"
    require(menu.is_dir() and not menu.is_symlink(), "Missing or linked Menu source")
    for file in sorted(menu.rglob("*")):
        require(not file.is_symlink(), "Linked shell source: " + str(file))
        if file.is_file() and not ignored_source(file.relative_to(template)):
            name = file.relative_to(template).as_posix()
            safe_relative(name)
            require(file.suffix.lower() in WEB_SUFFIXES, "Unsupported browser source type: " + name)
            result[name] = file
    require(result["index.html"].is_file() and not result["index.html"].is_symlink(), "Missing or linked HTML template")
    require(len({name.casefold() for name in result}) == len(result), "Case-colliding shell source paths")
    return result


def compiled_artifacts(artifacts):
    result = {}
    for suffix in (".loader.js", ".framework.js", ".data", ".wasm"):
        matches = [n for n in artifacts if n.startswith("Build/") and n.count("/") == 1 and n.endswith(suffix)]
        require(len(matches) == 1 and artifacts[matches[0]]["sizeBytes"] > 0,
                "Expected exactly one exported " + suffix + " artifact")
        result[suffix] = matches[0]
    return result


def render_template(source, compiled):
    template = source.read_text(encoding="utf-8-sig")
    values = {
        "WIDTH": "1080", "HEIGHT": "1920",
        "LOADER_FILENAME": PurePosixPath(compiled[".loader.js"]).name,
        "DATA_FILENAME": PurePosixPath(compiled[".data"]).name,
        "FRAMEWORK_FILENAME": PurePosixPath(compiled[".framework.js"]).name,
        "CODE_FILENAME": PurePosixPath(compiled[".wasm"]).name,
        "JSON.stringify(COMPANY_NAME)": json.dumps("Kammelna Local Reconstruction"),
        "JSON.stringify(PRODUCT_NAME)": json.dumps("Kammelna Baloot"),
        "JSON.stringify(PRODUCT_VERSION)": json.dumps("3.10.1-reconstruction"),
    }
    template = re.sub(r"^#if USE_THREADS\n.*?^#endif\n", "", template, flags=re.M | re.S)
    template = template.replace("#if USE_WASM\n", "").replace("#endif\n", "")
    for name, value in values.items():
        template = template.replace("{{{ " + name + " }}}", value)
    require("{{{" not in template and re.search(r"^#(?:if|else|endif)", template, re.M) is None,
            "Unsupported or unresolved Unity template directive")
    return template.encode("utf-8")


def native_manifest(root):
    manifest = json_file(root / "build-manifest.json")
    require(manifest.get("schemaVersion") == 2 and manifest.get("nativeBridgeVersion") == 1,
            "Unsupported original Unity manifest or bridge")
    require(manifest.get("target") == "WebGL" and manifest.get("unityVersion") == "6000.3.8f1",
            "Unexpected original Unity target or version")
    require(manifest.get("buildKind") in ("Unity Build Automation", "Unity Editor"), "Not an accepted Unity export")
    return manifest, inventory(manifest.get("artifacts"), "Unity artifact"), inventory(manifest.get("sources"), "Unity source")


def verify_native_sources(project, root, sources, wasm):
    project = Path(project).resolve()
    pairs, limit = importer.pinned_metadata_rewrites(digest(root / "build-manifest.json"), wasm["sha256"])
    compared, rewritten, metadata, endings, authored = 0, [], [], [], set()
    for directory in ("Assets", "Packages", "ProjectSettings"):
        require((project / directory).is_dir(), "Checkout is missing " + directory)
        for file in (project / directory).rglob("*"):
            require(not file.is_symlink(), "Linked authored input: " + str(file))
            if not file.is_file():
                continue
            name = file.relative_to(project).as_posix()
            if shell_source_path(name):
                continue
            authored.add(name)
            require(name in sources, "New native input requires a Unity rebuild: " + name)
            if name in importer.BUILD_REWRITTEN:
                rewritten.append(name)
                continue
            expected = sources[name]
            matched = importer.source_match(file, expected)
            if matched is None and name in pairs:
                pair = pairs[name]
                if (file.stat().st_size == pair["authoredSizeBytes"] and digest(file) == pair["authoredSha256"] and
                        expected["sizeBytes"] == pair["builtSizeBytes"] and expected["sha256"] == pair["builtSha256"]):
                    metadata.append(name)
                    continue
            require(matched is not None, "Changed native input requires a Unity rebuild: " + name)
            if matched != "raw":
                endings.append({"path": name, "manifestLineEndings": matched})
            compared += 1
    generated = {n for n in sources if n == "Assets/__UnityCloud__.meta" or n.startswith("Assets/__UnityCloud__/") or
                 n in GENERATED_INPUTS or n in {source + ".meta" for source in GENERATED_INPUTS}}
    absent = [n for n in sources if n not in authored and not shell_source_path(n) and n not in generated]
    require(not absent, "Removed native input requires a Unity rebuild: " + str(sorted(absent)[:8]))
    return {"comparedNativeSourceFiles": compared, "buildRewrittenPaths": sorted(rewritten),
            "lineEndingEquivalentSources": sorted(endings, key=lambda item: item["path"]),
            "absentUnityGeneratedSourcePaths": sorted(n for n in generated if n not in authored),
            "documentedMetadataRewrites": sorted(metadata), "metadataVerificationLimit": limit if metadata else None}


def verify_transport(root, artifacts):
    packaging = set()
    for metadata_name, suffix in (("packed-player.json", ".wasm"), ("packed-data.json", ".data")):
        metadata_path = "Build/" + metadata_name
        packed = root / metadata_path
        if not packed.is_file() or metadata_path in artifacts:
            continue
        info = json_file(packed)
        filename = str(safe_relative(info.get("file")))
        require("/" not in filename and filename.endswith(suffix), "Unsafe packed artifact filename")
        name = "Build/" + filename
        require(name in artifacts, "Packed artifact is absent from original Unity manifest")
        expected = artifacts[name]
        require(info.get("bytes") == expected["sizeBytes"] and info.get("sha256") == expected["sha256"],
                "Packed artifact metadata differs from original Unity manifest")
        archive = root / (name + ".gz")
        require(archive.is_file() and not archive.is_symlink(), "Missing or linked packed artifact")
        value, count = hashlib.sha256(), 0
        with gzip.open(archive, "rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                count += len(chunk)
                require(count <= expected["sizeBytes"], "Packed artifact exceeds original size")
                value.update(chunk)
        require(count == expected["sizeBytes"] and value.hexdigest() == expected["sha256"], "Packed artifact checksum mismatch")
        packaging.update((metadata_path, name + ".gz"))
    return packaging


def verify_preserved_export(root, artifacts, compiled):
    for name, expected in artifacts.items():
        if shell_path(name):
            continue
        file = root.joinpath(*safe_relative(name).parts)
        require(file.is_file() and not file.is_symlink() and file.stat().st_size == expected["sizeBytes"] and digest(file) == expected["sha256"],
                "Preserved Unity artifact size/checksum mismatch: " + name)
    with (root / compiled[".wasm"]).open("rb") as stream:
        require(stream.read(8) == b"\0asm\1\0\0\0", "Invalid original WebAssembly header")
    require(artifacts[compiled[".wasm"]]["sha256"] != importer.OLD_PLAYER_SHA256, "Original export contains the old supplied player")
    framework = (root / compiled[".framework.js"]).read_text(encoding="utf-8")
    for marker in importer.BRIDGE_MARKERS:
        require(marker in framework, "Original native bridge marker missing: " + marker)
    tests = json_file(root / "BuildReports/test-report.json")
    require(tests.get("ok") is True and tests.get("failures") == 0 and tests.get("checks", 0) > 0 and
            tests.get("suites") and all(t.get("passed") is True for t in tests["suites"]), "Original gameplay tests did not pass")
    for name in ("test-report.txt", "ui-test-report.txt", "online-presentation-test-report.txt"):
        relative = "BuildReports/" + name
        require(relative in artifacts and artifacts[relative]["sizeBytes"] > 0, "Missing original Editor report: " + name)
        if name != "test-report.txt":
            require(re.search(r"checks=[1-9]\d* failures=0\s*$", (root / relative).read_text(encoding="utf-8-sig")),
                    "Original Editor report failed: " + name)


def validate_release(root, project=PROJECT):
    root = Path(root)
    require(root.is_dir() and not root.is_symlink(), "Missing or linked release directory")
    root = root.resolve()
    manifest, artifacts, sources = native_manifest(root)
    release = json_file(root / RELEASE_NAME)
    require(release.get("schemaVersion") == 1 and release.get("kind") == "browser-shell-overlay", "Unsupported shell release format")
    require(release.get("nativeBuildReused") is True and release.get("unityRebuiltThisRelease") is False,
            "Browser release must declare that it reuses the native Unity build")
    native = release.get("nativeExport")
    require(isinstance(native, dict) and native.get("manifestPath") == "build-manifest.json" and
            native.get("manifestSha256") == digest(root / "build-manifest.json") and
            native.get("builtAtUtc") == manifest.get("builtAtUtc") and native.get("buildKind") == manifest.get("buildKind"),
            "Original Unity manifest pin differs from browser release")
    outputs = inventory(release.get("artifacts"), "shell artifact")
    require(all(shell_path(n) and not ignored_source(PurePosixPath(n)) and PurePosixPath(n).suffix.lower() in WEB_SUFFIXES for n in outputs),
            "Shell overlay contains a protected, metadata or non-browser path")
    require("index.html" in outputs and all(n in outputs for n in importer.LOBBY_FILES), "Missing required launcher or lobby file")
    compiled = compiled_artifacts(artifacts)
    verify_preserved_export(root, artifacts, compiled)
    packaging = verify_transport(root, artifacts)
    actual = set()
    for file in root.rglob("*"):
        require(not file.is_symlink(), "Release contains a symbolic link: " + str(file))
        if file.is_file():
            actual.add(file.relative_to(root).as_posix())
    expected = {n for n in artifacts if not shell_path(n)} | set(outputs) | packaging | {"build-manifest.json", RELEASE_NAME}
    require(actual == expected, "Published artifact inventory differs: " + str(sorted(actual ^ expected)[:8]))
    for name, item in outputs.items():
        file = root.joinpath(*safe_relative(name).parts)
        require(file.is_file() and file.stat().st_size == item["sizeBytes"] and digest(file) == item["sha256"], "Shell artifact size/checksum mismatch: " + name)
        require(item.get("sourcePath") == SHELL_SOURCE + "/" + name and
                item.get("transform") == ("unity-template-v1" if name == "index.html" else "identity"), "Invalid shell source mapping: " + name)
        require(type(item.get("sourceSizeBytes")) is int and 0 <= item["sourceSizeBytes"] <= importer.MAX_FILE_BYTES and
                isinstance(item.get("sourceSha256"), str) and re.fullmatch(r"[a-f0-9]{64}", item["sourceSha256"]), "Invalid shell source size/hash: " + name)
        if name != "index.html":
            require(item["sourceSizeBytes"] == item["sizeBytes"] and item["sourceSha256"] == item["sha256"], "Identity-mapped shell differs from source: " + name)
    original_shell = {n for n in artifacts if shell_path(n)}
    changed = sorted(n for n in outputs if n in artifacts and
                     (outputs[n]["sha256"], outputs[n]["sizeBytes"]) != (artifacts[n]["sha256"], artifacts[n]["sizeBytes"]))
    require(release.get("replacedExportArtifacts") == changed and release.get("addedArtifacts") == sorted(set(outputs) - original_shell) and
            release.get("removedExportArtifacts") == sorted(original_shell - set(outputs)), "Shell change inventory differs from original export")
    html = (root / "index.html").read_text(encoding="utf-8-sig")
    require("{{{" not in html, "Unresolved launcher template variables")
    for name in compiled.values():
        require(PurePosixPath(name).name in html, "Launcher does not reference preserved native artifact: " + name)
    comparison, native_source_result = "not requested", {}
    if project is not None:
        project = Path(project).resolve()
        source_files = source_outputs(project)
        require(set(source_files) == set(outputs), "Authored shell source inventory differs from published outputs")
        for name, source in source_files.items():
            item = outputs[name]
            require(source.stat().st_size == item["sourceSizeBytes"] and digest(source) == item["sourceSha256"], "Published shell differs from current authored source: " + name)
            if name == "index.html":
                rendered = render_template(source, compiled)
                require(len(rendered) == item["sizeBytes"] and hashlib.sha256(rendered).hexdigest() == item["sha256"], "HTML is not the declared template expansion")
        native_source_result = verify_native_sources(project, root, sources, artifacts[compiled[".wasm"]])
        comparison = "Exact current browser sources and unchanged native source inputs verified"
    return {"validated": True, "releaseKind": "browser-shell-overlay", "unityRebuilt": False,
            "unityRebuiltThisRelease": False, "nativeBuildReused": True,
            "nativeUnityVersion": manifest["unityVersion"], "nativeBuiltAtUtc": manifest.get("builtAtUtc"),
            "nativeManifestSha256": digest(root / "build-manifest.json"),
            "nativeArtifactCount": len([n for n in artifacts if not shell_path(n)]), "shellArtifactCount": len(outputs),
            "artifactCount": len(actual), "compiledArtifacts": compiled, "sourceComparison": comparison,
            "replacedExportArtifacts": changed, "addedArtifacts": release["addedArtifacts"],
            "removedExportArtifacts": release["removedExportArtifacts"], **native_source_result}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=PROJECT / "Builds/WebGL")
    parser.add_argument("--project-root", type=Path, default=PROJECT)
    parser.add_argument("--artifacts-only", action="store_true", help="Verify a downloaded release without comparing a checkout")
    args = parser.parse_args()
    print(json.dumps(validate_release(args.root, None if args.artifacts_only else args.project_root), indent=2))
