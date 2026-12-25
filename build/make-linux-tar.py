#!/usr/bin/env python3
"""Package release/linux-unpacked into the published Linux tar.gz with portable modes."""
from __future__ import annotations

import json
import os
import tarfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
source = ROOT / "release" / "linux-unpacked"
output = ROOT / "release" / f"yorushika-player-{version}-linux-x64.tar.gz"
prefix = f"yorushika-player-{version}-linux-x64"
executables = {"yorushika-player", "chrome-sandbox", "chrome_crashpad_handler", "start-yorushika.sh"}

if not (source / "yorushika-player").exists():
    raise SystemExit("missing release/linux-unpacked; build the Linux directory first")

entries: list[tuple[Path, str, bool]] = []
for dirpath, dirnames, filenames in os.walk(source):
    dirnames.sort()
    filenames.sort()
    relative = Path(dirpath).relative_to(source)
    arc_dir = prefix if str(relative) == "." else prefix + "/" + relative.as_posix()
    entries.append((Path(dirpath), arc_dir, True))
    for name in filenames:
        entries.append((Path(dirpath) / name, arc_dir + "/" + name, False))
entries.sort(key=lambda item: (item[2] is False, item[1]))

with tarfile.open(output, "w:gz", compresslevel=6) as archive:
    for full, arc, is_dir in entries:
        info = archive.gettarinfo(str(full), arcname=arc)
        info.uid = info.gid = 0
        info.uname = info.gname = "root"
        if is_dir:
            info.mode = 0o755
            archive.addfile(info)
        elif full.is_file():
            info.mode = 0o755 if full.name in executables else 0o644
            with open(full, "rb") as handle:
                archive.addfile(info, handle)

print("wrote", output, output.stat().st_size, "at", time.strftime("%Y-%m-%d %H:%M:%S"))
