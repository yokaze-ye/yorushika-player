Yorushika Player 1.2.1 (official release)
=========================================

A desktop player for the Japanese band Yorushika (ヨルシカ), built with
Electron + NestJS + Vue 3. Portable: no installer, no admin rights.

System requirements
-------------------
* Windows 10 (1809 or newer) or Windows 11, 64-bit.
  Electron bundles its own Chromium, so Windows 7 / 8 are NOT supported.
* No Edge / WebView2 / .NET / Visual C++ runtime is required.
* ~600 MB free disk space; 4 GB RAM recommended.

First run
---------
1. Recommended: double-click "启动播放器（首次使用请双击）.cmd". It removes the "downloaded
   from the Internet" mark (Zone.Identifier) from the app files, then starts
   the player. If Windows shows a security warning for the script itself,
   allow it once.
2. Or double-click Yorushika.exe directly. Windows SmartScreen may warn
   about this unsigned app: click "More info" -> "Run anyway". After the
   first successful launch the app also removes the download mark itself.
3. If nothing happens, try run-yorushika.cmd (an older name for the same
   launcher). It does not disable the Chromium sandbox.
4. Open "My Library" and pick your music folder, or drag audio files into
   the window.

Where data is stored
--------------------
* Library config, lyrics cache, logs:
  %LOCALAPPDATA%\YorushikaPlayer\data
  (or a writable fallback if that path is unavailable)
* Chromium profile (portable, kept next to the exe when the folder path is
  plain ASCII): .userdata\chromium
  If that folder is not writable, or the install path contains non-ASCII
  characters, the profile goes to C:\Users\Public\YorushikaPlayer\chromium
  and finally to %LOCALAPPDATA%; the app picks the first writable one.
* The old C# version uses the same data folder, so your library mapping,
  volume and language are reused automatically.

Language
--------
The UI follows the system language on first run (Chinese / English /
Japanese). Change it any time in Settings; song and album titles always stay
in their original Japanese.

LIVE page
---------
Five concerts with per-song timestamps taken from the uploader's pinned
comments. Each row jumps straight to that song inside the full Bilibili
video (the embed player's t= parameter).
* Video source: Bilibili @黯雨流年 (UID 21968124).
* HD playback needs a Bilibili account: click "Open in browser" to sign in,
  then watch there for the highest quality.
* Watching inside the app still counts as views for that uploader.

Shortcuts
---------
Space         play / pause only (never switches pages)
F11 / Ctrl+F  fullscreen
Esc           close dialog / queue / settings
/             focus search
When the system forwards its media keys, play/pause, previous, next and stop
work in the background. Stop pauses and rewinds to the beginning. System
volume keys are never registered by the player.

Bilibili audio source (optional, off by default)
---------------------------------------------------
Settings -> About -> "Use Bilibili as audio source".
For songs that are not on this PC, the app plays the Bilibili video's audio
track (audio only, no picture). Quality is lossy and is shown in the UI.
The arrow next to the switch opens an in-app Bilibili login window; the same
account/session is shared with LIVE and MV embeds. Audio cache is stored in
%LOCALAPPDATA%\YorushikaPlayer\data\bili-audio and can be cleared in Settings.
Local files always take priority. Audio copyright belongs to the original
rights holders; for personal preview only - please support official releases.

Privacy
-------
* No telemetry, no analytics, no account required.
* Network is used for: NetEase lyric lookup (by song title), Bilibili videos /
  channel pages when you open LIVE or MV, Bilibili audio when the optional
  "Bilibili audio source" is enabled, and the local HTTP server on 127.0.0.1
  used by the app itself.
* Update checks contact GitHub Releases about 1.5 seconds after launch when
  enabled, reading the signed manifest only; they never download or install
  a package. Turn off "Check for updates on startup" in Settings > About to
  stop the automatic check; the manual check still works.
* Everything else stays on this PC. Library paths, volume, lyrics cache and
  logs live in %LOCALAPPDATA%\YorushikaPlayer and can be deleted at any time.
* The package contains no personal names, paths or runtime profiles.

Release verification
--------------------
Official releases include:
  yorushika-player-<version>-win-x64.zip
  <.zip>.sha256             SHA-256 of the zip
  <.zip>.sig                Ed25519 signature over the zip SHA-256
  <.zip>.release.json       release manifest
  update.json               signed update manifest
Everyday check (recommended): compute the zip's SHA-256 with 7-Zip
(right-click the zip -> CRC SHA -> SHA-256) or on Windows:
  certutil -hashfile .\yorushika-player-<version>-win-x64.zip SHA256
and compare it with the value in the matching .sha256 file on the Releases
page. A hash match checks download integrity only; it does not verify the
signature.
Advanced check: clone the source repository and verify the Ed25519 signature
with the fixed public key (resources/update-public.pem); never trust a key
supplied only by the package:
  node build/verify-release.mjs .\yorushika-player-<version>-win-x64.zip .\yorushika-player-<version>-win-x64.release.json --public-key .\resources\update-public.pem
Author: 时雨丸子
If the hash or signature does not match, the package is NOT official.
Private key stays on the author's machine and is never distributed.

Troubleshooting
---------------
* App does not start at all: try run-yorushika.cmd. If it still fails,
  send %LOCALAPPDATA%\YorushikaPlayer\data\electron.log.
* Black window / GPU issues: launch with --disable-gpu
  (Yorushika.exe --disable-gpu) or set YORU_DISABLE_GPU=1.
* Lyrics show "no lyrics": the first fetch needs network access to NetEase;
  cached songs keep working offline.
* If a folder cannot be written (for example the app is unzipped into
  Program Files), the app falls back to %LOCALAPPDATA% automatically.

Uninstall
---------
Delete the program folder. Nothing is installed system-wide; only
%LOCALAPPDATA%\YorushikaPlayer (data) and the portable Chromium profile in
the folder / C:\Users\Public remain. Remove those manually if you want a
clean uninstall.

Credits
-------
Fan project. All songs, lyrics and videos belong to their respective
owners (n-buna, suis, Universal Music Japan and the Bilibili uploaders).

Data sources
------------
Singing-pronunciation readings in resources/sung-readings.json are compiled
from UtaTen (https://utaten.com/, operated by IBG Media) furigana lyrics.
The file stores word-reading pairs only, not full lyrics. This project claims
no ownership of the original lyrics or readings; for personal study only;
please respect UtaTen's terms.
