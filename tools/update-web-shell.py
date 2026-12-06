#!/usr/bin/env python3
"""Apply the HTML shell and recovered-art menu to the WebGL artifact set.

This does NOT compile C#, rebuild Unity assets, or modify the WASM player.
Unity uses the same template when a full build is performed.
"""
from pathlib import Path
import json
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
template = (ROOT / "Assets/WebGLTemplates/Kammelna/index.html").read_text(encoding="utf-8")
values = {
    "WIDTH": "1080", "HEIGHT": "1920",
    "LOADER_FILENAME": "WebGL.loader.js", "DATA_FILENAME": "WebGL.data",
    "FRAMEWORK_FILENAME": "WebGL.framework.js", "CODE_FILENAME": "WebGL.wasm",
    "JSON.stringify(COMPANY_NAME)": json.dumps("Kammelna Local Reconstruction"),
    "JSON.stringify(PRODUCT_NAME)": json.dumps("Kammelna Baloot"),
    "JSON.stringify(PRODUCT_VERSION)": json.dumps("3.10.1-reconstruction"),
}
for filename in ("WebGL.loader.js", "WebGL.data", "WebGL.framework.js", "WebGL.wasm"):
    if not (ROOT / "Builds/WebGL/Build" / filename).is_file():
        raise SystemExit(f"Missing original compiled artifact: {filename}")
template = re.sub(r"^#if USE_THREADS\n.*?^#endif\n", "", template, flags=re.M | re.S)
template = template.replace("#if USE_WASM\n", "").replace("#endif\n", "")
for key, value in values.items():
    template = template.replace("{{{ " + key + " }}}", value)
if "{{{" in template or re.search(r"^#(?:if|endif)", template, re.M):
    raise SystemExit("Unresolved template directive. Use a full Unity build for a different artifact configuration.")
target = ROOT / "Builds/WebGL/index.html"
target.write_text(template, encoding="utf-8", newline="\n")
menu_source = ROOT / "Assets/WebGLTemplates/Kammelna/Menu"
if menu_source.is_dir():
    shutil.copytree(menu_source, target.parent / "Menu", dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("*.meta", "__pycache__", "*.pyc"))
print(f"Updated {target.relative_to(ROOT)} and browser menu assets; compiled WASM and C# behavior are unchanged.")
