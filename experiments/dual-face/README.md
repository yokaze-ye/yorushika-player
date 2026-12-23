# Dual-face experiment (not shipped)

This folder archives the PE/ZIP single-file experiment from 2026-12-20.

* `Yorushika-1.1.16-win-linux-dual.exe` — 7 KB .NET PE launcher followed by a
  valid ZIP containing both Electron builds.
* `launcher/YorushikaDual.cs` — Windows stub source (the final version tries
  to call Windows' built-in `tar.exe`, because HIPS on this machine blocks
  an unsigned .NET process from writing even to its own temp folder).
* `build-dual.py`, `README-dual.txt` — original build script and notes
  (their relative paths assume they are still under `build/`).

The ZIP was readable as a ZIP by Python, .NET and 7-Zip, and extraction of the
Windows payload succeeded via tar.exe. It is **not shipped**: on the test
machine HIPS blocked the unsigned launcher from creating its destination
directory, so the automatic launch could not be verified. The practical
release is the normal two-folder bundle instead.
