# Upstream

This repository is the community distribution of the **Kraken** jailbreak chain
and **Inkjet** launcher.

> **Package update responsibility:** Kraken disables in-app updates in each
> bundled package (ProsperoStore, RetroArch, RecompStore, EglantinePS5, Orbit
> Store; Mariachii has no self-updater) and takes responsibility for testing
> upstream updates on the test console before pushing them. Prior tested
> versions stay on the repo/release and are listed in catalog
> `previous_versions`; Inkjet’s UPDATES tab checks on open, installs tested
> updates (all or individually), and its Versions/Revert picker uninstalls the
> current package and installs the chosen kept version.

Runtime exploit files were originally synced from:

- **Repository:** [MotoSquid/PS5-14.00-Debug-Menu](https://github.com/MotoSquid/PS5-14.00-Debug-Menu)
- **Synced from commit:** `bbe9fed39767f9c7b23accb4efcf1414f7c91dbc`

Kraken `main` also includes merged PR #9 (`b197fa925a15c8496c3ae4bb681a887efff6342a`,
fd17 probe realignment) directly on the probes. Debug-Menu was later trimmed to
standard Debug Settings only; Kraken is maintained independently as the
community jailbreak/HEN distribution. The engine repo contains the probe
history, calibration notes, evidence logs and kernel research; this repo
vendors only the runtime files needed by Inkjet + AniketosHEN so end users get
a clear folder to run.

## Vendored runtime files

- `document/en/ps5/index.html`
- `document/en/ps5/src/**` (runtime engine + `payload.probe757.js` / `payload.probe1410.js` + `probe757_payload.elf`; `main.js` also renders the post-jailbreak Kraken Payload Deck)
- `document/en/ps5/assets/**` and `assets/**` (Kraken banner/header/background art, Payload Deck screenshots, and Barlow Condensed Bold font with SIL OFL license)
- `host.py`, `payload_catalog.py`, `payloads/catalog.json`, `tests/`, `scripts/fakedns.py`, `scripts/probe_retry.py` (`host.py` auto-sends the P3 kstuff ELF to TCP 9021 before the bootstrapper on Load HEN; `--no-kstuff` disables; `/payloads/catalog` and `/payloads/run` back the post-jailbreak Payloads panel, with pinned SHA-256 verification and `cache/` downloads)
- `Tester/server.py`, `Tester/README.md`
- `artifacts/aniketoshen-1400/**` (AniketosHEN 2.1 14.00 port, bootstrapper `.lzma` auto-unpacked to `.elf` on first use, patch and checksums)
- `artifacts/inkjet-files/**` (local MIT-licensed console helper for `/payloads/save`, `/payloads/saved`, `/payloads/saved/run`, `/payloads/saved/delete`, `/packages/status` + `/packages/updates` + `/packages/install` + `/packages/remove` + `/packages/progress` streaming ZIP/`.ffpkg` installs under `/data/homebrew/`, VERSION/HASH helper checks, and the `KRKN00001` Kraken Auto Loader icon installer; source/icon art/Makefile; ELF built with ps5-payload-sdk)
- `artifacts/kstuff/**` (kstuff-ng no-TF P3 payload, license, patches and verification notes; historical P2 retained)
- `artifacts/shadowmountplus/**` (ShadowMountPlus 1.7beta13 14.00 retail-fallback build, patch and checksums)
- `artifacts/orbit-store/**` (Orbit Store 1.9.7 14.00 service patch scripts/stubs, app image checksum, global fakelib copies and checksums; `orbit-store.elf` and `PPSA99177.ffpkg` are release assets)
- `artifacts/retroarch/**` (optional RetroArch v4.7.0-beta-4 14.00 folder build notes, libc hash fix, `mount-retro.elf` and checksums; full ZIP is a v1.1.0 release asset)
- `artifacts/payload-manager/**` (optional unmodified upstream PS5 Payload Manager v0.6.6 ELF, GPL-3.0 licence, checksum and 14.00 verification notes)
- `artifacts/prospero-store/**` (optional ProsperoStore v1.000.123 14.00 port notes, libc fix checksum and HEN allowlist/verification; patched ZIP is a v1.1.0 release asset)
- `artifacts/recomp-store/**` (optional RecompStore v4.0.0 14.00 port notes, rebuilt payloads and checksums; patched ZIP and full installer are v1.1.0 release assets)
- `artifacts/eglantineps5/**` (optional EglantinePS5 v1.000.004 14.00 port notes, libc hash fix, screenshots/boot traces and checksum; patched ZIP is a v1.1.0 release asset)
- `artifacts/mariachii/**` (optional Mariachii 01.000.004 14.00 libc-fix notes, param metadata and checksum; patched ZIP is a v1.1.0 release asset)

