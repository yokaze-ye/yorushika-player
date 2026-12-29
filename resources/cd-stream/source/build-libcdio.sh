#!/usr/bin/env bash
# Configure and build a patched, static GNU libcdio 2.4.0 with the Windows raw
# audio-read IOCTL patch, then install it under tools/libcdio-patched.
set -e
export PATH="/ucrt64/bin:$PATH"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# 指定临时构建工作区；默认当前目录。需要事先把上游 libcdio 解压到
# $ROOT/tools/libcdio-release/libcdio-2.4.0（补丁由脚本目录提供）。
ROOT="${YORU_CD_BUILD_ROOT:-$(pwd)}"
SRC="$ROOT/tools/libcdio-release/libcdio-2.4.0"
PREFIX="$ROOT/tools/libcdio-patched"
cd "$SRC"
if ! grep -q 'DiskOffset.QuadPart = (long long)2048' lib/driver/MSWindows/win32_ioctl.c; then
  patch -p1 < "$SCRIPT_DIR/libcdio-2.4.0-yoru.patch"
fi
if [ ! -f config.status ]; then
  ./configure \
    --prefix="$PREFIX" \
    --disable-shared --enable-static \
    --disable-example-progs --disable-cpp-progs --without-cdda-player
fi
# configure 的 Windows 头文件探测在 UCRT64 下会漏掉 windows.h，导致 image/bincue.c 等
# 找不到 MAX_PATH；这里补上（只影响本地静态库构建）。
sed -i 's|/\* #undef HAVE_WINDOWS_H \*/|#define HAVE_WINDOWS_H 1|' config.h
make -j4
make install
echo "installed to $PREFIX"
ls -l "$PREFIX/lib" | head -20
