# EglantinePS5 v1.000.004 (PS5 14.00 port)

**Update policy:** In-app updates are disabled in this Kraken package; Kraken tests upstream updates on the test console before publishing them here. Prior tested versions are kept on the repo and available through Inkjet **UPDATES → Versions / Revert**.


**Unofficial Switch 2 / Switch 1 emulator port for PS5 homebrew** (`PPSA98515`),
an unofficial PlayStation 5 port of [Eglantine](https://github.com/Djihads80/Eglantine)
(a Switch 2 capable fork of [Eden](https://github.com/eden-emulator/mirror)).
GPL-3.0-or-later. Compatibility and performance are alpha-level and vary by game.
This package contains no game files, keys, firmware, or BIOS.

## Artifact

- **Release asset:** [`EglantinePS5-v1.000.004-14.00-libcfix.zip`](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v1.1.0/EglantinePS5-v1.000.004-14.00-libcfix.zip)
- **Size:** `119,987,492` bytes
- **SHA-256:** `146b30f1625c550d0ba2be5a5b7ae75f27a2e1b724c4f0d0f7a9ec3639b696fb`
  (also in `EglantinePS5-v1.000.004-14.00-libcfix.zip.sha256`)
- **Upstream:** [`heydemoura/EglantinePS5`](https://github.com/heydemoura/EglantinePS5)
  release `v1.000.004` (prerelease, 2026-11-24)
- Upstream release ZIP: `EglantinePS5-v1.000.004.zip` — `38,940,373` bytes,
  SHA-256 `8b7c5121858b19c5142ac67639bf3e91e741370b99617caa2efd1bda77502f79`
- **Changed files:**
  - `PPSA98515/sce_module/libc.prx` replaced with Kraken's
    canonical-NID-hash-fixed clean-room libc
    (`e6ff45d16adf687855cc3b33b0c8a4132b6504360b221e0a34c7e99fb3ba0036` →
    `f8ef6543bed7bad256e10577e027d35ea2e059bb4a4d1bd90c9395115e298536`,
    same bytes as `artifacts/retroarch/libc.prx`).
  - `PPSA98515/eboot.bin` (`83,113,982` B, SHA-256
    `89fadb378efb50a71f0fbbf2272b498b0126a0da8c9ff9c2e0f0bc590c5d9a37`)
    patched at FSELF offset `0x296470` (`55` → `c3` at the
    `UpdateNotice::Start` entry) to disable the in-app update check/offer for
    the Kraken-pinned build. All other files are upstream unchanged; ZIP
    entries are stored `0777`.

## What it is

- Switch 2 / Switch 1 emulator using the Eglantine/Eden core on the PS5's
  Vulkan (PS5 Mesa/RADV) or OpenGL backend.
- **Unencrypted `.nup` files and extracted game folders** start without keys or
  firmware. **Encrypted `.nsp` / `.xci` files** need your own `prod.keys`
  (and optional `title.keys`) plus extracted firmware NCAs.
- Folder layout: `/data/homebrew/PPSA98515/` for the app; game files default to
  `/data/eglantineps5/` with `roms/`, `keys/`, `firmware/`, `updates/`, `mods/`.
  Choose any readable folder in **Settings > Game files**.
- Bundled `lapy.elf` elevation helper and `self-updater.elf`; uses the local ELF
  loader on TCP `9021` and ShadowMountPlus 1.7beta13 (or newer) for folder
  mounting and `/data` sandbox access.
- Features include Vulkan/OpenGL renderers, resolution/upscaling options,
  per-game settings, controller mapping, saves, mods, updates/DLC, shader cache,
  and in-game shortcuts; see the upstream README inside the ZIP.

## Required Kraken / AniketosHEN configuration

1. **ShadowMountPlus 1.7beta13** (or newer) running, with folder-app scanning
   (`app_install_all = 1` in `/data/shadowmount/config.ini`).
2. **Payload loader on TCP `9021`** (Kraken `elfldr`/`socksrv`; AniketosHEN's
   loader also works).
3. **AniketosHEN 2.1 app-jailbreak allowlist:** add `PPSA98515` to
   `[app_jailbreak] exact_title_ids` in `/data/AniketosHEN_2.0/config.ini`, for
   example:
   ```ini
   exact_title_ids=ITEM00001,NPXS39041,PKGI13337,PKGI12345,TOOL00001,PPSA99000,PPSA92000,PPSA98515
   ```
   Wait a few seconds for HEN's config watcher to reload (or restart HEN).
   With the allowlist entry EglantinePS5 gets filesystem access through HEN
   (`elevation=existing` in the boot trace); its bundled Lapy helper remains the
   fallback for older setups.
4. **Console clock:** set the correct date/time for TCP `9021` self-updater use
   and any online features.

## Install on Kraken 14.00

1. Load kstuff P3 + AniketosHEN 2.1 + ShadowMountPlus (as usual).
2. Unzip `EglantinePS5-v1.000.004-14.00-libcfix.zip` so
   `/data/homebrew/PPSA98515/eboot.bin` exists. Ensure the folder is recursively
   `0777` (`ftpsrv` uploads create `0777`; some other tools leave `0644`, so
   `chmod -R 777 /data/homebrew/PPSA98515` if needed).
3. Put your own files where EglantinePS5 can read them — default
   `/data/eglantineps5/`:
   ```text
   /data/eglantineps5/
   ├── keys/        prod.keys, title.keys (only for encrypted .nsp/.xci)
   ├── firmware/    extracted *.nca (only for encrypted .nsp/.xci)
   ├── roms/        your .nup / .nsp / .xci / extracted game folders
   ├── updates/     optional update/DLC NSP/XCI files
   └── mods/        optional per-title mods/cheats
   ```
   Do not upload game files into this repository; they are not included.
4. Wait for ShadowMountPlus to register **EglantinePS5** (`PPSA98515`), then
   launch it from the Home tile or `POST /api/v1/apps/PPSA98515/launch` via HEN.
5. Open **Settings > Game files**, pick your game-files folder, close and reopen
   EglantinePS5, then open **Library**.

## Verification status on retail PS5 14.00 — VERIFIED

Tested on retail PS5 `CFI-7119 B01X`, firmware **14.00**, with Kraken `probe757`
+ P3 kstuff `86ef057d…` + AniketosHEN 2.1 + ShadowMountPlus 1.7beta13 + TCP
`9021` payload loader. See [`VERIFICATION.md`](VERIFICATION.md) for details.

- EglantinePS5 `v1.000.004` registered as `PPSA98515` and launched with
  `elevation=existing`, `filesystem access status=0`, Vulkan/OpenGL launcher,
  keys/firmware startup checks passed, and `game loaded (status 0)`.
- **The Legend of Zelda: Ocarina of Time** (`v131072` `.nup`, 25,622,267,860 B,
  user's own dump) booted to title screen and intro cutscene; ~60 FPS on title,
  ~35–40 FPS in the intro scene.
- **Metroid Dread** (`.xci`, 4,431,814,656 B, user's own dump) booted to the
  Samus Files screen and intro at ~60 FPS.
- Boot traces and screenshots are in `evidence/` and `screenshots/`.

## Caveats

- **14.10 untested.** The package was validated only on retail 14.00.
- **Alpha emulator:** compatibility, performance and stability vary by game;
  crashes and glitches are possible. Back up save data.
- Encrypted NSP/XCI games require your own keys and extracted firmware NCAs;
  unencrypted `.nup` files and extracted folders do not. Tested firmware NCAs
  were 19.0.1; keys/firmware are **not** bundled here.
- Not every Switch 1 dump was tested (for example Pokémon Legends: Arceus
  remained untested).
- The packaged `self-updater.elf` remains, but the update check is disabled
  in this Kraken build. Use **Payload Deck → Reinstall** to move to a tested
  release. To re-enable in-app updates later, restore the `0x55` byte at
  FSELF offset `0x296470` in `PPSA98515/eboot.bin` (and re-apply Kraken
  patches if an upstream update replaces `libc.prx`).
- No Sony or Nintendo files are bundled; use only dumps you own.

## Credits

- **Djihads80 / Eglantine** and **Eden Emulator Project** — emulator core,
  GPL-3.0-or-later; Zortos Eglantine fork and contributors.
- **heydemoura / EglantinePS5** — PS5 port, launcher, packaging and frontend.
- **Mihawk-99** — PS5 Mesa/RADV and PS5_Vulkan; **mpereiraesaa** — PS5_Vulkan;
  **blackbearreloaded** — PS5 Native App Boilerplate, ps5-opengl and Lapy fork;
  **ArkSama / PS5-Lapy-JB-Daemon** contributors — elevation helper lineage.
- **Kraken** — canonical-NID `libc.prx` repair, 14.00 folder deployment,
  AniketosHEN allowlist notes and retail 14.00 verification.
- Full third-party notices and licence texts are included inside the ZIP
  (`THIRD_PARTY_NOTICES.md`, `LICENSE`, `PPSA98515/licenses/`).
