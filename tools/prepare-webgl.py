#!/usr/bin/env python3
"""Restore or pack exported WebAssembly and Unity data without changing their bytes."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "Builds" / "WebGL"


def prepare_artifact(build, suffix, metadata_name, pack):
    manifest = build / metadata_name
    artifacts = sorted(build.glob("*" + suffix))
    if len(artifacts) > 1:
        raise ValueError("Expected exactly one uncompressed " + suffix + " artifact")
    if pack:
        if len(artifacts) != 1:
            raise ValueError("A complete exported " + suffix + " artifact is required before packing")
        target = artifacts[0]
        archive = target.with_name(target.name + ".gz")
        data = target.read_bytes()
        archive.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
        manifest.write_text(json.dumps({"file": target.name, "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest()}, indent=2) + "\n")
        print(f"Packed {target.name}: {len(data)} -> {archive.stat().st_size} bytes")
        return
    # Older repositories keep uncompressed .data alongside the packed WASM.
    # Existing exported bytes take priority; the export validator checks them.
    if artifacts:
        return
    expected = json.loads(manifest.read_text())
    filename = expected.get("file")
    if not isinstance(filename, str) or not filename.endswith(suffix) or filename != Path(filename).name or any(char in filename for char in ("/", "\\", ":", "\x00")):
        raise ValueError("Packed artifact manifest names an unexpected file")
    target = build / filename
    archive = target.with_name(target.name + ".gz")
    size = expected.get("bytes")
    if type(size) is not int or not 8 <= size <= 512 * 1024 * 1024:
        raise ValueError("Packed artifact manifest has an invalid size")
    with gzip.open(archive, "rb") as stream:
        data = stream.read(size + 1)
    if len(data) != expected["bytes"] or hashlib.sha256(data).hexdigest() != expected["sha256"]:
        raise ValueError("Packed " + suffix + " artifact failed its size/checksum validation")
    temporary = target.with_name(target.name + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(target)
    print(f"Restored and verified {target.name}: {len(data)} bytes")


def prepare(root=ROOT, pack=False):
    build = Path(root) / "Build"
    formats = ((".wasm", "packed-player.json"), (".data", "packed-data.json"))
    if pack:
        for suffix, _ in formats:
            if len(list(build.glob("*" + suffix))) != 1:
                raise ValueError("Exactly one complete " + suffix + " artifact is required before packing")
    for suffix, metadata_name in formats:
        prepare_artifact(build, suffix, metadata_name, pack)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=ROOT)
    parser.add_argument("--pack", action="store_true", help="Refresh packed WASM and data after a Unity rebuild")
    args = parser.parse_args()
    prepare(args.root, args.pack)
