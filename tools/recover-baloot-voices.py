#!/usr/bin/env python3
"""Recover the eight original Baloot voice sets from the supplied recovery ZIP.

Requires UnityPy 1.25.4. Example:
    python tools/recover-baloot-voices.py /path/to/recovery.zip

Run recover-interface-art.py first to create the base catalog. This command only
reads native serialized data; it never executes original app code. Actor order,
identity, and clip membership come from the native Baloot Sound Actors resource.
Arabic names come from the original localization XML. Exported OGG files are
matched to native FSB resources by their complete compressed Vorbis packet stream,
then copied byte for byte, without re-encoding or guessed numeric suffixes.
"""
import argparse
import hashlib
import json
import re
import struct
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import UnityPy

UnityPy.config.FALLBACK_UNITY_VERSION = "6000.3.8f1"

NATIVE = "recovery/input/Data/"
EXPORTED = "recovery/export-pristine/ExportedProject/Assets/"
CUE_KEYS = {
    "50": "fifty", "100": "hundred", "400": "fourHundred",
    "ashkal": "ashkal", "awal": "first", "baloot": "baloot",
    "beforeyou": "beforeYou", "clubs": "clubs", "diamonds": "diamonds",
    "double": "double", "four": "four", "hearts": "hearts",
    "hokom": "hokm", "hokom2": "hokmSecond", "hokomclose": "hokmClosed",
    "hokomopen": "hokmOpen", "ekkah": "eika", "pass": "pass",
    "qahwa": "coffee", "sira": "sira", "spades": "spades", "sun": "sun",
    "thany": "second", "triple": "triple", "turntosun": "turnToSun",
    "wala": "wala", "waraq": "cards",
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


class Reader:
    """Small checked reader for the two known, stripped MonoBehaviour layouts."""

    def __init__(self, data):
        self.data = data
        self.offset = 0

    def take(self, size):
        if size < 0 or self.offset + size > len(self.data):
            raise ValueError("Truncated serialized actor data")
        value = self.data[self.offset:self.offset + size]
        self.offset += size
        return value

    def int32(self):
        return struct.unpack("<i", self.take(4))[0]

    def string(self):
        size = self.int32()
        value = self.take(size).decode("utf-8")
        self.take((-self.offset) % 4)
        return value

    def pointer(self):
        return struct.unpack("<iq", self.take(12))

    def behaviour_name(self):
        if self.pointer() != (0, 0) or self.int32() != 1:
            raise ValueError("Unexpected native MonoBehaviour header")
        self.pointer()  # Serialized MonoScript reference; never loaded/executed.
        return self.string()

    def finish(self):
        if self.offset != len(self.data):
            raise ValueError("Unexpected trailing actor data")


def ogg_packets(data):
    offset, partial, packets = 0, bytearray(), []
    while offset < len(data):
        if data[offset:offset + 4] != b"OggS" or data[offset + 4] != 0:
            raise ValueError("Invalid OGG framing")
        count = data[offset + 26]
        sizes = data[offset + 27:offset + 27 + count]
        if len(sizes) != count:
            raise ValueError("Truncated OGG page")
        position = offset + 27 + count
        for size in sizes:
            piece = data[position:position + size]
            if len(piece) != size:
                raise ValueError("Truncated OGG packet")
            partial.extend(piece)
            position += size
            if size < 255:
                packets.append(bytes(partial))
                partial.clear()
        offset = position
    if partial or len(packets) < 4:
        raise ValueError("Incomplete Vorbis stream")
    if [packet[:7] for packet in packets[:3]] != [
        b"\x01vorbis", b"\x03vorbis", b"\x05vorbis"
    ]:
        raise ValueError("Expected three Vorbis headers")
    return packets


def load_catalog(path):
    source = path.read_text(encoding="utf-8")
    match = re.search(r"window\.KammelnaCatalog\s*=\s*(\{.*\});", source, re.S)
    if not match:
        raise ValueError("Base catalog is missing; run recover-interface-art.py first")
    return json.loads(match[1])


def write_catalog(path, catalog):
    path.write_text(
        '(function () {\n  "use strict";\n'
        '  // All catalog entries are available permanently in this independent port.\n'
        '  window.KammelnaCatalog = '
        + json.dumps(catalog, ensure_ascii=False, indent=2)
        + ';\n}());\n', encoding="utf-8"
    )


def recover(archive, project):
    menu = project / "Assets/WebGLTemplates/Kammelna/Menu"
    catalog = load_catalog(menu / "catalog.js")
    files, actors, actor_records, clip_records = {}, [], [], []
    with zipfile.ZipFile(archive) as z:
        native_cache = {}

        def native_file(name):
            if name not in native_cache:
                environment = UnityPy.load(z.read(NATIVE + name))
                native_cache[name] = next(iter(environment.files.values()))
            return native_cache[name]

        def resolve(file, pointer):
            file_id, path_id = pointer
            target_name = file.externals[file_id - 1].path if file_id else file.name
            target_file = native_file(target_name) if file_id else file
            return target_name, target_file, target_file.objects[path_id]

        manager = native_file("globalgamemanagers")
        resource_manager = next(
            obj for obj in manager.objects.values() if obj.type.name == "ResourceManager"
        ).read_typetree()
        matches = [
            pointer for name, pointer in resource_manager["m_Container"]
            if name == "sounds/baloot sound actors"
        ]
        if len(matches) != 1:
            raise ValueError("Expected exactly one Baloot actor registry")
        registry_name, registry_file, registry_obj = resolve(
            manager, (matches[0]["m_FileID"], matches[0]["m_PathID"])
        )
        reader = Reader(registry_obj.get_raw_data())
        if reader.behaviour_name() != "Baloot Sound Actors" or reader.int32() != 2:
            raise ValueError("Unexpected Baloot actor registry format")
        groups = []
        for _ in range(2):
            group_name = reader.string()
            count = reader.int32()
            if count != 4:
                raise ValueError("Expected four actors per original group")
            groups.append((group_name, [reader.pointer() for _ in range(count)]))
        reader.finish()

        localization_path = EXPORTED + "Resources/language/LocalizationText.txt"
        localization_data = z.read(localization_path)
        localization = ET.fromstring(localization_data.decode("utf-8-sig"))
        arabic_names = {
            item.get("name"): item.findtext("AR")
            for item in localization.iter("TextKey")
        }
        candidates = {}
        for source in z.namelist():
            if not source.startswith(EXPORTED + "AudioClip/") or not source.endswith(".ogg"):
                continue
            base = re.sub(r"_\d+$", "", Path(source).stem)
            if base not in CUE_KEYS:
                continue
            data = z.read(source)
            packets = ogg_packets(data)
            compressed = b"".join(struct.pack("<H", len(p)) + p for p in packets[3:])
            candidates.setdefault(base, []).append((source, data, compressed, len(packets) - 3))

        for group_name, pointers in groups:
            for pointer in pointers:
                actor_file_name, actor_file, actor_obj = resolve(registry_file, pointer)
                reader = Reader(actor_obj.get_raw_data())
                native_name = reader.behaviour_name()
                native_id = reader.int32()
                localization_key = reader.string()
                count = reader.int32()
                if count != len(CUE_KEYS) or native_name != localization_key:
                    raise ValueError("Unexpected Baloot voice actor layout")
                clip_pointers = [reader.pointer() for _ in range(count)]
                reader.finish()
                actor_id = native_name.lower()
                if not re.fullmatch(r"[a-z]{1,24}", actor_id):
                    raise ValueError("Unsafe actor identifier")
                arabic = arabic_names.get(localization_key)
                if not arabic:
                    raise ValueError("Missing original Arabic actor localization")
                actor = {"id": actor_id, "name": arabic, "cues": {}}
                actor_records.append({
                    "id": actor_id, "name": arabic, "nativeName": native_name,
                    "nativeId": native_id, "nativeGroup": group_name,
                    "nativeActorFile": NATIVE + actor_file_name,
                    "nativeActorFileSha256": sha(z.read(NATIVE + actor_file_name)),
                    "localizationKey": localization_key,
                })
                for pointer in clip_pointers:
                    clip_name, _, clip_obj = resolve(actor_file, pointer)
                    if clip_obj.type.name != "AudioClip":
                        raise ValueError("Actor points to a non-audio asset")
                    clip = clip_obj.read_typetree()
                    source_name = clip["m_Name"]
                    cue = CUE_KEYS[source_name]
                    resource = clip["m_Resource"]
                    resource_path = NATIVE + resource["m_Source"]
                    original_fsb = z.read(resource_path)
                    fsb = original_fsb[resource["m_Offset"]:resource["m_Offset"] + resource["m_Size"]]
                    if len(fsb) != resource["m_Size"] or fsb[:4] != b"FSB5":
                        raise ValueError("Unexpected native audio resource")
                    matched = [
                        candidate for candidate in candidates[source_name]
                        if fsb.find(candidate[2]) >= 0
                    ]
                    if len(matched) != 1:
                        raise ValueError(f"Ambiguous original compressed audio: {actor_id}/{source_name}")
                    source, data, compressed, packet_count = matched[0]
                    relative = f"recovered/audio/{actor_id}/{cue}.ogg"
                    if cue in actor["cues"] or relative in files:
                        raise ValueError("Duplicate voice cue")
                    actor["cues"][cue] = relative
                    files[relative] = data
                    clip_records.append({
                        "actorId": actor_id, "cue": cue, "originalClipName": source_name,
                        "file": relative, "bytes": len(data), "sha256": sha(data),
                        "sourceOgg": source, "sourceOggSha256": sha(data),
                        "nativeClipFile": NATIVE + clip_name,
                        "nativeClipFileSha256": sha(z.read(NATIVE + clip_name)),
                        "nativeAudioResource": resource_path,
                        "nativeAudioResourceSha256": sha(original_fsb),
                        "compressedPacketStreamSha256": sha(compressed),
                        "compressedPacketStreamBytes": len(compressed),
                        "compressedPacketCount": packet_count,
                        "compressedPacketOffsetInFsb": fsb.find(compressed),
                        "durationSeconds": clip["m_Length"],
                        "channels": clip["m_Channels"], "sampleRate": clip["m_Frequency"],
                    })
                if set(actor["cues"]) != set(CUE_KEYS.values()):
                    raise ValueError("Incomplete actor set")
                actors.append(actor)
        if len(actors) != 8 or len(files) != 216:
            raise ValueError("Expected eight actors and 216 original cues")
        report = {
            "schemaVersion": 1, "sourceArchive": archive.name,
            "sourceArchiveBytes": archive.stat().st_size,
            "sourceArchiveSha256": sha(archive.read_bytes()),
            "method": "Native ResourceManager resolves Baloot Sound Actors, whose serialized groups resolve eight actors and their exact AudioClip references. All 27 compressed Vorbis cue streams per actor match exactly one exported OGG by every length-prefixed audio packet in native FSB byte order. Exported OGG bytes are copied unchanged. No app code is executed and no clip is synthesized, spliced, or re-encoded.",
            "actorRegistry": NATIVE + registry_name,
            "actorRegistrySha256": sha(z.read(NATIVE + registry_name)),
            "arabicNamesSource": localization_path,
            "arabicNamesSourceSha256": sha(localization_data),
            "actors": actor_records, "voiceActors": actors, "clips": clip_records,
            "counts": {"actors": len(actors), "cuesPerActor": 27, "files": len(files), "bytes": sum(map(len, files.values()))},
            "cueKeyMapping": CUE_KEYS,
            "scope": "Complete original Baloot voice actor sets. Generic interface/card/result effects remain in their existing separately packaged assets; Jackaroo/Tarneeb voice sets are outside this Baloot interface.",
            "absentActorCues": ["redeal", "accept", "doubleOpen", "fourOpen", "kaboot"],
            "notes": ["hokmOpen and hokmClosed retain the original hokomopen/hokomclose announcements; they are not relabeled as a different spoken phrase.", "Actor IDs are stable lowercase original names; native actor order and original Arabic localization are retained. The first actor, turki, is the browser default fallback."],
        }
    # Validate the complete mapping before creating or replacing any output.
    if report["counts"]["bytes"] >= 40_000_000:
        raise ValueError("Original voice package exceeds the requested size limit")
    for relative, data in files.items():
        destination = menu / "assets" / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(data)
    catalog["voiceActors"] = actors
    write_catalog(menu / "catalog.js", catalog)
    report_path = project / "RecoveryReports/baloot-voices.json"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report["counts"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recovery_zip", type=Path)
    parser.add_argument("--project", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    print(json.dumps(recover(args.recovery_zip, args.project.resolve())))
