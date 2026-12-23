#!/usr/bin/env python3
"""Build the PE/ZIP dual-face experimental package.

The Windows stub is a valid .NET PE. It is prefixed to a ZIP that stores
windows/ and linux/ complete Electron builds. We then rewrite the ZIP central
directory offsets so .NET's ZipArchive (and other classic ZIP readers) can
open the PE as a ZIP without needing SFX-aware offset guessing.
"""
from __future__ import annotations

import os
import shutil
import struct
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STUB = ROOT / "build" / "dual-launcher" / "YorushikaDual.exe"
WIN = ROOT / "release" / "win-unpacked"
LINUX = ROOT / "release" / "linux-unpacked"
PREFIX = "yorushika-player-1.1.16"
OUT = ROOT / "release" / "Yorushika-1.1.16-win-linux-dual.exe"
PAYLOAD = ROOT / "release" / ".dual-payload.zip"
RAW = ROOT / "release" / ".dual-raw.exe"
README = ROOT / "build" / "README-dual.txt"

UNIX_EXEC = {"yorushika-player", "chrome-sandbox", "chrome_crashpad_handler", "start-yorushika.sh"}


def zipinfo(arcname: str, file: Path) -> zipfile.ZipInfo:
    zi = zipfile.ZipInfo.from_file(str(file), arcname)
    zi.create_system = 3  # Unix, so Linux unzip honors modes
    mode = 0o755 if file.name in UNIX_EXEC else 0o644
    zi.external_attr = ((0o100000 | mode) << 16)
    zi.compress_type = zipfile.ZIP_DEFLATED
    return zi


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
            arc = child + "/" + rel
            info = zipinfo(arc, f)
            with open(f, "rb") as src, z.open(info, "w") as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
            n += 1
    return n


def adjust_zip_offsets(path: Path, prefix_len: int) -> None:
    with open(path, "r+b") as f:
        f.seek(0, os.SEEK_END)
        size = f.tell()
        f.seek(max(0, size - 65557))
        tail = f.read()
        e = tail.rfind(b"PK\x05\x06")
        if e < 0:
            raise RuntimeError("EOCD not found")
        eocd_pos = size - len(tail) + e
        f.seek(eocd_pos)
        eocd = f.read(22)
        if eocd[:4] != b"PK\x05\x06":
            raise RuntimeError("bad EOCD")
        total = struct.unpack_from("<H", eocd, 10)[0]
        cd_size, cd_off = struct.unpack_from("<II", eocd, 12)
        if total == 0xFFFF or cd_size == 0xFFFFFFFF or cd_off == 0xFFFFFFFF:
            raise RuntimeError("ZIP64 is not supported by this experimental adjuster")
        pos = prefix_len + cd_off
        count = 0
        for i in range(total):
            f.seek(pos)
            hdr = f.read(46)
            if hdr[:4] != b"PK\x01\x02":
                raise RuntimeError("bad central directory header at entry " + str(i))
            nlen, elen, clen = struct.unpack_from("<HHH", hdr, 28)
            old_off = struct.unpack_from("<I", hdr, 42)[0]
            f.seek(pos + 42)
            f.write(struct.pack("<I", old_off + prefix_len))
            pos += 46 + nlen + elen + clen
            count += 1
        if count != total or pos != prefix_len + cd_off + cd_size:
            raise RuntimeError("central directory walk mismatch " + str((count, total, pos, prefix_len + cd_off + cd_size)))
        f.seek(eocd_pos + 16)
        f.write(struct.pack("<I", cd_off + prefix_len))
    print("adjusted", total, "central headers; prefix", prefix_len)


def main() -> None:
    if not STUB.exists():
        raise SystemExit("missing stub: " + str(STUB))
    if not (WIN / "Yorushika.exe").exists() or not (LINUX / "yorushika-player").exists():
        raise SystemExit("missing Windows or Linux unpacked build")
    t0 = time.time()
    print("zipping", WIN, "and", LINUX)
    with zipfile.ZipFile(PAYLOAD, "w", zipfile.ZIP_DEFLATED, allowZip64=False, compresslevel=1) as z:
        nw = add_tree(z, WIN, "YorushikaDual-windows")
        nl = add_tree(z, LINUX, "linux")
        z.write(README, "README-DUAL.txt")
    print("payload entries", nw, "+", nl, "size MB", round(PAYLOAD.stat().st_size / 1048576, 1), "in", round(time.time() - t0, 1), "s")
    stub = STUB.read_bytes()
    with open(RAW, "wb") as out, open(PAYLOAD, "rb") as src:
        out.write(stub)
        shutil.copyfileobj(src, out, 1024 * 1024)
    adjust_zip_offsets(RAW, len(stub))
    os.replace(RAW, OUT)
    PAYLOAD.unlink(missing_ok=True)
    print("OUT", OUT, OUT.stat().st_size)


if __name__ == "__main__":
    main()
