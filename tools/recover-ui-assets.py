#!/usr/bin/env python3
"""Recover the four original Hokom chooser icons from an AssetRipper ZIP.

Reads serialized sprite rectangles and atlas GUIDs; executes no uploaded code.
Requires Pillow. Run: python tools/recover-ui-assets.py /path/to/recovery.zip
"""

import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import uuid
import zipfile

from PIL import Image


PREFIX = "recovery/export-pristine/ExportedProject/Assets/"
SPRITES = {"spade": "spade_4", "heart": "heart_7", "club": "club_4", "diamond": "diamond_4"}
SCENE = PREFIX + "Scenes/Phone/03 Game_Baloot.unity"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recovery_zip", type=Path)
    parser.add_argument("--project", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    project = args.project.resolve()
    destination = project / "Assets/Resources/Art/suits"
    destination.mkdir(parents=True, exist_ok=True)
    folder_identity = uuid.uuid5(uuid.NAMESPACE_URL, "kammelna-recovery-ui/suits").hex
    destination.with_suffix(".meta").write_text(
        "fileFormatVersion: 2\nguid: " + folder_identity + "\nfolderAsset: yes\n"
        "DefaultImporter:\n  externalObjects: {}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n",
        encoding="utf-8")
    source_meta = (project / "Assets/Resources/Art/avatar1.png.meta").read_text(encoding="utf-8")

    records = []
    with zipfile.ZipFile(args.recovery_zip) as archive:
        guid_to_texture = {}
        for name in archive.namelist():
            if name.startswith(PREFIX) and name.endswith(".png.meta"):
                match = re.search(r"^guid: (\w+)", archive.read(name).decode("utf-8"), re.MULTILINE)
                if match:
                    guid_to_texture[match.group(1)] = name[:-5]
        scene_bytes = archive.read(SCENE)
        atlases = {}
        for output_name, sprite_name in SPRITES.items():
            sprite_path = PREFIX + "Sprite/" + sprite_name + ".asset"
            sprite_bytes = archive.read(sprite_path)
            sprite_meta = archive.read(sprite_path + ".meta")
            sprite_guid = re.search(r"^guid: (\w+)", sprite_meta.decode("utf-8"), re.MULTILINE)
            if not sprite_guid or not re.search(
                    rb"m_Sprite: \{fileID: \d+, guid: " + sprite_guid.group(1).encode("ascii") + rb",",
                    scene_bytes):
                raise ValueError("Original Baloot scene does not reference the expected sprite: " + sprite_path)
            serialized = sprite_bytes.decode("utf-8")
            texture = re.search(r"    texture: \{fileID: \d+, guid: (\w+)", serialized)
            rect = re.search(
                r"    textureRect:\n      serializedVersion: \d+\n"
                r"      x: ([\d.]+)\n      y: ([\d.]+)\n"
                r"      width: ([\d.]+)\n      height: ([\d.]+)", serialized)
            settings = re.search(r"    settingsRaw: (\d+)", serialized)
            if not texture or not rect or not settings:
                raise ValueError("Missing serialized sprite geometry: " + sprite_path)
            packed_settings = int(settings.group(1))
            if ((packed_settings >> 2) & 15) != 0:
                raise ValueError("Rotated sprites need an explicit recovery adapter: " + sprite_path)
            atlas_path = guid_to_texture[texture.group(1)]
            if atlas_path not in atlases:
                atlas_bytes = archive.read(atlas_path)
                atlases[atlas_path] = (Image.open(io.BytesIO(atlas_bytes)).convert("RGBA"), sha256(atlas_bytes))
            atlas, atlas_hash = atlases[atlas_path]
            x, y, width, height = [int(float(value)) for value in rect.groups()]
            if min(x, y) < 0 or min(width, height) <= 0 or x + width > atlas.width or y + height > atlas.height:
                raise ValueError("Out-of-bounds sprite rectangle: " + sprite_path)
            # Unity sprite coordinates use a lower-left origin; PNG rows start at the top.
            icon = atlas.crop((x, atlas.height - y - height, x + width, atlas.height - y))
            output = destination / (output_name + ".png")
            icon.save(output)
            identity = uuid.uuid5(uuid.NAMESPACE_URL, "kammelna-recovery-ui/suits/" + output_name).hex
            meta = re.sub(r"^guid: \w+", "guid: " + identity, source_meta, flags=re.MULTILINE)
            # These tiny UI sprites should retain their source aspect ratio and
            # pixels; power-of-two scaling or block compression degrades them.
            for field, value in [("enableMipMap", 0), ("nPOTScale", 0), ("textureCompression", 0),
                                 ("alphaIsTransparency", 1), ("wrapU", 1), ("wrapV", 1), ("wrapW", 1)]:
                meta = re.sub(r"(^\s*" + field + r":) \d+", r"\g<1> " + str(value), meta, flags=re.MULTILINE)
            output.with_suffix(".png.meta").write_text(meta, encoding="utf-8")
            records.append({
                "resource": "Art/suits/" + output_name,
                "output": output.relative_to(project).as_posix(),
                "sourceSprite": sprite_path,
                "sourceSpriteSha256": sha256(sprite_bytes),
                "sourceSpriteGuid": sprite_guid.group(1),
                "atlas": atlas_path,
                "atlasSha256": atlas_hash,
                "textureRectLowerLeft": [x, y, width, height],
                "settingsRaw": packed_settings,
                "pngSha256": sha256(output.read_bytes()),
                "rgbaPixelSha256": sha256(icon.tobytes()),
            })
        report = {
            "schemaVersion": 1,
            "method": "Exact rectangle extraction from recovered atlas pixels; no resizing or recoloring",
            "originalScene": SCENE,
            "originalSceneSha256": sha256(scene_bytes),
            "integration": "Unity source only; rebuild WebGL to include these resources",
            "icons": records,
        }
        reports = project / "RecoveryReports"
        reports.mkdir(parents=True, exist_ok=True)
        (reports / "ui-assets.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Recovered " + str(len(records)) + " original Hokom suit icons.")


if __name__ == "__main__":
    main()
