# Yorushika Player notices

Yorushika Player  
Copyright (C) 2026 时雨丸子 (Yorushika Player)

Yorushika Player is licensed under the **GNU General Public License, version 3 only** (`GPL-3.0-only`). The full license text is in [LICENSE](LICENSE). Files that carry their own license notice keep that notice and license; third-party components retain their respective licenses.

Complete corresponding source for a released version is available from this repository at the matching version tag. Each GitHub Release also provides the automatically generated source archives, and the Windows/Linux packages include this notice and the full GPL text.

## QQ Music QRC decryption attribution

`src/main/modules/server/qq-lyrics.ts` includes a TypeScript adaptation of the QQ Music QRC decryption implementation from:

- **JPOP Corpus Tool** — <https://github.com/Yisoragoto/jpop-corpus-tool>
  - Upstream file: `rust/crates/jp-lyric-format/src/crypt.rs`
  - Copyright (C) 2026 Yisoragoto and JPOP Corpus contributors
  - License: GPL-3.0-or-later
  - Accessed: 2026-12-30
- The JPOP Corpus Tool implementation documents **LDDC** as its protocol reference:
  - <https://github.com/chenmozhijin/LDDC>
  - License identified by the upstream source as GPL-3.0-only

This project distributes the combined work under GPL-3.0-only. The upstream copyright and license notices are retained here; the QRC module is no longer described as an independent MIT implementation.

## CD audio streaming helper and bundled components

The standalone helper source `resources/cd-stream/source/cd-stream-helper.c` is licensed under **GPL-3.0-or-later**. It is a separate program invoked by the player over standard I/O, not linked into the Electron application.

It uses:

- **GNU libcdio 2.4.0** — GPL-3.0-or-later, with the Yorushika raw audio IOCTL modifications recorded in `resources/cd-stream/source/libcdio-2.4.0-yoru.patch`.
- **GNU libiconv 1.19.1** — the library is LGPL-2.1-or-later; documentation is GPL-3.0-or-later. The shipped `resources/libiconv-2.dll` is the MSYS2 UCRT64 build and can be replaced by a compatible `libiconv-2.dll`.

The corresponding upstream sources, patches, and build scripts are bundled with the project under `resources/cd-stream/`, including:

- GNU libiconv 1.19.1 upstream source (`libiconv-1.19.1.tar.gz`);
- the MSYS2 `mingw-w64-libiconv` 1.19.1-1 `PKGBUILD` and its patches/`iconv.pc`;
- GNU libcdio 2.4.0 upstream source, patch, and build scripts;
- the GPL and LGPL license texts.

## Third-party software and data

Direct package dependencies and their licenses are listed in the generated `THIRD_PARTY_NOTICES.md` and `sbom.cdx.json` files for each release. Those components retain their original licenses (including MIT and Apache-2.0 where applicable).

Lyrics, translations, timings, singing readings, album artwork, videos, and other content remain the property of their respective rights holders. This is a fan project and does not include audio or video files.
