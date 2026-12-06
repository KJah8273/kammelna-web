#!/usr/bin/env python3
"""Restore or pack the supplied WebAssembly file using Python's standard library."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "Builds" / "WebGL"


def prepare(root=ROOT, pack=False):
    build = Path(root) / "Build"
    target = build / "WebGL.wasm"
    archive = build / "WebGL.wasm.gz"
    manifest = build / "packed-player.json"
    if pack:
        data = target.read_bytes()
        archive.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
        manifest.write_text(json.dumps({"file": target.name, "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest()}, indent=2) + "\n")
        print(f"Packed {target.name}: {len(data)} -> {archive.stat().st_size} bytes")
        return
    # A fresh Unity build already has its own complete player and takes priority.
    if target.is_file():
        return
    expected = json.loads(manifest.read_text())
    if expected.get("file") != target.name:
        raise ValueError("Packed player manifest names an unexpected file")
    data = gzip.decompress(archive.read_bytes())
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
