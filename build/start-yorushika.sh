#!/bin/sh
# 夜鹿播放器 Linux 启动脚本（便携 tar.gz 用）
cd "$(dirname "$0")" || exit 1
exec ./yorushika-player --no-sandbox "$@"
