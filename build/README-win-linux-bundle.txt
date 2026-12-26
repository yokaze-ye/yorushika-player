Yorushika Player 1.2.1 — Windows + Linux bundle
=================================================

This is a normal ZIP containing TWO complete builds. It is NOT a single
cross-OS executable: Windows runs the Windows Electron build, Linux runs
the Linux Electron build.

Windows
-------
Open the windows\ folder and double-click "启动播放器（首次使用请双击）.cmd" (or Yorushika.exe).
If Windows warns about an unsigned app, choose "More info" -> "Run anyway".

Linux (x86_64, experimental, smoke-tested under WSL2 Ubuntu 24.04 + WSLg)
------------------------------------------------------------------------
Open the linux/ folder in a terminal and run:

  sh ./start-yorushika.sh

If your archive tool did not preserve the executable bit, run it with sh
as shown above (the launcher also adds --no-sandbox for portable use).
Typical Ubuntu/Fedora desktop libraries are required (GTK3, NSS, GBM, ALSA...).
The Linux build hides CD/MCI: that feature is Windows-only.

Data directories
----------------
Windows: %LOCALAPPDATA%\YorushikaPlayer\data
Linux:   $XDG_DATA_HOME/YorushikaPlayer/data (or ~/.local/share/YorushikaPlayer/data)

Both folders come from the same 1.2.1 source tree; the build fingerprint is in
resources/resources/version.json in each folder.

Verification and credits
------------------------
Check the ZIP's SHA-256 against the matching .sha256 file on the Releases page.
Each platform folder has its own README with details; Ed25519 release manifests
cover the Windows zip only, Linux is covered by SHA-256.
Singing-pronunciation readings in resources/sung-readings.json are compiled
from UtaTen (https://utaten.com/, operated by IBG Media) furigana lyrics.
The file stores word-reading pairs only, not full lyrics. This project claims
no ownership of the original lyrics or readings; for personal study only;
please respect UtaTen's terms.
