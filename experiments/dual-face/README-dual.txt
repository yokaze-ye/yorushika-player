Yorushika Player 1.1.16 — Windows/Linux dual-face package (experiment)
====================================================================

This ONE file is both:
  * a Windows .NET launcher; double-click it to use the Windows build
  * a valid ZIP archive; on Linux open/extract it with your archive manager
    or `unzip`, then run `linux/start-yorushika.sh`

The file contains BOTH complete Electron builds. They are not a single
native cross-OS binary: Windows runs the bundled Windows Electron and Linux
runs the bundled Linux Electron.

Windows
-------
Double-click this file (place it in a writable folder such as Downloads).
The first launch lets Windows' built-in tar.exe unpack the Windows build to:
  .\YorushikaDual-windows\
next to this file, then starts it. Later launches start immediately.

Linux
-----
  unzip -q "Yorushika-1.1.16-win-linux-dual.exe" -d yorushika-dual
  cd yorushika-dual/linux
  sh ./start-yorushika.sh
(The Linux build is experimental and has not yet been tested on a real
Linux desktop. CD/MCI is Windows-only and is hidden on Linux.)

Build fingerprint: 54d7bae218eab0a8 (same 1.1.16 source as the Windows/Linux
packages). The whole archive is large because it contains both runtimes.
