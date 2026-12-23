#!/usr/bin/env python3
"""Build a normal Windows+Linux bundle ZIP (two complete folder trees)."""
from __future__ import annotations

import os
import shutil
import time
import zipfile
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WIN = ROOT / "release" / "win-unpacked"
LINUX = ROOT / "release" / "linux-unpacked"
README = ROOT / "build" / "README-win-linux-bundle.txt"
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
OUT = ROOT / "release" / f"Yorushika-{VERSION}-win-linux-bundle.zip"
TOP = f"Yorushika-{VERSION}-win-linux"

UNIX_EXEC = {"yorushika-player", "chrome-sandbox", "chrome_crashpad_handler", "start-yorushika.sh"}


def add_tree(z: zipfile.ZipFile, root: Path, child: str) -> int:
    n = 0
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        filenames.sort()
        for name in filenames:
            f = Path(dirpath) / name
            if not f.is_file():
                continue
            rel = f.relative_to(root).as_posix()
            arc = TOP + "/" + child + "/" + rel
            zi = zipfile.ZipInfo.from_file(str(f), arc)
            zi.create_system = 3  # Unix permissions are honored by Linux unzip
            mode = 0o755 if f.name in UNIX_EXEC else 0o644
            zi.external_attr = (0o100000 | mode) << 16
            zi.compress_type = zipfile.ZIP_DEFLATED
            with open(f, "rb") as src, z.open(zi, "w") as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
            n += 1
    return n


def main() -> None:
    if not (WIN / "Yorushika.exe").exists() or not (LINUX / "yorushika-player").exists():
        raise SystemExit("missing win-unpacked or linux-unpacked; build both first")
    t0 = time.time()
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, allowZip64=False, compresslevel=1) as z:
        nw = add_tree(z, WIN, "windows")
        nl = add_tree(z, LINUX, "linux")
        zi = zipfile.ZipInfo.from_file(str(README), TOP + "/README.txt")
        zi.create_system = 3
        zi.external_attr = (0o100644 << 16)
        zi.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(zi, README.read_bytes())
    print("OUT", OUT, OUT.stat().st_size, "windows files", nw, "linux files", nl, "in", round(time.time() - t0, 1), "s")


if __name__ == "__main__":
    main()
