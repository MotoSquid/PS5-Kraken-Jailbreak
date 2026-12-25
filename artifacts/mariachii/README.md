# Mariachii 01.000.004 (PS5 14.00 port)

**Update policy:** In-app updates are disabled in this Kraken package; Kraken tests upstream updates on the test console before publishing them here. Prior tested versions are kept on the repo and available through Inkjet **UPDATES → Versions / Revert**.


**Independent Switch 2 emulator for PS5 / PS5 Pro** (`PPSA99021`) using
high-level emulation (HLE) with no guest firmware or game decryption keys.
GPL-3.0-only. Compatibility and performance are alpha-level and vary by game.
This package contains no game files, firmware, keys, or BIOS.

## Artifact

- **Release asset:** [`Mariachii-01.000.004-14.00-libcfix.zip`](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v2.0.0/Mariachii-01.000.004-14.00-libcfix.zip)
- **Size:** `114,194,394` bytes
- **SHA-256:** `a0affbe4c35eb4dacfe23ea42d250a9d937de50190a3272f9e4295d7183dcd0d`
  (also in `Mariachii-01.000.004-14.00-libcfix.zip.sha256`)
- **Upstream:** [`mihawk-99/PS5_Mariachii`](https://github.com/mihawk-99/PS5_Mariachii)
  release `01.000.004` (prerelease, 2026-12-23)
- Upstream release ZIP: `PPSA99021.zip` — `84,994,239` bytes, SHA-256
  `df5a8faa68df44aadc66da448ec5f2f5d23612e8936e1cf6087295b82a3b74b4`
- **Only file changed:** `PPSA99021/sce_module/libc.prx` replaced with Kraken's
  canonical-NID-hash-fixed clean-room libc
  (`e6ff45d16adf687855cc3b33b0c8a4132b6504360b221e0a34c7e99fb3ba0036` →
  `f8ef6543bed7bad256e10577e027d35ea2e059bb4a4d1bd90c9395115e298536`,
  same bytes as `artifacts/retroarch/libc.prx`). Every other file is upstream
  unchanged, including `eboot.bin` (`37,163,712` B, SHA-256
  `2bb28eea282e6e438ed8370df53e5f678f277dbe7d7b911dc741facb8f433b21`).
  ZIP entries are stored with `0777` modes for folder deployment.

## What it is

- Mariachii is an independent Switch 2 emulator with a purpose-built HLE core:
  no guest firmware, BIOS, or decryption keys are required.
- Runs supported unencrypted `.nup` packages and `.nro` homebrew.
  Game files go in `/data/mariachii/roms/` (or `mariachii/roms/` on a USB root);
  saves go in `/data/mariachii/save/`.
- First launch asks whether to allow automatic downloads: **Cross** = online
  downloads, **Circle** = offline. Create `/data/mariachii/offline.mode` to force
  offline mode ahead of time.
- Install folder: `/data/homebrew/PPSA99021/`.
- Bundled notices/licences are inside the ZIP (`PPSA99021/NOTICE.md`,
  `PPSA99021/DOWNLOADS.md`, `PPSA99021/LICENSES/`).

## Required Kraken / AniketosHEN configuration

1. **ShadowMountPlus 1.7beta13** (or newer) running, with folder-app scanning
   (`app_install_all = 1` in `/data/shadowmount/config.ini`).
2. **Payload loader on TCP `9021`** (Kraken `elfldr`/`socksrv`; AniketosHEN's
   loader also works).
3. **AniketosHEN 2.1 app-jailbreak allowlist:** add `PPSA99021` to
   `[app_jailbreak] exact_title_ids` in `/data/AniketosHEN_2.0/config.ini`, for
   example:
   ```ini
   exact_title_ids=ITEM00001,NPXS39041,PKGI13337,PKGI12345,TOOL00001,PPSA99000,PPSA92000,PPSA99021
   ```
   Wait a few seconds for HEN's config watcher to reload (or restart HEN).

## Install on Kraken 14.00

1. Load kstuff P3 + AniketosHEN 2.1 + ShadowMountPlus (as usual).
2. Unzip `Mariachii-01.000.004-14.00-libcfix.zip` so
   `/data/homebrew/PPSA99021/eboot.bin` exists. Ensure the folder is recursively
   `0777` (`ftpsrv` uploads create `0777`; some other tools leave `0644`, so
   `chmod -R 777 /data/homebrew/PPSA99021` if needed).
3. Create `/data/mariachii/roms/` and place your own `.nup` / `.nro` files
   there (or use USB `mariachii/roms/`). Create `/data/mariachii/offline.mode`
   if you want offline-only startup. No keys or firmware are needed.
4. Wait for ShadowMountPlus to register **Mariachii** (`PPSA99021`), then
   launch it from the Home tile or `POST /api/v1/apps/PPSA99021/launch` via HEN.
5. On the first Home screen, choose **Circle** for offline mode if you do not
   need automatic downloads.

## Verification status on retail PS5 14.00

- Package is prepared with the same Kraken canonical-NID `libc.prx` repair used
  by the verified EglantinePS5 package; only `sce_module/libc.prx` differs from
  upstream and the ZIP entries are stored `0777`.
- The 2026-12-23 retail 14.00 on-console Switch test run in our captured
  evidence (`Research/evidence/2026-12-23-switch-xbox-14.00/`) exercised
  **EglantinePS5** with Zelda: Ocarina of Time and Metroid Dread; Mariachii was
  allowed for in `/data/AniketosHEN_2.0/config.ini` (`PPSA99021`) and packaged
  as the second Switch emulator option, but its runtime/game boot was not
  separately captured in that evidence bundle. See [`VERIFICATION.md`](VERIFICATION.md)
  for the exact artifact checks and what remains unverified.

## Caveats

- **14.10 untested.**
- **Alpha emulator:** compatibility, performance and stability vary by game;
  crashes and glitches are possible. Back up save data.
- Mariachii uses HLE and does not need keys/firmware; supported game formats
  are unencrypted `.nup` and `.nro` (see upstream documentation).
- Mariachii was not separately runtime-tested in our captured evidence; treat
  its on-console result as unverified until launched/played on your console.
- No Sony or Nintendo files are bundled; use only dumps you own.

## Credits

- **Mihawk-99 / PS5_Mariachii** — Mariachii emulator core, PS5 frontend and
  packaging (GPL-3.0-only).
- Upstream components and notices credited in `PPSA99021/NOTICE.md` and
  `PPSA99021/LICENSES/` inside the ZIP (including PS5_Mesa/RADV, PS5_Vulkan,
  Eden/yuzu, FFmpeg/dav1d, and others).
- **Kraken** — canonical-NID `libc.prx` repair, 14.00 folder-deployment notes
  and HEN allowlist documentation.
