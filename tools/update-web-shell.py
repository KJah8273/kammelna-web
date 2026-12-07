#!/usr/bin/env python3
"""Compatibility entry point for the provenance-preserving browser packager.

This never compiles C# or changes native Unity bytes. Use a full Unity build when
native sources or resources change. See package-web-shell.py for release records.
"""
import runpy
from pathlib import Path

if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).with_name("package-web-shell.py")), run_name="__main__")
