#!/usr/bin/env python3
"""Validate a Unity export and import its ZIP without overwriting an unverified player.

Usage: python tools/import-cloud-build.py cloud-build.zip [--validate-only]
Directories are accepted only with --validate-only. --artifacts-only is for the
published-artifact checker; importing always compares authored checkout inputs.
"""
import argparse
import hashlib
import json
import os
import re
import stat
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

PROJECT = Path(__file__).resolve().parents[1]
KNOWN_METADATA_PATH = Path(__file__).with_name("known-build-metadata.json")
MAX_ENTRIES = 20000
MAX_FILE_BYTES = 512 * 1024 * 1024
MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024
OLD_PLAYER_SHA256 = "c53df8771b9723e121af4f5c824d69a40e8542447f238420ded35bedc9ed8835"
BRIDGE_MARKERS = ("KammelnaNativeCapabilities", "onStateApplied", "onViewRejected", "stateAck")
LOBBY_FILES = ("Menu/menu.js", "Menu/menu.css", "Menu/bridge.js", "Menu/online-client.js", "Menu/online.js", "Menu/online.css")
# Only known text inputs may be compared using Git's LF/CRLF checkout variants.
# Binary assets must match their original bytes even if they happen to decode.
TEXT_SOURCE_SUFFIXES = frozenset({
    ".cs", ".js", ".jslib", ".mjs", ".cjs", ".css", ".html", ".json",
    ".meta", ".asset", ".unity", ".txt", ".shader", ".cginc", ".hlsl",
    ".compute", ".asmdef", ".asmref", ".xml", ".yaml", ".yml", ".md", ".rsp",
})
# Unity/build hooks legitimately rewrite these serialized settings. Other inputs
# must match, apart from the separately pinned and reported sprite metadata pairs.
BUILD_REWRITTEN = {
    "Packages/packages-lock.json",
    "ProjectSettings/ProjectSettings.asset",
    "ProjectSettings/QualitySettings.asset",
    "ProjectSettings/EditorBuildSettings.asset",
    "ProjectSettings/EditorSettings.asset",
    "ProjectSettings/UnityConnectSettings.asset",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def safe_relative(value):
    require(isinstance(value, str) and value and "\\" not in value and "\x00" not in value,
            "Invalid archive/manifest path")
    require(not value.startswith("/") and ":" not in value and
            all(part not in ("", ".", "..") for part in value.split("/")),
            "Unsafe archive/manifest path: " + value)
    return PurePosixPath(value)


def digest(file):
    value = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def source_match(file, expected):
    """Return raw/LF/CRLF only when exact candidate bytes match size and hash."""
    if file.stat().st_size == expected["sizeBytes"] and digest(file) == expected["sha256"]:
        return "raw"
    if file.suffix.lower() not in TEXT_SOURCE_SUFFIXES:
        return None
    data = file.read_bytes()
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return None
    if any(ord(character) < 32 and character not in "\t\n\r" for character in text):
        return None
    lf = data.replace(b"\r\n", b"\n")
    for label, candidate in (("LF", lf), ("CRLF", lf.replace(b"\n", b"\r\n"))):
        if len(candidate) == expected["sizeBytes"] and hashlib.sha256(candidate).hexdigest() == expected["sha256"]:
            return label
    return None


def json_file(file):
    require(file.is_file() and file.stat().st_size <= 16 * 1024 * 1024, "Missing or oversized JSON: " + str(file))
    return json.loads(file.read_text(encoding="utf-8-sig"))


def pinned_metadata_rewrites(manifest_hash, player_hash):
    """Read static reviewed pairs for one exact export; never learn new pairs."""
    if not KNOWN_METADATA_PATH.is_file():
        return {}, None
    known = json_file(KNOWN_METADATA_PATH)
    require(known.get("schemaVersion") == 1 and isinstance(known.get("builds"), list),
            "Invalid known-build metadata policy")
    matches = [entry for entry in known["builds"]
               if entry.get("manifestSha256") == manifest_hash and entry.get("playerSha256") == player_hash]
    require(len(matches) <= 1, "Ambiguous known-build metadata policy")
    if not matches:
        return {}, None
    build = matches[0]
    entries, reason = build.get("metadataRewrites"), build.get("verificationLimit")
    require(isinstance(entries, list) and entries and isinstance(reason, str) and reason,
            "Missing metadata exception details")
    pairs = {}
    for entry in entries:
        name = str(safe_relative(entry.get("path")))
        require(name.startswith(("Assets/Resources/Art/Table/", "Assets/Resources/Art/Wallpapers/")) and
                name.endswith(".png.meta") and name not in pairs, "Invalid pinned sprite metadata path: " + name)
        for prefix in ("authored", "built"):
            require(type(entry.get(prefix + "SizeBytes")) is int and 0 <= entry[prefix + "SizeBytes"] <= MAX_FILE_BYTES and
                    isinstance(entry.get(prefix + "Sha256"), str) and re.fullmatch(r"[a-f0-9]{64}", entry[prefix + "Sha256"]),
                    "Invalid pinned metadata size/hash: " + name)
        pairs[name] = entry
    return pairs, reason


def inventory(entries, label):
    require(isinstance(entries, list) and 0 < len(entries) <= MAX_ENTRIES, "Invalid " + label + " inventory")
    result, folded = {}, set()
    for entry in entries:
        require(isinstance(entry, dict), "Invalid " + label + " entry")
        name = str(safe_relative(entry.get("path")))
        require(name.casefold() not in folded, "Duplicate " + label + " path: " + name)
        require(type(entry.get("sizeBytes")) is int and 0 <= entry["sizeBytes"] <= MAX_FILE_BYTES,
                "Invalid file size: " + name)
        require(isinstance(entry.get("sha256"), str) and re.fullmatch(r"[a-f0-9]{64}", entry["sha256"]),
                "Invalid SHA-256: " + name)
        result[name] = entry
        folded.add(name.casefold())
    return result


def extract_archive(archive, destination):
    require(archive.is_file() and archive.stat().st_size <= MAX_TOTAL_BYTES, "Missing or oversized build ZIP")
    with zipfile.ZipFile(archive) as source:
        entries = source.infolist()
        require(0 < len(entries) <= MAX_ENTRIES, "Build ZIP has too many entries")
        seen, total = set(), 0
        # Inspect the entire central directory before extracting any file.
        for item in entries:
            raw = item.orig_filename
            name = str(safe_relative(raw[:-1] if item.is_dir() else raw))
            require(name.casefold() not in seen, "Duplicate ZIP path: " + name)
            seen.add(name.casefold())
            mode = item.external_attr >> 16
            require(not stat.S_ISLNK(mode) and stat.S_IFMT(mode) in (0, stat.S_IFREG, stat.S_IFDIR),
                    "ZIP links or special files are not supported: " + name)
            require(not item.flag_bits & 1, "Encrypted ZIP entries are unsupported")
            require(item.file_size <= MAX_FILE_BYTES, "Oversized ZIP entry: " + name)
            total += item.file_size
            require(total <= MAX_TOTAL_BYTES, "Build ZIP exceeds the expanded size limit")
            require(item.file_size < 1024 * 1024 or item.file_size <= max(1, item.compress_size) * 2000,
                    "Excessive ZIP compression ratio: " + name)
        for item in entries:
            name = item.orig_filename.rstrip("/")
            target = destination.joinpath(*safe_relative(name).parts)
            if item.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            count = 0
            with source.open(item) as incoming, target.open("xb") as outgoing:
                for chunk in iter(lambda: incoming.read(1024 * 1024), b""):
                    count += len(chunk)
                    require(count <= item.file_size and count <= MAX_FILE_BYTES, "Expanded ZIP entry exceeds its size")
                    outgoing.write(chunk)
            require(count == item.file_size, "Truncated ZIP entry: " + name)


def validate_export(root, project=None, require_cloud=False):
    root = Path(root).resolve()
    manifest = json_file(root / "build-manifest.json")
    require(manifest.get("schemaVersion") == 2 and manifest.get("nativeBridgeVersion") == 1,
            "Unsupported build manifest/bridge version")
    require(manifest.get("target") == "WebGL" and manifest.get("unityVersion") == "6000.3.8f1",
            "Unexpected Unity version or build target")
    kinds = ("Unity Build Automation",) if require_cloud else ("Unity Build Automation", "Unity Editor")
    require(manifest.get("buildKind") in kinds, "Build is not an accepted Unity export")
    artifacts = inventory(manifest.get("artifacts"), "artifact")
    sources = inventory(manifest.get("sources"), "source")
    actual = set()
    for file in root.rglob("*"):
        require(not file.is_symlink(), "Export contains a symbolic link: " + str(file))
        if file.is_file():
            name = file.relative_to(root).as_posix()
            if name != "build-manifest.json":
                actual.add(name)
    # Packing is a repository transport step after export. Validate each gzip
    # and metadata pair; original restored artifacts must still be present.
    packaging = set()
    for metadata_name, suffix in (("packed-player.json", ".wasm"), ("packed-data.json", ".data")):
        metadata_path = "Build/" + metadata_name
        packed = root / metadata_path
        if not packed.is_file() or metadata_path in artifacts:
            continue
        import gzip
        info = json_file(packed)
        filename = str(safe_relative(info.get("file")))
        require("/" not in filename and filename.endswith(suffix), "Unsafe packed artifact filename")
        original_name = "Build/" + filename
        require(original_name in artifacts, "Packed artifact is absent from build manifest")
        expected = artifacts[original_name]
        require(info.get("bytes") == expected["sizeBytes"] and info.get("sha256") == expected["sha256"],
                "Packed artifact metadata differs from Unity manifest")
        archive = root / (original_name + ".gz")
        value, count = hashlib.sha256(), 0
        with gzip.open(archive, "rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                count += len(chunk)
                require(count <= expected["sizeBytes"], "Packed artifact exceeds expected size")
                value.update(chunk)
        require(count == expected["sizeBytes"] and value.hexdigest() == expected["sha256"], "Packed artifact checksum mismatch")
        packaging.update((metadata_path, original_name + ".gz"))
    require(actual - packaging == set(artifacts),
            "Artifact inventory differs from export: " + str(sorted((actual - packaging) ^ set(artifacts))[:8]))
    for name, item in artifacts.items():
        file = root.joinpath(*safe_relative(name).parts)
        require(file.is_file() and file.stat().st_size == item["sizeBytes"] and digest(file) == item["sha256"],
                "Artifact size/checksum mismatch: " + name)
    compiled = {}
    for suffix in (".loader.js", ".framework.js", ".data", ".wasm"):
        matches = [name for name in artifacts if name.startswith("Build/") and name.count("/") == 1 and name.endswith(suffix)]
        require(len(matches) == 1 and artifacts[matches[0]]["sizeBytes"] > 0, "Expected one uncompressed " + suffix + " artifact")
        compiled[suffix] = matches[0]
    html = (root / "index.html").read_text(encoding="utf-8-sig")
    require("{{{" not in html, "Unresolved Unity HTML template variables")
    for name in compiled.values():
        require(PurePosixPath(name).name in html, "Launcher does not reference exported artifact: " + name)
    wasm = root / compiled[".wasm"]
    with wasm.open("rb") as stream:
        require(stream.read(8) == b"\0asm\1\0\0\0", "Invalid WebAssembly header")
    require(artifacts[compiled[".wasm"]]["sha256"] != OLD_PLAYER_SHA256, "Export contains the old supplied player")
    framework = (root / compiled[".framework.js"]).read_text(encoding="utf-8")
    for marker in BRIDGE_MARKERS:
        require(marker in framework, "Native bridge marker missing: " + marker)
    for name in LOBBY_FILES:
        require(name in artifacts and artifacts[name]["sizeBytes"] > 0, "Exported lobby file missing: " + name)
    tests = json_file(root / "BuildReports/test-report.json")
    require(tests.get("ok") is True and tests.get("failures") == 0 and tests.get("checks", 0) > 0 and
            tests.get("suites") and all(test.get("passed") is True for test in tests["suites"]),
            "Exported gameplay tests did not pass")
    for name in ("test-report.txt", "ui-test-report.txt", "online-presentation-test-report.txt"):
        relative = "BuildReports/" + name
        require(relative in artifacts and artifacts[relative]["sizeBytes"] > 0, "Missing Editor report: " + name)
        if name != "test-report.txt":
            text = (root / relative).read_text(encoding="utf-8-sig")
            require(re.search(r"checks=[1-9]\d* failures=0\s*$", text), "Editor test report failed: " + name)
    compared, rewritten, extra_meta, extra_sources, line_endings = 0, [], [], [], []
    metadata_rewrites, metadata_limit = [], None
    if project is not None:
        # Artifact inventory, hashes, native bridge and Editor reports have all
        # passed before a build-specific source metadata exception is considered.
        pinned_pairs, pinned_limit = pinned_metadata_rewrites(
            digest(root / "build-manifest.json"), artifacts[compiled[".wasm"]]["sha256"])
        project = Path(project).resolve()
        authored = set()
        for directory in ("Assets", "Packages", "ProjectSettings"):
            require((project / directory).is_dir(), "Checkout is missing " + directory)
            for file in (project / directory).rglob("*"):
                require(not file.is_symlink(), "Authored input is a symbolic link: " + str(file))
                if not file.is_file():
                    continue
                name = file.relative_to(project).as_posix()
                authored.add(name)
                require(name in sources, "Build manifest is missing authored source: " + name)
                if name in BUILD_REWRITTEN:
                    rewritten.append(name)
                    continue
                expected = sources[name]
                matched = source_match(file, expected)
                if matched is None and name in pinned_pairs:
                    pair = pinned_pairs[name]
                    if (file.stat().st_size == pair["authoredSizeBytes"] and digest(file) == pair["authoredSha256"] and
                            expected["sizeBytes"] == pair["builtSizeBytes"] and expected["sha256"] == pair["builtSha256"]):
                        metadata_rewrites.append(name)
                        metadata_limit = pinned_limit
                        continue
                require(matched is not None, "Build does not match the current authored source: " + name)
                if matched != "raw":
                    line_endings.append({"path": name, "manifestLineEndings": matched})
                compared += 1
        extra_meta = [name for name in sources if name not in authored and name.endswith(".meta")]
        extra_sources = [name for name in sources if name not in authored and not name.endswith(".meta")]
    source_comparison = "not requested"
    if project is not None:
        source_comparison = "matched authored checkout, including exact LF/CRLF equivalents"
        if rewritten:
            source_comparison += "; " + str(len(rewritten)) + " build-rewritten settings excluded"
        if metadata_rewrites:
            source_comparison += "; " + str(len(metadata_rewrites)) + " pinned metadata rewrites documented, rewritten bytes not independently verified"
    return {"validated": True, "unityRebuilt": True, "unityVersion": manifest["unityVersion"],
            "buildKind": manifest["buildKind"], "builtAtUtc": manifest.get("builtAtUtc"),
            "artifactCount": len(artifacts), "compiledArtifacts": compiled,
            "sourceComparison": source_comparison,
            "comparedSourceFiles": compared, "buildRewrittenPaths": sorted(rewritten),
            "lineEndingEquivalentSources": sorted(line_endings, key=lambda item: item["path"]),
            "documentedMetadataRewriteCount": len(metadata_rewrites),
            "documentedMetadataRewrites": sorted(metadata_rewrites), "metadataVerificationLimit": metadata_limit,
            "additionalGeneratedMetaFiles": len(extra_meta), "additionalBuildSources": sorted(extra_sources)}


def import_build(archive, project=PROJECT, output=None, validate_only=False):
    project = Path(project).resolve()
    output = Path(output or project / "Builds/WebGL")
    require(not output.is_symlink(), "Build output destination cannot be a symbolic link")
    output = output.resolve()
    require(output != project and output not in project.parents and
            not any(output == project / name or project / name in output.parents for name in ("Assets", "Packages", "ProjectSettings")),
            "Unsafe build output destination")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".webgl-import-", dir=output.parent) as temporary:
        scratch = Path(temporary)
        unpacked = scratch / "unpacked"
        unpacked.mkdir()
        extract_archive(Path(archive), unpacked)
        roots = [file.parent for file in unpacked.rglob("build-manifest.json") if (file.parent / "index.html").is_file()]
        require(len(roots) == 1, "Expected exactly one Unity export with index.html and build-manifest.json")
        export = roots[0]
        result = validate_export(export, project, require_cloud=True)
        result["imported"] = False
        if validate_only:
            return result
        require(not output.exists() or output.is_dir(), "Build destination is not a directory")
        backup = scratch / "previous-output"
        had_output = output.exists()
        if had_output:
            os.replace(output, backup)
        try:
            os.replace(export, output)
        except BaseException:
            if had_output:
                os.replace(backup, output)
            raise
        result.update(imported=True, output=str(output))
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--project-root", type=Path, default=PROJECT)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--artifacts-only", action="store_true", help="Skip checkout matching; permitted only with --validate-only")
    args = parser.parse_args()
    require(not args.artifacts_only or args.validate_only, "--artifacts-only requires --validate-only")
    if args.input.is_dir():
        require(args.validate_only, "Directory input requires --validate-only")
        result = validate_export(args.input, None if args.artifacts_only else args.project_root)
        result["imported"] = False
    else:
        require(not args.artifacts_only, "Archive imports always compare authored sources")
        result = import_build(args.input, args.project_root, args.output, args.validate_only)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, zipfile.BadZipFile, KeyError, TypeError) as error:
        raise SystemExit("Build validation failed: " + str(error))