## Bundled bootstrapper

- Source: **AniketosHEN 2.1** upstream commit `e33328e7b67ea15b481fcc26673cc724ef4a7c54`
  (`Andrew-dll/AniketosHEN_2.0`), source-rebuilt with local 14.00/Kraken fixes.
- `bootstrapper.elf.lzma` — 7,706,731 bytes, SHA-256
  `8ab044db0a5e0070859c6f6ffeac5622d914f8d57ecff4a283a0d0718f6535a9`
- Unpacked `bootstrapper.elf` — 43,385,608 bytes, SHA-1
  `69f77b5a34a3fcfa4a99031ac3c578a04b923762` (also in
  `artifacts/aniketoshen-1400/bootstrapper.elf.sha1`), SHA-256
  `9649e776996b52f683e9529be6c2aadd2813a4659d31de5ad98b6b33867604ea`
- Source-built wrapper `AniketosHEN.elf` — 8,232,176 bytes, SHA-256
  `e81cfee08bae1e774b688915aaa8da0ddbca26fa6412ae0439909ad5b11e0c6a`
  (Kraken `host.py` sends `bootstrapper.elf` directly to TCP 9021)
- Port patch: `artifacts/aniketoshen-1400/aniketoshen-2.1-1400-port.patch`
  (kstuff process fallback/honor user override, no-TF wait, graceful `/update`
  unmount + read-only `/system`/`/system_ex` restore, parent-dir fsync,
  `/system_tmp` scratch relocation, daemon ShellUI watchdog re-injection).
- Unpacked automatically by `host.py` / `Tester/server.py` to
  `artifacts/aniketoshen-1400/bootstrapper.elf` when only `.lzma` is present.
- Tested on retail 14.00 with the P3 kstuff payload: fresh boot -> Jailbreak ->
  Load HEN reached TCP 5055/9048, `.boot_state phase=running`, health
  `shellui:true`, x5guard diagnostics 45/45 components with 0 misses, payload
  autostart, RetroArch launch/close/relaunch succeeded, ShadowMountPlus
  cold-boot autostart worked, and forced ShellUI restart recovered via the
  watchdog (~15 s). 14.10 remains untested. Details:
  `artifacts/aniketoshen-1400/README.md`.

## kstuff-ng payload — P3

