#!/usr/bin/env bash
# Build the CD-DA PCM stream helper with GNU libcdio (MSYS2 UCRT64).
set -e
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
export PATH="/ucrt64/bin:$PATH"
ROOT="${YORU_CD_BUILD_ROOT:-$(pwd)}"
PREFIX="$ROOT/tools/libcdio-patched"
gcc -O2 -Wall -Wextra -I"$PREFIX/include" -o "$SCRIPT_DIR/yoru-cd-stream.exe" "$SCRIPT_DIR/cd-stream-helper.c" \
  "$PREFIX/lib/libcdio.a" -liconv -lm -lwinmm
echo "built: $SCRIPT_DIR/yoru-cd-stream.exe"
