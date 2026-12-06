#!/usr/bin/env python3
"""Verify the 3.10.1 ARM64 XAPK metadata and native card tables without running it.

Only Python's standard library is needed. Addresses below come from the supplied
Cpp2IL BalootUtils decompilation. This verifies data, not complete method recovery.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import struct
import zipfile

TABLES = {
    "NormalRank": (0x0162538C, [1, 2, 3, 7, 4, 5, 6, 8]),
    "HokomRank": (0x0162530C, [9, 10, 15, 13, 16, 11, 12, 14]),
    "NormalPoints": (0x01625550, [10, 2, 3, 4, 11]),
    "HokomPoints": (0x0162534C, [0, 0, 14, 10, 20, 3, 4, 11]),
    "ProjectAbnat": (0x015657C0, [20, 50, 100, 400]),
    "OneBasedSeatTeams": (0x01564020, [1, 2, 1, 2]),
}

def digest(data):
    return hashlib.sha256(data).hexdigest()

def file_digest(path):
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()

def mapped_offset(data, address, length):
    if data[:6] != b"\x7fELF\x02\x01" or struct.unpack_from("<H", data, 18)[0] != 183:
        raise ValueError("Expected a little-endian AArch64 ELF64 library")
    phoff = struct.unpack_from("<Q", data, 32)[0]
    phentsize, phnum = struct.unpack_from("<HH", data, 54)
    for index in range(phnum):
        kind, flags, offset, vaddr, _, filesz, memsz, alignment = struct.unpack_from("<IIQQQQQQ", data, phoff + index * phentsize)
        if kind == 1 and vaddr <= address and address + length <= vaddr + filesz:
            result = offset + address - vaddr
            if result + length <= len(data):
                return result
    raise ValueError(f"Address 0x{address:x} is not mapped to file-backed ELF bytes")

def verify(xapk, recovery=None, extract_dir=None):
    metadata = None
    native = None
    locations = {}
    with zipfile.ZipFile(xapk) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        if manifest.get("package_name") != "com.remalit.kammelna" or manifest.get("version_name") != "3.10.1":
            raise ValueError("These table addresses are only documented for com.remalit.kammelna 3.10.1")
        for apkname in archive.namelist():
            if not apkname.endswith(".apk"):
                continue
            with zipfile.ZipFile(io.BytesIO(archive.read(apkname))) as apk:
                for name in apk.namelist():
                    if name == "lib/arm64-v8a/libil2cpp.so":
                        native = apk.read(name)
                        locations["native"] = apkname + ":" + name
                    elif name.endswith("/Managed/Metadata/global-metadata.dat"):
                        metadata = apk.read(name)
                        locations["metadata"] = apkname + ":" + name
    if native is None or metadata is None:
        raise ValueError("Matching ARM64 native library and IL2CPP metadata were not both found")
    magic, version = struct.unpack_from("<II", metadata)
    if magic != 0xFAB11BAF:
        raise ValueError("Invalid IL2CPP metadata header")
    tables = []
    for name, (address, expected) in TABLES.items():
        offset = mapped_offset(native, address, len(expected) * 4)
        actual = list(struct.unpack_from("<" + "i" * len(expected), native, offset))
        tables.append({"name": name, "virtualAddress": hex(address), "fileOffset": hex(offset),
                       "values": actual, "expected": expected, "matches": actual == expected})
    report = {
        "scope": "Static original native-table and metadata verification; no Android code executed",
        "package": manifest["package_name"], "version": manifest["version_name"],
        "xapk": {"name": xapk.name, "sizeBytes": xapk.stat().st_size, "sha256": file_digest(xapk)},
        "native": {"source": locations["native"], "sizeBytes": len(native), "sha256": digest(native), "architecture": "AArch64 ELF64 little-endian"},
        "metadata": {"source": locations["metadata"], "sizeBytes": len(metadata), "sha256": digest(metadata), "version": version},
        "tables": tables,
        "passed": all(table["matches"] for table in tables),
        "limits": "Data-table agreement does not prove recovered C# methods, auction behavior, UI, or complete game equivalence."
    }
    if recovery:
        with zipfile.ZipFile(recovery) as archive:
            names = [name for name in archive.namelist() if name.endswith("/input/Data/Managed/Metadata/global-metadata.dat")]
            if len(names) != 1:
                raise ValueError("Expected exactly one recovery metadata input")
            recovered = archive.read(names[0])
            report["metadata"]["matchesRecoveryMetadata"] = metadata == recovered
            report["passed"] = report["passed"] and metadata == recovered
    if extract_dir:
        extract_dir.mkdir(parents=True, exist_ok=True)
        (extract_dir / "libil2cpp.so").write_bytes(native)
        (extract_dir / "global-metadata.dat").write_bytes(metadata)
    return report

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xapk", type=Path)
    parser.add_argument("--recovery", type=Path, help="Optional recovery ZIP to compare exact metadata")
    parser.add_argument("--extract-native", type=Path, help="Optional directory for non-executable analysis inputs")
    parser.add_argument("--report", type=Path, default=Path(__file__).resolve().parents[1] / "RecoveryReports/native-verification.json")
    args = parser.parse_args()
    report = verify(args.xapk, args.recovery, args.extract_native)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    raise SystemExit(0 if report["passed"] else 1)

if __name__ == "__main__":
    main()