- `artifacts/kstuff/kstuff-ng-14.00-notf-fpkgp2-p3.elf` — 2,073,600 bytes
- SHA-256: `86ef057dfb1bbd787b0c8e8e9d388bb48a9a5ed6f142172c64031a5ba8cdd0d5` (also in `artifacts/kstuff/kstuff-ng-14.00-notf-fpkgp2-p3.elf.sha256`)
- Built from [`mja00/kstuff-ng`](https://github.com/mja00/kstuff-ng) branch
  `feat/14.00-no-tf` at commit `8823d2308273b7bfbac85cbf9fc6e7c2935ded5a`
  (includes `bcf43ccd1191b6a1841dfafe354d769df3363785` and `1b4e0d927f`) with
  `KSTUFF_KELF_NO_TF=1 FPKG_FW_14_PLUS=1 KSTUFF_FPKG_P2=1 KSTUFF_FSELF_P3=1
  KSTUFF_FSELF_P3_NOXO=1 KSTUFF_KLOGK=1`, plus local changes in
  `artifacts/kstuff/kstuff-ng-p3-local-changes-8823-mprotect.patch`
  (`-fuse-ld=lld --image-base=0`, `secflags_compat.c` shim, and the no-TF
  `SYS_mprotect` `vm_map` `max_protection` widening hook).
- GPL-3.0; see `artifacts/kstuff/LICENSE`, `README.md` and `VERIFICATION.md`.
- `host.py` auto-sends this P3 ELF raw over TCP `9021` before the AniketosHEN
  bootstrapper on Load HEN (`--no-kstuff` disables); Tester/server.py and manual
  flows can still send it after Jailbreak, then load HEN.
- Verified on retail 14.00 (2026-12-22): RetroArch core loading fixed and
  verified (NES, SNES, GB/GBA, Genesis, Nintendo DS via melonDS DS + DeSmuME,
  N64 all loaded and rendered frames); P3 fake-SELF hooks retained from the
  previous P3 build (`HomebrewTest2vo3.pkg` reached a running app). **14.10
  testing is still pending.**
- Historical P2 artifact retained at `artifacts/kstuff/kstuff-ng-14.10-notf-fpkgp2.elf`
  (2,013,656 bytes, SHA-256 `08a2591cfd2608186508646c9c4d0b3a38d36d8554cb71a3e0887d2cced42e04`,
  unmodified TLG `ceb9959` copy; FPKG install worked but fake-SELF launch did not).

## ShadowMountPlus 1.7beta13 (PS5 14.00 retail fallback)

- `artifacts/shadowmountplus/shadowmountplus.elf` — 3,610,368 bytes, SHA-256
  `c86272e42c3a8f1e4f2017bd17fea3b6dc7c446e856afb3a4e4a76d31924f9cd`
- Upstream [`drakmor/ShadowMountPlus`](https://github.com/drakmor/ShadowMountPlus)
  tag `1.7beta13` (commit `0de93f6727653a5e4f5946d3dd4777348e8b229e`, including
  retail 14.00–14.42 ShellCore offsets commit `575794f`), plus local
  `shadowmountplus-14.00-retail-fallback.patch`: on retail 14.00 the legacy kit
  queries report TestKit with no profile, so the patch falls back to the matching
  retail offset profile.
- Depends on the AniketosHEN 2.1 `/system_tmp` space fix so
  `/system_tmp/shadowmount.sock` can bind.
- Verified on retail 14.00 cold boot: SMP autostart, hooks installed
  (`launch=1 sandbox=1 install=1`), on-demand RetroArch launch/close/relaunch,
  Orbit Store image `PPSA99177.ffpkg` launch/unmount, folder-game lifecycle and
  global fakelib mounting. `mount-retro.elf` is only a fallback.
- Details: `artifacts/shadowmountplus/README.md`.

## Orbit Store 1.9.7 (PS5 14.00 service patch + app image)

- Upstream: [`saawant12/orbit-store-ps5`](https://github.com/saawant12/orbit-store-ps5)
  v1.9.7 (`orbit_store.elf` SHA-256 `4e62fd3f…`, native TV app image
  `PPSA99177.ffpkg` 218,824,704 bytes SHA-256 `9fdc9a02…`, native app 1.13.7).
- `orbit-store.elf` release asset (patched service) — 60,174,944 bytes,
  SHA-256 `912faac0dbefb7276798bcb19cf76156cf669e6cb113e4b49d3c32d977d96580`.
- Patches: 14.00 `__kernel_init` stub at VA `0x6f2a00` (accepts `0x14000000`
  and installs 14.00 kernel offsets), extractor/copy mode immediates changed
  to `0777` (10 sites in `extract.c`/`files.c`), and Kraken update lock
  (`announcements` URL -> Kraken `orbit.json` with "Orbit is now on PS5!";
  `updates_status`/`tvapp_status` `available=false`); no early `umask(0)`
  (HEN payloads already run umask `0000`). Patch scripts and stubs are in
  `artifacts/orbit-store/`.
- App image `PPSA99177.ffpkg` carries the same patched service copy; release
  asset, checksum in `artifacts/orbit-store/PPSA99177.ffpkg.sha256`.
- Companion global fakelib: ampr_emu 0.4.2.1, pgo_stub 0.6 and dlc_emu 0.3
  nolog under `/data/shadowmount/fakelib` and latest emulator overrides under
  `/data/shadowmount/emus`; copies and hashes in
  `artifacts/orbit-store/global-fakelib/`.
- Verified on retail 14.00: service on TCP `34177`, app image mount/launch/close,
  `0777` extraction, downloads/extraction/registration/launch for Alisa,
  Ascendshaft and Everlune. Details: `artifacts/orbit-store/README.md`.

## RetroArch PS5 v4.7.0-beta-4 folder build (optional)

- Release asset: `PS5_RetroArch-v4.7.0-beta-4-14.00-libcfix.zip` —
  `1,560,043,458` bytes, SHA-256
  `3ca290cfcf4a0344cafe525b2b489a427ad2c84b3fe99312734543855e24b1c9`.
- **Not source-rebuilt:** upstream `mihawk-99/PS5_RetroArch` v4.7.0-beta-4
  folder release (`PS5_RetroArch-v4.7.0-beta-4.zip`, SHA-256
  `31510fb32b1e0b2b3c41d1232f5730ec9d8e4c248c7d6b5a63adddd5f880a455`), with
  `sce_module/libc.prx` replaced by our canonical-NID-hash repair
  (`e6ff45d1…` → `f8ef6543…`), plus `config/frontend.cfg`, root `dev.conf`, and
  seed `retroarch.cfg` keys hiding the Online Updater/core updater.
  `eboot.bin` is unchanged (`22e1814e…`).
- Verified on retail 14.00 with P3 kstuff + AniketosHEN 2.1: Vulkan/RADV XMB
  at 3840x2160, ~119–125 fps, WebUI port 6769 and Lapy elevation; no bundled
  games/BIOS/keys. With the updated P3 mprotect artifact, libretro core loading
  works and NES/SNES/GB/GBA/Genesis/NDS/N64 cores rendered game frames
  (game-mode `--max-frames` tests, not manual play); 14.10 untested.
- fPKG repacks (`RetroArch-alembic.pkg`, `RetroArch-v4.7.0-beta-4-fix.pkg`)
  are not the working path yet: Alembic exits on read-only `/app0`, pkgkit
  fails NAPS layout.
- `artifacts/retroarch/mount-retro.elf` (SHA-256 `b0b923e3…`) remains a manual
  fallback; ShadowMountPlus now mounts `/data/homebrew/PPSA99169` on demand.
- See `artifacts/retroarch/README.md` for installation, provenance, licences
  and credits (Mihawk / PS5_RetroArch, RetroArch/libretro and core authors).

## PS5 Payload Manager v0.6.6 (optional)

- Unmodified upstream release ELF: `artifacts/payload-manager/pldmgr_v0.6.6.elf`
  — `2,845,144` bytes, SHA-256
  `43817f3d8bc7ab7fde0d38b042b16bd5593999ffca00cbcceef0d9efde087e43`.
- Upstream [`itsPLK/ps5-payload-manager`](https://github.com/itsPLK/ps5-payload-manager)
  tag `v0.6.6` (commit `f4f014e8a6b7cd33cdf552e38c4e236ebde27a3d`), GPL-3.0;
  no firmware-offset/source patch was required for 14.00.
- Verified on retail 14.00 standalone via TCP `9021` (probe-only `elfldr`, no
  HEN): web UI/API on TCP `8084`, `/version` `0.6.6`, Home launcher `PLDM00001`
  installed, live official `ps5-payloads-mirror` catalog fetched; console
  stayed alive and `9021` stayed open. Also verified coexisting with live
  AniketosHEN 2.1 and installing/launching `ftpsrv` from the official
  repository (`repo/ftpsrv@e8cce5d1`, TCP `2121`). 14.10 and HEN-autoload
  entry remain untested. Details: `artifacts/payload-manager/README.md` and
  `VERIFICATION.md`.

## ProsperoStore v1.000.123 (PS5 14.00 port)

- Upstream [`darkxex/ProsperoStore`](https://github.com/darkxex/ProsperoStore)
  `v1.000.123` (commit `10eeb0d6be37518d2f1e9386ffb3cdd4e7adae9f`, GPL-3.0),
  release `PPSA99000.zip` SHA-256 `a7e5818e…`.
- Patched release asset `PPSA99000-01.000.123-14.00-libcfix.zip`
  — `32,494,604` bytes, SHA-256 `d55a2161…`; `PPSA99000/sce_module/libc.prx`
  changed (`e6ff45d1…` -> `f8ef6543…`) and `eboot.bin` rebuilt with the Kraken
  update lock (no self-update prompt/row; Kraken-ported IDs suppressed) and
  ZIP entries stored `0777`; checksum in `artifacts/prospero-store/`.
- Requires ShadowMountPlus + 9021 loader + AniketosHEN
  `[app_jailbreak] exact_title_ids` containing `PPSA99000` (and
  `PPSA92000`); verified on retail 14.00: HEN elevation succeeds
  (`status 0 via hen after 1258 ms`, uid 0), 315-app catalog online/icons,
  installed ChihiroStation (`PPSA98662`, 27 MB) and launched from Home to
  first-run setup at ~119–125 fps. Worker fast path/large apps, updates,
  image apps and 14.10 remain untested. Details:
  `artifacts/prospero-store/README.md`, `VERIFICATION.md`.

## RecompStore v4.0.0 (PS5 14.00 port)

- Upstream [`elripalda/RecompStore`](https://github.com/elripalda/RecompStore)
  `v4.0.0` (commit `7d2d9bac4c09c05f2299aefa2010b9d6e9e566fc`,
  GPL-3.0-or-later), release `PPSA92000.zip` SHA-256 `e972a974…`.
- Patched release assets (v1.1.0):
  `PPSA92000-04.000.000-14.00-libcfix-payloads.zip` (`25,740,203` B, SHA-256
  `5be13f97…`), `RecompStore-Installer-14.00.elf` (`26,796,232` B, SHA-256
  `f02bd11f…`), and rebuilt payloads under `artifacts/recomp-store/payloads/`;
  checksums in `artifacts/recomp-store/`.
- Changes: fixed `libc.prx`; rebuilt launcher/copier/receiver/installer with
  upstream ps5-payload-sdk to fix 14.00 startup failure seen in upstream
  Mihawk-fork payloads; patched `eboot.bin` with the Kraken update lock
  (store self-update yields no offer) and rebuilt the full installer with the
  update-locked ZIP; HEN allowlist entry `PPSA92000`.
- Verified on retail 14.00: UI first-run checks green, catalog/network,
  installed Prospero Themes (`PPSA90210`, 9.3 MB) and PKG Folderizer
  (`PPSA99180`, 60 MB, 209 files) via rebuilt copier fast path; normal
  in-store Open with rebuilt launcher opened `PPSA90210`; SMP registered all.
  Rebuilt receiver/full-installer runtime and 14.10 remain open. Details:
  `artifacts/recomp-store/README.md`, `VERIFICATION.md`.

## EglantinePS5 v1.000.004 (optional Switch 2/1 emulator)

- Upstream [`heydemoura/EglantinePS5`](https://github.com/heydemoura/EglantinePS5)
  release `v1.000.004` (prerelease, GPL-3.0-or-later); upstream ZIP
  `EglantinePS5-v1.000.004.zip` `38,940,373` B, SHA-256 `8b7c5121…`.
- Patched release asset `EglantinePS5-v1.000.004-14.00-libcfix.zip`
  — `119,987,492` bytes, SHA-256
  `146b30f1625c550d0ba2be5a5b7ae75f27a2e1b724c4f0d0f7a9ec3639b696fb`;
  `PPSA98515/sce_module/libc.prx` changed (`e6ff45d1…` -> `f8ef6543…`),
  `eboot.bin` patched to disable `UpdateNotice::Start` (in-app update check),
  ZIP entries stored `0777`; checksum in `artifacts/eglantineps5/`.
- Requires ShadowMountPlus + TCP 9021 loader + AniketosHEN allowlist entry
  `PPSA98515`; verified on retail 14.00 with Zelda: Ocarina of Time
  `v131072` `.nup` and Metroid Dread `.xci` booting on Vulkan/RADV; 14.10
  untested. Details: `artifacts/eglantineps5/README.md`, `VERIFICATION.md`.

## Mariachii 01.000.004 (optional Switch 2 HLE emulator)

- Upstream [`mihawk-99/PS5_Mariachii`](https://github.com/mihawk-99/PS5_Mariachii)
  release `01.000.004` (prerelease, GPL-3.0-only); upstream ZIP
  `PPSA99021.zip` `84,994,239` B, SHA-256 `df5a8faa…`.
- Patched release asset `Mariachii-01.000.004-14.00-libcfix.zip`
  — `114,194,394` bytes, SHA-256
  `a0affbe4c35eb4dacfe23ea42d250a9d937de50190a3272f9e4295d7183dcd0d`;
  only `PPSA99021/sce_module/libc.prx` changed (`e6ff45d1…` -> `f8ef6543…`),
  `eboot.bin` unchanged, ZIP entries stored `0777`; checksum in
  `artifacts/mariachii/`.
- HLE with no guest firmware/keys; `.nup`/`.nro` in `/data/mariachii/roms/`;
  requires ShadowMountPlus + TCP 9021 loader + HEN allowlist entry `PPSA99021`.
  Runtime not separately captured in the 2026-12-23 14.00 evidence run; 14.10
  untested. Details: `artifacts/mariachii/README.md`, `VERIFICATION.md`.
