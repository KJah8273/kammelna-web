#!/usr/bin/env python3
"""Create deterministic MP3 compatibility copies of original OGG game audio.

Requires ffmpeg with libmp3lame. Original OGG files remain unchanged. Run after
recover-baloot-voices.py and build-baloot-browser.py. The complete map is added to
catalog.audioFallbacks, with derived/source hashes in audio-compatibility.json.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile


ENCODING_ARGS = [
    "-map", "0:a:0", "-map_metadata", "-1", "-vn", "-sn", "-dn",
    "-codec:a", "libmp3lame", "-q:a", "4", "-fflags", "+bitexact",
    "-flags:a", "+bitexact", "-id3v2_version", "0", "-write_id3v1", "0",
    "-write_xing", "1", "-f", "mp3",
]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def package(project):
    menu = project / "Assets/WebGLTemplates/Kammelna/Menu"
    assets = menu / "assets"
    catalog_path = menu / "catalog.js"
    source = catalog_path.read_text(encoding="utf-8")
    match = re.search(r"window\.KammelnaCatalog\s*=\s*(\{.*\});", source, re.S)
    if not match:
        raise ValueError("Missing or invalid game catalog")
    catalog = json.loads(match[1])
    originals = [
        path for actor in catalog["voiceActors"] for path in actor["cues"].values()
    ]
    originals += [f"table/audio/card{n}.ogg" for n in range(1, 7)]
    originals += ["table/audio/your-turn.ogg"]
    if len(originals) != 223 or len(set(originals)) != 223:
        raise ValueError("Expected 216 actor cues plus seven original OGG effects")
    for relative in originals:
        path = (assets / relative).resolve()
        if path.suffix != ".ogg" or not path.is_relative_to(assets.resolve()) or not path.is_file():
            raise ValueError(f"Invalid original audio path: {relative}")
    version = subprocess.run(
        ["ffmpeg", "-version"], check=True, capture_output=True, text=True
    ).stdout.splitlines()[0]
    records, fallbacks = [], {}
    with tempfile.TemporaryDirectory(prefix="kammelna-audio-compat-") as staging:
        staging = Path(staging)

        def convert(relative):
            original = assets / relative
            destination_relative = (
                str(Path(relative).with_suffix(".mp3"))
                if relative.startswith("recovered/audio/")
                else "recovered/audio-compat/" + original.stem + ".mp3"
            )
            destination = staging / destination_relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            original_data = original.read_bytes()
            result = subprocess.run(
                ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(original)]
                + ENCODING_ARGS + [str(destination)], capture_output=True, text=True
            )
            if result.returncode:
                raise ValueError(f"Conversion failed for {relative}: {result.stderr}")
            decoded = subprocess.run(
                ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(destination),
                 "-f", "null", "-"], capture_output=True, text=True
            )
            if decoded.returncode:
                raise ValueError(f"MP3 decode failed for {relative}: {decoded.stderr}")
            data = destination.read_bytes()
            if not data or data[:3] == b"ID3" or data[-128:-125] == b"TAG":
                raise ValueError(f"Unexpected metadata/empty MP3 for {relative}")
            if original.read_bytes() != original_data:
                raise ValueError(f"Original source changed during packaging: {relative}")
            return {
                "source": relative, "sourceSha256": sha(original_data),
                "sourceBytes": len(original_data), "file": destination_relative,
                "sha256": sha(data), "bytes": len(data), "decodedSuccessfully": True,
            }

        with ThreadPoolExecutor(max_workers=4) as workers:
            records = list(workers.map(convert, originals))
        # Conversion and decode must succeed for every file before any output is published.
        for record in records:
            path = assets / record["file"]
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes((staging / record["file"]).read_bytes())
            fallbacks[record["source"]] = record["file"]
    catalog["audioFallbacks"] = fallbacks
    catalog_path.write_text(
        source[:match.start(1)] + json.dumps(catalog, ensure_ascii=False, indent=2)
        + source[match.end(1):], encoding="utf-8"
    )
    report = {
        "schemaVersion": 1,
        "method": "MP3 compatibility derivatives of original packaged OGG files; all originals retained unchanged. ffmpeg/libmp3lame VBR quality 4 with metadata removed and bitexact flags. Each derivative is decoded fully with ffmpeg -xerror before publication.",
        "encoderVersion": version,
        "encodingCommand": ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", "{source}"]
        + ENCODING_ARGS + ["{destination}"],
        "selection": "Runtime uses the original OGG where Audio.canPlayType reports Vorbis support; otherwise it selects this MP3 mapping. WAV effects and music retain their existing format.",
        "originalVoiceProvenance": "RecoveryReports/baloot-voices.json",
        "originalEffectsProvenance": "RecoveryReports/audio-provenance.json",
        "files": records,
        "counts": {"voiceFallbacks": 216, "effectFallbacks": 7, "files": len(records),
                   "bytes": sum(record["bytes"] for record in records)},
    }
    report_path = project / "RecoveryReports/audio-compatibility.json"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report["counts"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    print(json.dumps(package(args.project.resolve())))
