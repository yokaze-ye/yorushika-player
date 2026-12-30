Yorushika Player 1.3.3 (Linux x64, experimental)
===================================================

This is an experimental Linux build produced by cross-building the existing
Electron app. The Linux build path has been smoke-tested under WSL2 Ubuntu
24.04 x64 (WSLg): startup, local library scan, WAV playback, lyrics/furigana,
settings, external-link filtering and the auto-update preference. See the
repository's VERIFICATION.md for the latest run. It has not yet been validated
on every native Linux distribution or desktop environment; audio and GPU
behaviour depend on the host libraries.

How to run
----------
1. Extract the tar.gz.
2. Run:  sh ./start-yorushika.sh
   (or chmod +x ./start-yorushika.sh first, then ./start-yorushika.sh)
   The launcher adds --no-sandbox, which is needed on many distros because
   Chromium's setuid sandbox is not configured inside a portable archive.
3. If the window opens with an empty library, open "我的曲库" and choose your
   music folder (or drag audio files into the window).

What works on Linux (code-level portable parts)
-----------------------------------------------
* Local music library, playback (HTML audio), queue, search, now playing
* Lyrics (line and word highlighting), furigana and desktop lyrics
* Bilibili audio source (requires network; login is a Chromium session cookie)
* Official Bilibili MV/LIVE iframe
* Theme / i18n / local settings

Not available on Linux
----------------------
* CD playback and CD ripping: the Windows MCI/PowerShell backends are
  intentionally disabled and the CD nav entry is hidden on non-Windows.
* The Windows launcher (.cmd) and first-run SmartScreen unblocking are not used.

Runtime dependencies (typical Ubuntu/Debian names)
--------------------------------------------------
Electron still needs the desktop libraries, e.g.:
libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6
libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1
libxdamage1 libxfixes3 libxrandr2 libpango-1.0-0 libcairo2
(exact package names depend on distro/version; newer Ubuntu may use t64 names).

Data directories
----------------
* Linux: $XDG_DATA_HOME/YorushikaPlayer/data, or ~/.local/share/YorushikaPlayer/data
* Chromium session: <dataDir>/chromium
* Logs: <dataDir>/electron.log

License / credits / data sources
--------------------------------
Fan project. Yorushika Player is licensed under GPL-3.0-only; see LICENSE and
NOTICE.md for the full license, copyright and third-party attributions.
Complete corresponding source for this release is available from the project
repository at the matching version tag; GitHub Releases also provide source
archives. Songs, MVs and trademarks belong to their respective owners.
Verify the SHA-256 of this tar.gz against the matching .sha256 file on the
Releases page. Ed25519 release manifests cover the Windows zip; the Linux
tar.gz is covered by SHA-256.
Singing-pronunciation readings in resources/sung-readings.json are compiled
from UtaTen (https://utaten.com/, operated by IBG Media) furigana lyrics.
The file stores word-reading pairs only, not full lyrics. This project claims
no ownership of the original lyrics or readings; for personal study only;
please respect UtaTen's terms.
Word-level lyric timings may come from AMLL TTML DB
(https://github.com/amll-dev/amll-ttml-db) and from Kugou Music's public KRC
lyric data; lyric texts and timings belong to their respective rights holders.
The Windows-only CD helper under resources/cd-stream is GPL-3.0-or-later
(GNU libcdio 2.4.0 patched; GNU libiconv 1.19.1 LGPL-2.1-or-later), with full
source, patches, MSYS2 build recipe and license texts bundled; CD playback is
disabled on Linux.
