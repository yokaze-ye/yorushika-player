#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd /root
./cosmocc-dir/bin/cosmocc -o /root/yoru-ape "$SCRIPT_DIR/yoru-ape.c"
mkdir -p /root/ape-test
cp /root/yoru-ape /root/ape-test/Yorushika-APE.exe
cat "$SCRIPT_DIR/../../release/Yorushika-1.1.16-win-linux-bundle.zip" >> /root/ape-test/Yorushika-APE.exe
ls -l /root/ape-test/Yorushika-APE.exe
head -c 16 /root/ape-test/Yorushika-APE.exe | od -An -tx1
