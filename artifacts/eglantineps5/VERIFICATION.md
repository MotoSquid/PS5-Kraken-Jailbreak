# EglantinePS5 v1.000.004 — PS5 14.00 verification

Date: 2026-12-23. Retail PS5 `CFI-7119 B01X`, firmware **14.00**, Kraken
`probe757` + P3 kstuff `86ef057dfb1bbd787b0c8e8e9d388bb48a9a5ed6f142172c64031a5ba8cdd0d5`
+ AniketosHEN 2.1 + ShadowMountPlus 1.7beta13 + payload loader TCP `9021`.

## Artifact changes

- Upstream ZIP `EglantinePS5-v1.000.004.zip`:
  `38,940,373` B, SHA-256
  `8b7c5121858b19c5142ac67639bf3e91e741370b99617caa2efd1bda77502f79`.
- Patched ZIP `EglantinePS5-v1.000.004-14.00-libcfix.zip`:
  `119,987,492` B, SHA-256
  `146b30f1625c550d0ba2be5a5b7ae75f27a2e1b724c4f0d0f7a9ec3639b696fb`.
- `PPSA98515/sce_module/libc.prx` upstream SHA-256
  `e6ff45d16adf687855cc3b33b0c8a4132b6504360b221e0a34c7e99fb3ba0036`
  → patched SHA-256
  `f8ef6543bed7bad256e10577e027d35ea2e059bb4a4d1bd90c9395115e298536`
  (Kraken canonical-NID hash repair; same bytes as
  `artifacts/retroarch/libc.prx`).
- `PPSA98515/eboot.bin` is also patched for the Kraken update lock:
  FSELF offset `0x296470` changed `55` → `c3` (`UpdateNotice::Start` returns
  immediately, so no update check/offer); SHA-256
  `89fadb378efb50a71f0fbbf2272b498b0126a0da8c9ff9c2e0f0bc590c5d9a37`.
  All other file payloads are upstream unchanged.
- ZIP entries are stored `0777`.

## Deployment

- Extracted to `/data/homebrew/PPSA98515` over FTP (`ftpsrv`, creates `0777`
  files/dirs); keys and 19.0.1 firmware NCAs placed in
  `/data/eglantineps5/keys/` and `/data/eglantineps5/firmware/`.
- Added `PPSA98515` to `[app_jailbreak] exact_title_ids` in
  `/data/AniketosHEN_2.0/config.ini` (HEN config watcher reloaded it).
- ShadowMountPlus registered `PPSA98515` (`EglantinePS5`, version `01.000.004`,
  location `dump`); launched from the Home tile.

## Boot/runtime evidence

- Boot trace (`evidence/eglantine-zelda-boot-trace.txt`,
  `evidence/eglantine-dread-boot-trace.txt`):
  - `filesystem access returned status=0, uid=1/1 gid=1/1`
  - `filesystem access: status=0 elevation=existing app=/app0 data=/data/eglantineps5 ...`
  - launcher: `egl 1.4 surface 1920x1080`, `gl 4.6 ... renderer="PS5 AGC"`
  - `setup: Keys and firmware startup checks passed`
  - `game loaded (status 0)`
- **Zelda: Ocarina of Time** (`The Legend of Zelda Ocarina of Time
  [0400486024DEC000][v131072].nup`, 25,622,267,860 B, user's own dump):
  displayed title screen and intro cutscene; observed ~60 FPS on the title
  screen and ~35–40 FPS in the intro scene. Screenshots:
  `screenshots/zelda-title.png`, `screenshots/zelda-cutscene.png`.
- **Metroid Dread** (`[ROMsNS] Metroid Dread.xci`, 4,431,814,656 B, user's own
  dump): reached Samus Files and intro cutscene at ~60 FPS. Screenshots:
  `screenshots/dread-intro.png`, `screenshots/dread-cutscene.png`.
- Full stderr/heap logs from the test remain in the project evidence folder
  `Research/evidence/2026-12-23-switch-xbox-14.00/`.

## Limitations

- Tested on retail 14.00 only; 14.10 not tested.
- Two games were exercised; general Switch 1/2 compatibility and long-session
  stability are not guaranteed (alpha emulator).
- Keys/firmware/game dumps are user-supplied and not included in the artifact.
- No game files or Nintendo firmware/keys were uploaded to the repository.
