#!/usr/bin/env python3
"""Restore or pack the exported WebAssembly file using Python's standard library."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "Builds" / "WebGL"


def prepare(root=ROOT, pack=False):
    build = Path(root) / "Build"
    manifest = build / "packed-player.json"
    players = sorted(build.glob("*.wasm"))
    if len(players) > 1:
        raise ValueError("Expected exactly one uncompressed WebAssembly player")
    if pack:
        if len(players) != 1:
            raise ValueError("A complete exported WebAssembly player is required before packing")
        target = players[0]
        archive = target.with_name(target.name + ".gz")
        data = target.read_bytes()
        archive.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
        manifest.write_text(json.dumps({"file": target.name, "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest()}, indent=2) + "\n")
        print(f"Packed {target.name}: {len(data)} -> {archive.stat().st_size} bytes")
        return
    # A fresh Unity build already has its own complete player and takes priority.
    if players:
        return
    expected = json.loads(manifest.read_text())
    filename = expected.get("file")
    if not isinstance(filename, str) or not filename.endswith(".wasm") or filename != Path(filename).name or any(char in filename for char in ("/", "\\", ":", "\x00")):
        raise ValueError("Packed player manifest names an unexpected file")
    target = build / filename
    archive = target.with_name(target.name + ".gz")
    size = expected.get("bytes")
    if type(size) is not int or not 8 <= size <= 512 * 1024 * 1024:
        raise ValueError("Packed player manifest has an invalid size")
    with gzip.open(archive, "rb") as stream:
        data = stream.read(size + 1)
    if len(data) != expected["bytes"] or hashlib.sha256(data).hexdigest() != expected["sha256"]:
        raise ValueError("Packed WebAssembly failed its size/checksum validation")
    temporary = target.with_suffix(".wasm.tmp")
    temporary.write_bytes(data)
    temporary.replace(target)
    print(f"Restored and verified {target.name}: {len(data)} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=ROOT)
    parser.add_argument("--pack", action="store_true", help="Refresh the packed file after a Unity rebuild")
    args = parser.parse_args()
    prepare(args.root, args.pack)
