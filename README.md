<div align="center">

<h1><img src="assets/kraken-social.jpg" alt="KRAKEN" width="100%"></h1>

<img src="assets/inkjet-title.svg" width="212" alt="INKJET">

**PS5 14.00–14.10 Jailbreak** · **Legacy Galberik 1.0**<br>
Kraken Jailbreak Chain · Web Launcher · AniketosHEN

![Firmware](https://img.shields.io/badge/firmware-14.00%20%E2%80%93%2014.10-08687D?style=flat-square&labelColor=092032)
![Verified](https://img.shields.io/badge/verified-retail%2014.00-087569?style=flat-square&labelColor=092032)
![Status](https://img.shields.io/badge/status-early%20alpha%2Fbeta-975311?style=flat-square&labelColor=092032)
![License](https://img.shields.io/badge/license-MIT-26516B?style=flat-square&labelColor=092032)

<a href="https://ko-fi.com/motoxsquid"><img src="assets/kraken-support.svg" width="200" alt="Buy Me a Coffee on Ko-fi"></a>

**Releases:** [Legacy Galberik 1.0 (v1.0.0)](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/tag/v1.0.0) · [Inkjet 2.0 Tester (experimental 14.10+)](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/tag/v2.0.0)

</div>

<a id="contents"></a>
<details>
<summary><strong>Contents</strong></summary>

- [What is this?](#what-is-this)
- [Payload Deck screenshots](#payload-deck-screenshots)
- [Current Probe](#current-probe)
- [What you need](#what-you-need)
- [Quick start](#quick-start)
- [How to send packages to the console](#how-to-send-packages-to-the-console)
- [Package updates policy](#package-updates-policy)
- [PACKAGES in this Kraken build](#packages-in-this-kraken-build)
- [Retries are normal (known tail-miss limitation)](#retries-are-normal-known-tail-miss-limitation)
- [F.A.Q.](#faq)
- [Troubleshooting](#troubleshooting)
- [Tester server (remote / public use)](#tester-server-remote--public-use)
- [Experimental testing: PS5 14.10+ (Galberik 2.0)](#experimental-testing-ps5-1410-galberik-20)
- [How it works (short version)](#how-it-works-short-version)
- [Known limitations & alpha warning](#known-limitations--alpha-warning)
- [Credits & research](#credits--research)
- [License](#license)

</details>

<p align="center">
  <img src="assets/inkjet-overview.webp" alt="Inkjet launcher on the PS5 with the Kraken artwork and system console" width="760">
</p>

<img src="assets/kraken-wave.svg" alt="" width="100%">

## What is this?

**Inkjet** is the open-source web launcher for the **Kraken** PS5 jailbreak
chain. Kraken is a community jailbreak: it is completely open source, with the
exploit chain, payloads, tools, and documentation curated together by
contributors from across the PS5 homebrew community.

Open **User's Guide** on a PS5 on firmware **14.00 or 14.10**, press **Jailbreak**,
then press **Load HEN**:

> **Default 14.00/14.10 chain: Legacy Galberik 1.0.** The calibrated legacy Kraken chain is the default and stable path. **Galberik 2.0** remains available as an experimental opt-in with `?engine=galberik`; its 14.00 GC/OOM fix is merged and verified end-to-end on retail 14.00 (probe → kernel R/W → ELF loader → HEN).

1. **Jailbreak** runs the exploit (`probe757` on 14.00, `probe1410` on 14.10).
2. **Load HEN** starts **AniketosHEN 2.1** (`util`, `daemon`, ShellUI Toolbox
   and the Home-screen overlay).

No terminal commands on the PS5, no Android app, and no YouTube video needed.

### Package stack

Kraken also gathers the tested package stack used on retail **PS5 14.00**:

| Package | Role |
|---|---|
| **kstuff-ng no-TF P3** | sent automatically before HEN on Load HEN |
| **AniketosHEN 2.1** | 14.00 port with ShellUI watchdog |
| **ShadowMountPlus 1.7beta13** | 14.00 retail-kit fallback + on-demand app mounting |
| **Orbit Store 1.9.7** | 14.00 service patch + `0777` extractor fix |
| **Global fakelib** (`ampr_emu`, `pgo_stub`, `dlc_emu`) | shared folder-game dependencies |
| **RetroArch PS5 v4.7.0-beta-4** | optional folder build |
| **PS5 Payload Manager v0.6.6** | optional payload dashboard on TCP `8084` |
| **ProsperoStore v1.000.123** | optional 14.00 app store (fixed libc + HEN allowlist) |
| **RecompStore v4.0.0** | optional 14.00 app store (fixed libc + rebuilt payloads) |
| **EglantinePS5 v1.000.004** | optional Switch 2/1 emulator (fixed libc; verified with Zelda `.nup` + Metroid Dread `.xci`) |
| **Mariachii 01.000.004** | optional Switch 2 HLE emulator (fixed libc; no keys/firmware needed) |

Everything above is documented and downloadable from this repo/releases. See
[**PACKAGES**](#packages-in-this-kraken-build) for what each piece does, what we
changed, and what was verified; see
[**How to send packages to the console**](#how-to-send-packages-to-the-console)
for installation.

> **Package updates policy:** Kraken has **disabled in-app updates for every
> bundled package** (ProsperoStore, RetroArch, RecompStore, EglantinePS5 and
> Orbit Store; Mariachii has no self-updater) and **takes responsibility for
> testing upstream updates before pushing them**. Tests are run on the test
> console, which keeps the original update-enabled packages; tested releases
> are published here and surfaced through Inkjet’s **UPDATES** tab. Prior
> package versions are kept on this repo/release; **Revert / Versions** opens a
> list of kept versions and selecting one uninstalls the current package and
> installs the chosen version. See
> [**Package updates policy**](#package-updates-policy).

> Verified on retail **PS5 14.00** only. The 14.10 probe is included, but the
> package stack and patched builds have not been tested on 14.10. See
> [Known limitations & alpha warning](#known-limitations--alpha-warning) near
> the bottom. A single-console 14.10 report using the older AniketosHEN 0.04w
> and a local kstuff-ng PR92 build is in
> [`docs/14.10-validation.md`](docs/14.10-validation.md).

> **Console crashed or stuck in Safe Mode?** It is not dead. Follow
> [**PS5 14.00 crash recovery — what to do**](docs/RECOVERY.md) to reinstall the
> official 14.00 Recovery PUP from USB and return to clean stock 14.00. The
> reinstall erases all user data.

<details>
<summary><strong>Proof on a retail PS5 14.00</strong> — screenshots of the live overlay and Toolbox</summary>

AniketosHEN **2.1** live overlay on the PS5 Home screen, alongside **Orbit Store**,
Everlune, Alisa and the other installed apps (created and tested on retail
14.00):

<p align="center">
  <img src="assets/proof-hen-home-14.00-hen21.jpg" alt="AniketosHEN 2.1 overlay live on the PS5 14.00 Home screen with Orbit Store selected" width="760">
  <br>
  <em>AniketosHEN 2.1 overlay live on the retail PS5 14.00 Home screen — Shell FPS, CPU/SoC temperatures, fan, RAM/disk, <code>PS5 firmware: 14.00</code></em>
</p>

<p align="center">
  <img src="assets/proof-aniketoshen-toolbox.jpg" alt="AniketosHEN Toolbox menu on PS5 14.00" width="760">
  <br>
  <em>★AniketosHEN Toolbox running live: HEN Update Manager &amp; Launcher, Payload Manager, Connect from PC &amp; Phone, Content Install &amp; Management, Game Tools, Account &amp; Remote Play, x5Guard™</em>
</p>

</details>

<img src="assets/kraken-wave.svg" alt="" width="100%">

## Payload Deck screenshots

<p align="center">
  <img src="assets/payloads-tab-14.00.jpg" alt="Inkjet Payload Deck — PAYLOADS tab with runnable ELF payloads, Run/Save, bookmark and Details buttons" width="49%">
  <img src="assets/packages-tab-14.00.jpg" alt="Inkjet Payload Deck — PACKAGES tab with FOLDER APP and INSTALLED badges plus Install/Reinstall buttons" width="49%">
</p>

<p align="center">
  <em>Left: <strong>PAYLOADS</strong> tab (13 runnable ELF payloads with Run/Save/Details/bookmark). Right: <strong>PACKAGES</strong> tab (6 folder-app packages, installed ones badged <code>INSTALLED</code> with Reinstall; missing ones show Install).</em>
</p>

<p align="center">
  <img src="assets/packages-progress-14.00.jpg" alt="Inkjet Payload Deck installing ProsperoStore with the download/install progress bar" width="62%">
  <img src="assets/kraken-auto-loader-icon.png" alt="Kraken Auto Loader icon (Games section tile)" width="13%">
</p>

<p align="center">
  <em>Left: the single download/install progress bar while installing a package from its GitHub release asset. Right: the Kraken Auto Loader icon installed as the <code>KRKN00001</code> tile in the main Games section.</em>
</p>

## Current Probe

The current probe is `probe757` with smart appcache fd detection/close (`r116`), verified on retail PS5 14.00. In the latest snapshot: **120 attempts, 115 resolved — 55 hits (47.8%)**, 45 tail misses (39.1%), 13 FD-table misses (11.3%), 2 other failures (1.7%), and 5 aborted attempts.

<p align="center">
  <img src="assets/probe-current-mobile.svg" alt="Current probe r116 — attempt timeline, hit rate and outcome mix" width="100%">
</p>

<img src="assets/kraken-wave.svg" alt="" width="100%">

## What you need

| Requirement | Notes |
|---|---|
| PS5 on **14.00 or 14.10** | 14.10 is auto-detected and uses `probe1410` |
| Computer on same LAN | Python 3 installed; standard library only |
| Ability to change PS5 DNS | Settings → Network → Advanced Settings |
| User's Guide access | The exploit entry point |

No YouTube, no jailbreak USB, no developer kit.

## Quick start

### 1. Download

On a computer on the **same Wi-Fi/LAN as the PS5**:

- Click **Code → Download ZIP**, unzip it, and open the folder, **or**
  `git clone https://github.com/MotoSquid/PS5-Kraken-Jailbreak.git`
- Stay in the folder that contains `host.py`.

### 2. Start the host on your computer

Find your computer's LAN IP (for example `192.168.1.50`) **and your PS5's LAN IP**
(Settings → Network → Connection Status), then run:

```sh
# macOS / Linux
sudo python3 host.py --ip <YOUR-PC-IP> --ps5 <YOUR-PS5-IP> --auto-jailbreak --auto-hen-on-success
```

```powershell
# Windows (open PowerShell as Administrator if port 443 needs elevation)
py host.py --ip <YOUR-PC-IP> --ps5 <YOUR-PS5-IP> --auto-jailbreak --auto-hen-on-success
```

`--ps5` is optional: if omitted, `host.py` auto-detects the PS5 IP from its
first HTTPS/beacon request and uses it for status checks, **Load HEN** (TCP 9021)
and ShellUI reset. You can still pass `--ps5 <YOUR-PS5-IP>` to pin it explicitly.

Keep this terminal open. It serves the exploit page and fake DNS to your PS5.
On the first **Load HEN**, it automatically unpacks the bundled 7.7 MB
`bootstrapper.elf.lzma` into the 43 MB AniketosHEN 2.1 bootstrapper (if
`bootstrapper.elf` is not already present) and sends the P3 kstuff ELF first.

> If your firewall asks, allow Python on your private/LAN network.
> Ports needed: **UDP 53** (DNS) and **TCP 443** (HTTPS page).

### 3. Point the PS5 DNS at your computer

On the PS5:

1. **Settings → Network → Settings → Set Up Internet Connection**
2. Select your network → **Options** → **Advanced Settings**
3. **DNS Settings → Manual**
   - **Primary DNS:** `<YOUR-PC-IP>`
   - **Secondary DNS:** `0.0.0.0` (or leave blank)
4. Save.

### 4. Open User's Guide

On the PS5: **Settings → Guide & Tips, Health & Safety, and Other Information → User's Guide**.

Accept the self-signed certificate prompt once if it appears.

You will see the **Inkjet** screen:

<p align="center">
  <img src="assets/inkjet-1-start.jpg" alt="Inkjet ready — press Jailbreak" width="760">
</p>

### 5. Press **Jailbreak**

Select **Jailbreak** and wait. Keep User's Guide open while it runs.

<p align="center">
  <img src="assets/inkjet-2-running.jpg" alt="Inkjet running the jailbreak exploit" width="760">
</p>

After 20–60 seconds the status turns green:

> `Jailbreak complete — ready to load HEN (pid ...)`

> If instead you see `Jailbreak failed (...)`, that is a normal **tail miss** —
> close/reopen User's Guide and press **Jailbreak** again (see below).

<p align="center">
  <img src="assets/inkjet-3-load-hen-banner.jpg" alt="Jailbreak complete — press Load HEN" width="760">
</p>

### 6. Press **Load HEN**

Select **Load HEN**. Inkjet asks User’s Guide to close itself, and the host
waits for the Guide to close/hide before sending the bootstrapper. On 14.x the
host first sends the P3 kstuff ELF over TCP 9021 (waiting up to ~12 seconds for
installation), then waits for User’s Guide to go away before sending the
AniketosHEN 2.1 bootstrapper (about 3–4 seconds). The host status changes to:

> `P3 kstuff ready — waiting for User’s Guide to close (back out to Home if it stays open)...`

If User’s Guide stays open after pressing Load HEN, press **Circle or PS → Home**
— the host sends the bootstrapper as soon as the Guide is hidden/closed (with a
20-second fallback if the page cannot be closed). After it is sent the status
changes to:

> `Bootstrapper sent in ... — stay on Home while HEN injects the Toolbox.`

Wait a few seconds on the Home screen — you should see the AniketosHEN 2.1
overlay and the Toolbox menu appear. Staying in User’s Guide while HEN injects
can make SceShellUI restart with a “Something went wrong with the system
software” message; the 2.1 daemon’s ShellUI watchdog re-injects HEN after a
restart (~15 s), so if the Guide does not close automatically, back out to Home
before the fallback timeout. If the overlay/Toolbox is still missing, check
`/api/v1/health` or reload HEN without re-jailbreaking while TCP 9021 is alive.

After HEN is running open **Settings → ★Debug Settings** from Home.

### 7. Optional: browse and run payloads from Inkjet

After the jailbreak succeeds (or immediately when the page loads while already
jailbroken), Inkjet switches to the Kraken **Payload Deck** theme: top header
with the INKJET logo/status and a **Launcher / Payload Deck** toggle, the
Kraken hero banner, and a searchable deck with list/grid views and four tabs:

- **PAYLOADS** — runnable ELF payloads (kstuff P3, AniketosHEN, Payload Manager,
  ShadowMountPlus, Orbit Store service, RecompStore Installer, mount-retro,
  FTP Server, Shell Server, save/file managers). Each card has **Run**, **Save**,
  bookmark, and **Details** actions.
- **PACKAGES** — folder-app releases (ProsperoStore, RetroArch, RecompStore
  app, EglantinePS5, Mariachii, Orbit Store app image), clearly badged
  `FOLDER APP` with no Run button. Inkjet checks `/data/homebrew/` via
  `GET /packages/status` and marks existing installs with a green `INSTALLED`
  badge (`Reinstall` button); **Install** downloads the pinned GitHub release
  ZIP/`.ffpkg`, verifies it, clears the package target, and streams entries to
  the console over `POST /packages/install` with `0777` modes, with a single
  download/install progress bar. **Remove** calls `POST /packages/remove` to
  delete the package from `/data/homebrew/` so ShadowMountPlus stops
  re-registering it on its next scan (if a stale tile remains on Home, delete it
  once or restart HEN). Large archives (RetroArch is ~1.56 GB / ~2.4 GB
  unpacked) can take a few minutes.
  **Updates:** Inkjet checks installed package versions/hashes against the
  live repo catalog whenever it opens and shows available package updates in
  the **UPDATES** tab, with **Update All** or individual per-package updates.
  **Versions / Revert** opens a list of tested prior versions kept on the repo;
  choosing one uninstalls the current package and installs the chosen version.
  Kraken takes responsibility for testing package updates on the test console
  before pushing them; see [**Package updates policy**](#package-updates-policy).
- **SAVED** — verified copies stored on the console in `/data/inkjet/payloads/`
  with **Run** and **Delete** actions (`/payloads/saved*` endpoints).
- **BOOKMARKS** — local browser bookmarks persisted with `localStorage`; the
  list/grid choice is remembered too.

The catalog is served by `host.py` (`/payloads/catalog`). **Run** downloads the
payload if needed, verifies pinned size + SHA-256, and sends the ELF to the
console's elfldr on TCP `9021`; output appears in the deck. Payloads are cached
in `cache/payloads/`, and **Save** uses `artifacts/inkjet-files/` to write to
`/data/inkjet/payloads/`. The **Install Kraken Icon** button in the deck tools
installs a main **Games** section **Kraken Auto Loader** tile (`KRKN00001`,
category 0 + `launchActivity`) that opens
`https://manuals.playstation.net/document/en/ps5/index.html?auto=1`
(auto Jailbreak + HEN while the Kraken host/DNS is running). The button reads
`/icon/status` on load and shows **Kraken Icon Installed ✓** (or **Update
Kraken Icon** if the tile is outdated) when it is already on the console. The pre-exploit
page DOM/heap stays unchanged until jailbreak is detected. This is a
host-proxied launcher; it does not install a signed console-side web server.

Like `mja00`'s open-source
[ps5-payload-portal](https://github.com/mja00/ps5-payload-portal) (GPL-3.0),
the deck is an independent browser payload browser/catalog under Kraken's MIT
license. Optional panel art can be dropped in as
`document/en/ps5/assets/kraken-payload-header.jpg` and
`document/en/ps5/assets/kraken-payload-bg.jpg` (both fall back to
`document/en/ps5/assets/kraken-banner.jpg` when absent). The repo-root
`assets/` copies are release/banner assets and are not what the Guide page
serves. The deck uses the SIL OFL 1.1 **Barlow Condensed Bold** font
(`assets/fonts/BarlowCondensed-Bold.ttf`, license in `assets/fonts/OFL.txt`)
and is loaded only after jailbreak. For legacy redesign reference,
[`docs/inkjet-look-reference.html`](docs/inkjet-look-reference.html) is a
single-file static snapshot of the launcher + previous Payloads panel.

### 8. Make the packages available

On the first setup, upload the two autostart payloads (`shadowmountplus.elf`,
`orbit-store.elf`) and copy the app files as described in
[**How to send packages to the console**](#how-to-send-packages-to-the-console).
Once installed, they persist: on later boots just **Jailbreak → Load HEN** and
ShadowMountPlus/Orbit start automatically; RetroArch is **optional** and only
needed if you want it.

<img src="assets/kraken-wave.svg" alt="" width="100%">

## How to send packages to the console

There are two ways packages reach the PS5: **automatically from `host.py`** for
the exploit-stage files, and **manually through HEN's Web UI** for the optional
autostart payloads/app files.

### Automatic (already handled by `host.py`)

On every **Load HEN**, `host.py` sends:

1. `artifacts/kstuff/kstuff-ng-14.00-notf-fpkgp2-p3.elf` to TCP `9021`
2. `artifacts/aniketoshen-1400/bootstrapper.elf` (AniketosHEN 2.1)

No manual upload is needed for those two. `--no-kstuff` disables the P3 send.

<details>
<summary><strong>Manual via HEN Web UI (one-time setup)</strong></summary>

Open HEN's Web UI from a computer on the same LAN:

```text
http://<PS5-IP>:5055
```

If a PIN is set, enter it. The UI has **Payloads** (install/run/autostart) and
**Files** (browse/upload/unzip to `/data`, including internal storage and USB).
The same operations work through the HEN API on port `5055`.

#### A. Install the autostart payloads

In **Payloads** (or the Payload Manager in HEN Toolbox):

1. Upload `artifacts/shadowmountplus/shadowmountplus.elf` as
   `shadowmountplus.elf`.
   - Enable **Autostart**
   - Set **delay** `3` seconds, priority `999` (tested setup)
2. Upload the Orbit Store release asset `orbit-store.elf` as
   `orbit-store.elf`.
   - Enable **Autostart**
   - Set **delay** `0`, priority `989` (tested setup)
3. If `mount-retro.elf` is present from an older setup, turn its **Autostart
   off** — ShadowMountPlus mounts RetroArch and the other folder/image apps on
   demand. `mount-retro.elf` remains only as a manual fallback.

HEN stores payloads under
`/user/data/AniketosHEN_2.0/payloads` with `.auto_start` files; they persist
across reboots. On the next **Load HEN**, HEN starts them in priority order.

#### B. Copy the app files

Copy these to internal storage using **Files** (upload or USB):

| Destination | Source | Notes |
|---|---|---|
| `/data/homebrew/PPSA99177.ffpkg` | Orbit Store release asset `PPSA99177.ffpkg` (checksum in `artifacts/orbit-store/PPSA99177.ffpkg.sha256`) | Orbit Store native TV app image; `0644`/`0777` |
| `/data/homebrew/PPSA99169/` | optional RetroArch release ZIP | Optional; extract/deploy the `PPSA99169` folder here |
| `/data/homebrew/PPSA98515/` | optional EglantinePS5 release ZIP | Switch 2/1 emulator; extract the `PPSA98515` folder here, `0777` |
| `/data/homebrew/PPSA99021/` | optional Mariachii release ZIP | Switch 2 HLE emulator; extract the `PPSA99021` folder here, `0777` |
| `/data/homebrew/dev.conf` | RetroArch release ZIP root | 35 bytes: `DEV_SERVER=127.0.0.1` / `DEV_PORT=8080` (Lapy) |
| `/data/shadowmount/fakelib/` | `artifacts/orbit-store/global-fakelib/*.sprx` | ampr_emu + pgo_stub + dlc_emu; `0777` |
| `/data/shadowmount/emus/` | `artifacts/orbit-store/global-fakelib/emus/*.sprx` | latest ampr + PlayGo overrides; `0777` |
| `/data/shadowmount/config.ini` | create/copy minimal config below | `app_install_all=1` |

Minimal `/data/shadowmount/config.ini` for a fresh setup (SMP migrates to v2
and backs up the old file):

```ini
debug=1
quiet_mode=1
app_install_all=1
scan_interval_seconds=5
stability_wait_seconds=2
```

**RetroArch permissions matter:** extracted files must be readable/executable
by the launch process. With the patched Orbit Store service, Orbit's **Files →
Unpack** action creates every extracted file/directory `0777`. If you copy the
ZIP/contents with another tool, ensure `PPSA99169` is `0777` recursively
(`chmod -R 777 /data/homebrew/PPSA99169`). Orbit Store's `ffpkg` is an image
mounted by ShadowMountPlus and only needs normal read access.

For Orbit Store downloads, recommended settings are
`downloadConnections=1`, `concurrentDownloads=1`, `downloadRetries=10` to avoid
Vikingfile S3 `SlowDown` 503 bursts.

#### C. Launch after installation

- **First time:** in Payloads, start `orbit-store.elf` and
  `shadowmountplus.elf` (or reload HEN) so their services start now.
- **Later reboots:** **Jailbreak → Load HEN** is enough — ShadowMountPlus and
  Orbit autostart; Orbit Store and RetroArch are registered/available on Home
  and mount on demand when you launch them.
- The Orbit **service** must stay running while using Orbit; the native TV app
  and RetroArch do not open automatically in the foreground.

> **AIO note:** a one-time first-run package installer in `host.py` (with
> RetroArch optional) is planned but not yet enabled; for now the one-time
> manual upload above is the supported installation path.

</details>

## Package updates policy

**Kraken owns package updates.** In-app update prompts/options are disabled in
each package we ship, so a user cannot pull an untested upstream release over
Kraken's 14.00 fixes:

| Package | In-app updates | Who tests/pushes updates | Revert |
|---|---|---|---|
| ProsperoStore | Disabled (self-update check/offer + Settings row removed; Kraken port IDs excluded from catalog updates) | Kraken tests on the test console, then publishes here | Inkjet **Versions / Revert** list |
| RetroArch | Disabled (Online Updater / core / legacy thumbnail updater hidden in seed config) | Kraken | Inkjet **Versions / Revert** list |
| RecompStore | Disabled (store self-update offer forced off; `Settings > Check for Updates` only refreshes apps/catalog) | Kraken | Inkjet **Versions / Revert** list |
| EglantinePS5 | Disabled (`UpdateNotice::Start` no-op) | Kraken | Inkjet **Versions / Revert** list |
| Orbit Store | Disabled (service/TV-app update availability forced false; PS5 announcement feed) | Kraken | Inkjet **Versions / Revert** list |
| Mariachii | None (no self-updater) | Kraken | Inkjet **Versions / Revert** list |

- The **test console keeps the original packages** so upstream update prompts
  remain visible there; those updates are tested before Kraken publishes them.
- Published package entries carry `content_version` and a `previous_versions`
  list in `payloads/catalog.json`. When a tested update is pushed, the old
  versioned release asset stays in the repo/release and moves into
  `previous_versions`; catalog hashes/sizes are updated for the new latest.
  Orbit Store’s initial 1.9.7 assets are still unversioned (`orbit-store.elf`,
  `PPSA99177.ffpkg`): before publishing a newer Orbit build, copy/upload them
  under versioned asset names and move them into `previous_versions` instead of
  overwriting the 1.9.7 files.
- Inkjet checks package updates whenever it opens (live `main` catalog with
  local fallback), shows available updates in **UPDATES**, supports **Update
  All** or individual updates, and **Versions / Revert** pops up the list of
  kept versions; selecting one uninstalls the current package and installs the
  chosen repo version.
- Staged Kraken packages, originals and re-enable notes live in the FORGE
  workspace directory `Research/PS5-Kraken-Packages/`.

## PACKAGES in this Kraken build

Each package below lists what we changed to make it work on this stack, what
was verified, and where to find full fingerprints/notes. All validation is on
retail **PS5 14.00** unless stated otherwise.

<details>
<summary><strong>Inkjet / Kraken launcher</strong></summary>

- **What it is:** the Web Launcher served by `host.py`/`Tester/server.py`; runs
  `probe757` on 14.00 or `probe1410` on 14.10, then hands off HEN over TCP 9021.
- **What we did to make it work:**
  - reworked `probe757` for 14.00 with donor coverage up to 576 × 16 KiB pages,
    cross-donor active cap16k target selection, smart appcache fd detection and
    fast cleanup/early exit on tail misses;
  - added multi-target fd-table injection/restore and clearer failure reasons;
  - detects an existing jailbreak (`9021`) and HEN health (`5055`, `/health`,
    `9048`), so Load HEN / Reload HEN works without rerunning the exploit;
  - waits for User’s Guide to close/hide before injecting HEN to avoid the
    ShellUI-restart path;
  - `host.py` automatically sends the P3 kstuff ELF before the bootstrapper;
  - fixed stale host `hen_status=live` after a console power cycle so the
    launcher page no longer shows "Jailbreak active / Reload HEN" with all
    ports closed (page now says "Ready — press Jailbreak"; after a new probe,
    "Jailbreak already active — press Load HEN").
- **Verified:** retail 14.00 tail hits completed the full chain (`CODEEXEC=1`,
  `VERDICT 82`/`84`, `POC_DONE`), fresh boot → Jailbreak → Load HEN reached
  healthy HEN; 14.10 uses the existing `probe1410` path and is not covered by
  the 14.00 package validation.
- **Details:** [Why retries happen](#retries-are-normal-known-tail-miss-limitation),
  [How it works](#how-it-works-short-version), and `document/en/ps5/src/**`.

</details>

<details>
<summary><strong>AniketosHEN 2.1 (PS5 14.00 port)</strong></summary>

- **What it is:** source-rebuilt **AniketosHEN 2.1** `util`, `daemon`, ShellUI
  Toolbox and Home overlay from upstream commit
  `e33328e7b67ea15b481fcc26673cc724ef4a7c54` (`Andrew-dll/AniketosHEN_2.0`).
- **What we did to make it work on 14.00:**
  - accept a live external kstuff process when the no-TF mprotect probe is
    false, and honour a user `kstuff.elf` override on firmware newer than 13.60;
  - bounded no-TF wait;
  - sync writes, detach `/update` gracefully, restore `/system` and
    `/system_ex` read-only after writing HEN assets, and fsync parent folders;
  - move HEN scratch files (`fps_sample`, `sandbox_mounts.txt`,
    `shellui_gchandles.txt`) from the tiny 16-block `/system_tmp` tmpfs to
    persistent `/user/data/AniketosHEN_2.0`, leaving blocks for
    `/system_tmp/shadowmount.sock`;
  - add a daemon **ShellUI watchdog** that re-injects the Toolbox if ShellUI
    restarts;
  - Payload Manager counts a running no-TF kstuff process as kstuff running.
- **Verified:** cold boot → Jailbreak → Load HEN reached ports 5055/9048 and
  `/api/v1/health` `shellui:true`; x5guard diagnostics reported 45/45
  components healthy; forced ShellUI restart recovered via the watchdog (~15 s);
  payload autostart, RetroArch launch/close/relaunch and ShadowMountPlus
  cold-boot autostart worked. 14.10 remains untested for this 2.1 port.
- **Hashes/files:** `bootstrapper.elf` 43,385,608 B SHA-256
  `9649e776996b52f683e9529be6c2aadd2813a4659d31de5ad98b6b33867604ea`;
  `bootstrapper.elf.lzma` 7,706,731 B SHA-256
  `8ab044db0a5e0070859c6f6ffeac5622d914f8d57ecff4a283a0d0718f6535a9`.
  Full patch and notes: [`artifacts/aniketoshen-1400/README.md`](artifacts/aniketoshen-1400/README.md).

</details>

<details>
<summary><strong>kstuff-ng no-TF P3 (14.x)</strong></summary>

- **What it is:** experimental no-TF **kstuff-ng P3** payload
  `artifacts/kstuff/kstuff-ng-14.00-notf-fpkgp2-p3.elf` (`2,073,600` B,
  SHA-256 `86ef057dfb1bbd787b0c8e8e9d388bb48a9a5ed6f142172c64031a5ba8cdd0d5`).
  Built from `mja00/kstuff-ng` `feat/14.00-no-tf` commit `8823d230` with P2
  FPKG + P3 FSELF/P3-noXO hooks, `secflags_compat.c` shim,
  `-fuse-ld=lld --image-base=0`, and our local no-TF `SYS_mprotect`
  `vm_map` `max_protection` widening hook.
- **What we did to make it work:**
  - preserved the P3 fake-SELF/FSELF hooks from the earlier P3 build;
  - added the no-TF `SYS_mprotect` hook so RetroArch can map libretro core
    segments RW→RX (`EACCES` errno 13 fixed);
  - `host.py` sends the P3 ELF raw to TCP `9021` before the HEN bootstrapper on
    Load HEN (`--no-kstuff` disables; Tester/manual flows can still send it
    after Jailbreak).
- **Verified:** retail 14.00 prints `Welcome To Kstuff NG 1.05` / firmware
  14.00, patches `SceShellUI`, reports FPKG patch installed and keeps P3 hooks;
  NES `fceumm`, SNES `snes9x`, GB/GBA `mgba`, Genesis `genesis_plus_gx`, NDS
  `melondsds` + `desmume` and N64 `mupen64plus_next` loaded and rendered frames.
  Earlier P3 fake-SELF evidence launched `HomebrewTest2vo3.pkg` to a running app.
- **Caveats:** still no-TF (no full hardware-DR/crypto hook parity; crypt hooks
  off; HEN ShellUI/Toolbox can be offline on some boots — reload HEN/use Tester
  if needed); **14.10 package launch/fake-SELF is still untested**.
- **Full details/licence/patch:** [`artifacts/kstuff/README.md`](artifacts/kstuff/README.md)
  and [`VERIFICATION.md`](artifacts/kstuff/VERIFICATION.md). Historical P2
  (`kstuff-ng-14.10-notf-fpkgp2.elf`, SHA-256
  `08a2591cfd2608186508646c9c4d0b3a38d36d8554cb71a3e0887d2cced42e04`) is kept
  for reference.

</details>

<details>
<summary><strong>ShadowMountPlus 1.7beta13 (PS5 14.00 retail fallback)</strong></summary>

- **What it is:** `artifacts/shadowmountplus/shadowmountplus.elf`
  (`3,610,368` B, SHA-256
  `c86272e42c3a8f1e4f2017bd17fea3b6dc7c446e856afb3a4e4a76d31924f9cd`), locally
  built from upstream 1.7beta13 (`drakmor/ShadowMountPlus`, commit `0de93f6`,
  including 14.00–14.42 ShellCore offsets commit `575794f`).
- **What we did to make it work:**
  - upstream 1.7beta13 reports `no offsets for kit=TestKit firmware=0x14000039`
    on our retail 14.00 (legacy kit queries report TestKit with no TestKit
    profile); our patch
    [`shadowmountplus-14.00-retail-fallback.patch`](artifacts/shadowmountplus/shadowmountplus-14.00-retail-fallback.patch)
    falls back to the matching **retail** profile (verified matching live
    SceShellCore offsets);
  - paired with the AniketosHEN 2.1 `/system_tmp` fix so
    `/system_tmp/shadowmount.sock` can bind; both are required together;
  - keeps `app_install_all=1` for folder registrations, global fakelib and
    emulator overrides enabled by default.
- **Verified:** cold boot Jailbreak → Load HEN → SMP autostart logs
  `resolved kit=Retail fw=14.00`, `hooks installed ... launch=1 sandbox=1
  install=1`; RetroArch (`PPSA99169`) launch/close/relaunch succeeded without
  `mount-retro.elf`; Orbit Store image `PPSA99177.ffpkg` mounted via LVD/UFS,
  rendered UI, and unmounted cleanly; folder downloads Alisa/Ascendshaft/
  Everlune registered and launched. 14.10 untested.
- **Notes:** keep `mount-retro.elf` autostart **off** (it remains a manual
  fallback). Full install/hashes:
  [`artifacts/shadowmountplus/README.md`](artifacts/shadowmountplus/README.md).

</details>

<details>
<summary><strong>Orbit Store 1.9.7 (PS5 14.00 service patch + app image)</strong></summary>

- **What it is:** Orbit Store 1.9.7 service (`orbit-store.elf`) and native TV
  app image `PPSA99177.ffpkg` (218,824,704 B, SHA-256
  `9fdc9a02d4ff038a8ac3256fc9af696963c4260d274bd2960971a0852fc195f7`,
  upstream native app 1.13.7). Patched service ELF SHA-256
  `912faac0dbefb7276798bcb19cf76156cf669e6cb113e4b49d3c32d977d96580`.
- **What we did to make it work:**
  - added a **PS5 14.00 branch** to the embedded Payload SDK runtime
    `__kernel_init` (previously accepted firmware only up to `0x13600000` and
    died with `SIGILL` before `main()`); the 13.60 error branch is redirected
    to a stub at VA `0x6f2a00` that installs the published 14.00 kernel offsets;
  - patched Orbit's extractor/copy creation modes from `0755`/`0644` to
    **`0777`** so downloaded folder games launch instead of failing with
    `CE-107750-0` (10 sites in `extract.c`/`files.c`); HEN payloads already run
    with umask `0000`, so no early `umask(0)` is added — the early-umask variant
    hung Orbit before `main()`;
  - supplied shared global fakelib dependencies (below) so Orbit-extracted
    games don't crash on the system AMPR stub;
  - redirected Orbit announcements to Kraken's `orbit.json`, replacing
    "Orbit is now on PS4!" with **"Orbit is now on PS5!"**;
  - disabled in-app Orbit service/TV-app update offers (`available=false`)
    so update controls are hidden until Kraken republishes a tested build;
  - deployed `orbit-store.elf` as HEN autostart payload and
    `PPSA99177.ffpkg` under `/data/homebrew`.
- **Verified:** service reaches TCP `34177` (`/api/v1/system` 200, version
  1.9.7, firmware 14.00); `PPSA99177` image mounted via SMP and rendered Orbit
  UI; extraction test produced `0777` for all files/dirs; Alisa (`PPSA14735`),
  Ascendshaft (`PPSA12408`) and Everlune (`PPSA20274`) downloaded, extracted,
  registered and launched. Download settings `downloadConnections=1`,
  `concurrentDownloads=1`, `downloadRetries=10` avoid Vikingfile S3 `SlowDown`
  503 bursts.
- **Known PS5 browser quirk:** when the native TV app opens the Vikingfile
  download page in the PS5 system browser dialog, the PS5 may automatically
  show its own **“Can’t use this feature”** toast even without input. It is a
  PS5 WebBrowserDialog toast, not an Orbit failure — leave the page open and
  wait; Orbit still captures the link and adds the download. AkiraBox queued
  without the toast; a Vikingfile sign-in/pass can also let Orbit resolve
  direct links and skip the page.
- **Full patch/hashes/install/evidence:**
  [`artifacts/orbit-store/README.md`](artifacts/orbit-store/README.md).

</details>

<details>
<summary><strong>Global fakelib (ampr_emu / pgo_stub / dlc_emu)</strong></summary>

- **What it is:** shared ShadowMountPlus fakelib mounted for games that lack
  their own, plus latest emulator overrides for games carrying older copies:
  - `/data/shadowmount/fakelib/`: `libSceAmpr.sprx` (ampr_emu 0.4.2.1,
    423,350 B SHA-256 `69e6c4d5…`), `libScePlayGo.sprx` (pgo_stub 0.6,
    18,150 B SHA-256 `f5fdb0ed…`), `libSceAppContent.sprx` (dlc_emu 0.3 nolog,
    32,982 B SHA-256 `53e485e2…`), `libSceGameUpdate.sprx` (9,126 B SHA-256
    `1e31ddbe…`) and `libSceNpEntitlementAccess.sprx` (43,286 B SHA-256
    `3f1826f2…`);
  - `/data/shadowmount/emus/`: latest `libSceAmpr.sprx` and
    `libScePlayGo.sprx` so SMP (`update_emulators=1`) overrides older bundled
    emulator copies.
- **What we did to make it work:** installed all files `0777`; enabled SMP's
  `global_fakelib=1` / `/data/shadowmount/fakelib` and
  `update_emulators=1` / `/data/shadowmount/emus` defaults; copied exact
  release builds into [`artifacts/orbit-store/global-fakelib/`](artifacts/orbit-store/global-fakelib/README.md).
- **Verified:** Ascendshaft (`PPSA12408`, Unity) previously died with
  `CE-108264-1` / `0xa0020318`; after global fakelib logs
  `[FAKELIB] global mounted for PPSA12408`, it launched and closed cleanly.
  Everlune (`PPSA20274`) launched (`pid=148`), ran ~39 s and closed cleanly;
  Alisa (`PPSA14735`) used its own bundled fakelib successfully.
- **Limitations:** game-specific backport libs (`libSceAgc`, `AgcDriver`,
  `Psml`, `Acm`, etc.) still come from the title's release/backport fakelib;
  `fakelib2` is exclusive and ignores global fakelib. Full notes:
  [`global-fakelib/README.md`](artifacts/orbit-store/global-fakelib/README.md).

</details>

<details>
<summary><strong>RetroArch PS5 v4.7.0-beta-4 (optional)</strong></summary>

- **What it is:** **optional** folder build; release asset
  [`PS5_RetroArch-v4.7.0-beta-4-14.00-libcfix.zip`](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v2.0.0/PS5_RetroArch-v4.7.0-beta-4-14.00-libcfix.zip)
  (`1,560,043,458` B, SHA-256
  `3ca290cfcf4a0344cafe525b2b489a427ad2c84b3fe99312734543855e24b1c9`).
- **What we did to make it work:**
  - `libc.prx` canonical-NID SysV hash repair (`e6ff45d1…` → `f8ef6543…`),
    all 2,566 exports/102 imports resolved; `eboot.bin` and all other files are
    upstream unchanged;
  - added `config/frontend.cfg` (`frontend_start = "retroarch"`) and
    `/data/homebrew/dev.conf` for Lapy;
  - hid RetroArch's Online Updater/core updater in the seed `retroarch.cfg`
    (`menu_show_online_updater`, `menu_show_core_updater`,
    `menu_show_legacy_thumbnail_updater` = `"false"`) so updates flow through
    the Payload Deck;
  - paired with the P3 `SYS_mprotect` widening hook so libretro cores load;
    ShadowMountPlus mounts `/data/homebrew/PPSA99169` on demand — no manual
    `mount-retro.elf` needed (`mount-retro.elf` remains a fallback);
  - deploy `PPSA99169/` + `dev.conf` under `/data/homebrew` with `0777` access.
- **Verified:** Vulkan/RADV XMB at 3840x2160, ~119–125 fps, WebUI on `:6769`,
  Lapy elevation complete; NES/SNES/GB/GBA/Genesis/NDS/N64 cores loaded and
  rendered frames (game-mode `--max-frames` tests, not manual pad play).
- **Caveats:** no games/BIOS/keys bundled; **14.10 untested**; fPKG repacks are
  not the working path yet (use the folder build). Full install/provenance/
  licences: [`artifacts/retroarch/README.md`](artifacts/retroarch/README.md).

</details>

<details>
<summary><strong>PS5 Payload Manager v0.6.6 (optional)</strong></summary>

- **What it is:** **optional** standalone web dashboard for managing, importing,
  and autoloading payload ELFs, served on TCP `8084`
  (`http://<PS5-IP>:8084/`). Unmodified upstream release ELF:
  `artifacts/payload-manager/pldmgr_v0.6.6.elf` (`2,845,144` B, SHA-256
  `43817f3d8bc7ab7fde0d38b042b16bd5593999ffca00cbcceef0d9efde087e43`,
  GPL-3.0). Upstream `itsPLK/ps5-payload-manager` `v0.6.6`, commit
  `f4f014e8a6b7cd33cdf552e38c4e236ebde27a3d`.
- **How to load:** send the ELF raw to TCP `9021` on a jailbroken console (HEN
  not required to start it), or install it through a HEN payload/autoload list.
  It installs the optional `PLDM00001` Home launcher tile and can open the PS5
  browser to the dashboard; `/shutdown` stops the HTTP daemon.
- **Verified:** retail 14.00 standalone on a probe-only `elfldr` boot: started
  `v0.6.6`, migrated `/data/pldmgr` layout, initialized services, installed
  `PLDM00001`, served the 1,095,507-byte UI on `:8084`, answered version/config/
  payload/process/repository APIs, and fetched the live official
  `ps5-payloads-mirror` repository catalog (`ps5upload`, `ps5-dump-forge`, etc.).
  Console stayed alive and `elfldr` TCP `9021` remained open. Also verified
  coexisting with live AniketosHEN 2.1 and installing/launching `ftpsrv` from the
  official repository (`repo/ftpsrv@e8cce5d1`, TCP `2121`).
- **Caveats:** **14.10 untested**; loading pldmgr as a HEN payload/autostart
  entry not captured; its cloud repository provides **payloads**; for a full
  homebrew app catalog, see ProsperoStore / RecompStore. Full details/evidence:
  [`artifacts/payload-manager/README.md`](artifacts/payload-manager/README.md)
  and [`VERIFICATION.md`](artifacts/payload-manager/VERIFICATION.md).

</details>

<details>
<summary><strong>ProsperoStore v1.000.123 (optional app store)</strong></summary>

- **What it is:** optional native PS5 app store (`PPSA99000`) for the
  community catalog at prosperostore.net (300+ homebrew apps/games/tools/
  emulators); the all-homebrew counterpart to Orbit Store.
- **What we did to make it work:**
  - replaced `PPSA99000/sce_module/libc.prx` (`e6ff45d1…`) with Kraken's
    canonical-NID fixed libc (`f8ef6543…`);
  - rebuilt `PPSA99000/eboot.bin` from upstream `10eeb0d` with the Kraken
    update lock: no in-app ProsperoStore self-update check/offer, no
    "Check for a newer ProsperoStore" settings row, and no catalog update
    offers for the Kraken-ported title IDs (`PPSA99000`, `PPSA92000`,
    `PPSA99169`, `PPSA98515`, `PPSA99021`, `PPSA99177`);
  - deployed `/data/homebrew/PPSA99000` with `0777` modes and registered via
    ShadowMountPlus 1.7beta13;
  - documented required AniketosHEN app-jailbreak allowlist: add `PPSA99000`
    (and `PPSA92000`) to `[app_jailbreak] exact_title_ids` in
    `/data/AniketosHEN_2.0/config.ini`; without it, ShadowMountPlus sandbox
    `/data` denies `opendir`, and ProsperoStore hangs before its first frame
    waiting for elevation (debug trace captured).
- **Release asset:** [`PPSA99000-01.000.123-14.00-libcfix.zip`](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v2.0.0/PPSA99000-01.000.123-14.00-libcfix.zip)
  (`32,494,604` B, SHA-256
  `d55a21617d5bdddabf048e55375736c1c3a0eaeac1dd44502850d019d5f5e6e5`;
  checksum file in `artifacts/prospero-store/`).
- **Verified:** retail 14.00 from Home tile: 315-app signed catalog online and
  icons loaded; installed ChihiroStation (`PPSA98662`, 27 MB) and launched it
  from Home to its first-run setup at ~119–125 fps; console/HEN stayed healthy.
  Elevation via HEN confirmed (`status 0 via hen after 1258 ms`, uid 0,
  `/data` listed). 14.10, worker fast path for very large apps, updates/
  uninstall and image apps untested. Details:
  [`artifacts/prospero-store/README.md`](artifacts/prospero-store/README.md)
  and [`VERIFICATION.md`](artifacts/prospero-store/VERIFICATION.md).

</details>

<details>
<summary><strong>RecompStore v4.0.0 (optional app store)</strong></summary>

- **What it is:** optional native PS5 app store (`PPSA92000`) for recompiled
  game ports, emulators, apps and tools (recompstore.com).
- **What we did to make it work:**
  - replaced `PPSA92000/sce_module/libc.prx` (`e6ff45d1…`) with fixed libc
    (`f8ef6543…`);
  - rebuilt its four payloads (`recompstore-launcher.elf`,
    `recompstore-copier.elf`, `recompstore-receiver.elf`,
    `RecompStore-Installer.elf`) from v4.0.0 source with upstream
    ps5-payload-sdk: upstream release payloads built with Mihawk's SDK fork
    exited immediately on 14.00 under the 9021 loader (no logs/status),
    making Open/copier fail; rebuilt launcher starts, writes status and opens
    an app via system launch;
  - appended `PPSA99000,PPSA92000` to the HEN app-jailbreak allowlist and
    deployed `/data/homebrew/PPSA92000` with `0777` modes;
  - patched `PPSA92000/eboot.bin` with the Kraken update lock so the store's
    own release check always yields no self-update offer; rebuilt the full
    `RecompStore-Installer-14.00.elf` with the update-locked ZIP embedded;
    `Settings > Check for Updates` still refreshes apps/catalog.
- **Release assets:**
  [`PPSA92000-04.000.000-14.00-libcfix-payloads.zip`](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v2.0.0/PPSA92000-04.000.000-14.00-libcfix-payloads.zip)
  (`25,740,203` B, SHA-256 `5be13f974e0c1fe8461828a545627b181cd480fd148c3d97444dc6f6451a7a0b`),
  [`RecompStore-Installer-14.00.elf`](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v2.0.0/RecompStore-Installer-14.00.elf)
  (`26,796,232` B, SHA-256 `f02bd11fe1df7ce0954c082bc4657167369c2500f044d172d268081c109759d6`),
  and individual rebuilt payloads under `artifacts/recomp-store/payloads/`.
  Checksum files are in `artifacts/recomp-store/`.
- **Verified:** launched to first-run checks all green; catalog browsed;
  installed Prospero Themes (`PPSA90210`, 9.3 MB) and PKG Folderizer
  (`PPSA99180`, 60 MB, 209 files) via rebuilt copier fast path (started
  0.5 s, finished 4.3 s); normal in-store Open closed the store and rebuilt
  launcher opened `PPSA90210` (`opened ... 0x00006018`); SMP registered all.
  **Pending:** rebuilt receiver/full-installer runtime tests and 14.10.
  Details: [`artifacts/recomp-store/README.md`](artifacts/recomp-store/README.md)
  and [`VERIFICATION.md`](artifacts/recomp-store/VERIFICATION.md).

</details>

<details>
<summary><strong>EglantinePS5 v1.000.004 (optional Switch 2/1 emulator)</strong></summary>

- **What it is:** unofficial PS5 port of Eglantine/Eden (`PPSA98515`),
  Switch 2/1-capable emulator (`EglantinePS5-v1.000.004-14.00-libcfix.zip`,
  `119,987,492` B, SHA-256 `146b30f1…`; GPL-3.0-or-later). Unencrypted `.nup`
  files and extracted folders run without keys/firmware; encrypted `.nsp`/`.xci`
  need your own keys and extracted firmware NCAs. No games/keys/firmware are
  bundled.
- **What we did to make it work:**
  - replaced `PPSA98515/sce_module/libc.prx` (`e6ff45d1…`) with Kraken's
    canonical-NID fixed libc (`f8ef6543…`);
  - patched `PPSA98515/eboot.bin` (`UpdateNotice::Start` → immediate `ret`)
    to disable the in-app update check/offer; ZIP entries are stored `0777`;
  - deployed `/data/homebrew/PPSA98515` with `0777` modes, added `PPSA98515`
    to the AniketosHEN `[app_jailbreak] exact_title_ids` allowlist, and used
    ShadowMountPlus 1.7beta13 + TCP `9021` loader.
- **Release asset:** [`EglantinePS5-v1.000.004-14.00-libcfix.zip`](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v2.0.0/EglantinePS5-v1.000.004-14.00-libcfix.zip)
  (checksum in `artifacts/eglantineps5/`).
- **Verified:** retail 14.00 launch with `elevation=existing` and
  `game loaded (status 0)`; the user's **Zelda: Ocarina of Time** `v131072`
  `.nup` booted to title/intro (~60 FPS title, ~35–40 FPS intro) and
  **Metroid Dread** `.xci` booted to Samus Files/intro at 60 FPS. 14.10 and
  general compatibility are untested. Details:
  [`artifacts/eglantineps5/README.md`](artifacts/eglantineps5/README.md) and
  [`VERIFICATION.md`](artifacts/eglantineps5/VERIFICATION.md).

</details>

<details>
<summary><strong>Mariachii 01.000.004 (optional Switch 2 HLE emulator)</strong></summary>

- **What it is:** independent Switch 2 emulator for PS5/PS5 Pro (`PPSA99021`),
  HLE with no guest firmware/decryption keys
  (`Mariachii-01.000.004-14.00-libcfix.zip`, `114,194,394` B, SHA-256
  `a0affbe4…`; GPL-3.0-only). Runs supported unencrypted `.nup` and `.nro`
  files; games go in `/data/mariachii/roms/` (or USB `mariachii/roms/`).
- **What we did to make it work:**
  - replaced `PPSA99021/sce_module/libc.prx` (`e6ff45d1…`) with the same fixed
    libc (`f8ef6543…`); Mariachii has no in-app self-updater, so no eboot
    update-lock patch was needed; all other files are upstream and ZIP entries
    are stored `0777`;
  - added `PPSA99021` to the HEN app-jailbreak allowlist and documented the
    `/data/homebrew/PPSA99021` + `/data/mariachii/` setup.
- **Release asset:** [`Mariachii-01.000.004-14.00-libcfix.zip`](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v2.0.0/Mariachii-01.000.004-14.00-libcfix.zip)
  (checksum in `artifacts/mariachii/`).
- **Status:** libc-fixed package and allowlist prepared with the same 14.00 fix
  as EglantinePS5; this build was **not separately runtime-tested** in the
  captured 2026-12-23 14.00 evidence run (EglantinePS5 covered the Zelda/Dread
  boots). 14.10 untested. Details:
  [`artifacts/mariachii/README.md`](artifacts/mariachii/README.md) and
  [`VERIFICATION.md`](artifacts/mariachii/VERIFICATION.md).

</details>

<img src="assets/kraken-wave.svg" alt="" width="100%">

## Retries are normal (known tail-miss limitation)

The exploit has a probabilistic first stage — the **fd-table tail reclaim**.
It does **not** succeed every time, and a first-try hit is not guaranteed.
When the first candidate tail page misses, `probe757` tries other candidate
tail pages found in the same run (currently up to 3) before giving up. The
older **table-B second-retirement** retry is currently disabled because
`RLIMIT_NOFILE` prevents the next table from retiring on 14.00. Retries can
still be needed.

If Jailbreak fails (Inkjet says `Jailbreak failed (...)`, or the host log shows
`leak=none` / `ready=0` / a tail miss):

1. Close User's Guide (`Circle`).
2. Open User's Guide again.
3. Press **Jailbreak** again.

Each fresh User's Guide process gets a clean attempt. It may take **2, 3, or
more tries**; if it misses many times in a row, reboot the PS5 and try again.
This is unrelated to **Load HEN** — once Jailbreak succeeds, Load HEN is
separate and does not need the exploit rerun while TCP 9021 is alive.

## F.A.Q.

<details>
<summary><strong>Why does Jailbreak fail immediately after I have tried a few times? (<code>submitR2=-1</code> / <code>errno 35</code>)</strong></summary>

After several `Jailbreak` attempts on the **same PS5 boot**, repeatedly closing
and reopening User’s Guide can leave the GPU/GC submission path in an
`EAGAIN` state. In the host log this shows up as the R1 GPU submit failing
(`submitR2=-1`, `errno=35`, `pat=0` / no GPU readback), even though the page and
exploit still launch.

This is **not the same as a normal tail miss**:

- **Normal tail miss** (`Jailbreak failed`, `leak=none`, `ready=0`): closing and
  reopening User’s Guide gives a fresh attempt and often succeeds.
- **Repeated-reload GC `EAGAIN`**: reopening User’s Guide and restarting
  `host.py` do **not** clear it, because the console has not rebooted. Do a
  normal **PS menu power-off → power-on**, then open User’s Guide and press
  **Jailbreak** again.

If you have already tried several times on one boot, or the host log shows
`submitR2=-1` / `errno=35`, power-cycle the PS5 instead of retrying further on
that boot. Remember HEN is per-boot, so after rebooting repeat from step 4.

</details>

## Troubleshooting

| Problem | Fix |
|---|---|
| User's Guide page does not load | Check the PS5 DNS is exactly your PC IP; check PC firewall allows UDP 53 + TCP 443; confirm `host.py` is still running |
| Certificate warning | Accept/continue the self-signed certificate. It is bundled in `certs/localhost.pem` |
| `Jailbreak failed` / tail miss | **Normal known limitation.** Close and reopen User's Guide, then press **Jailbreak** again. It may take several attempts. If the host log shows `submitR2=-1` / `errno=35`, or you have retried several times on one boot, do a normal PS power-cycle — see [F.A.Q.](#faq) |
| PS5 shows “There is not enough free system memory” on the experimental Galberik path | Press **OK** and let User’s Guide reload; the retry can complete normally. If it repeats, close/reopen User’s Guide and retry after a normal power-cycle |
| `Load HEN` does not work | Press **Load HEN**; Inkjet asks User’s Guide to close itself and the host waits for it to close/hide before sending the bootstrapper. If the Guide stays open, back out to Home (the host’s fallback waits 20 s). Check the host terminal for `AUTO-HEN` lines and make sure `artifacts/aniketoshen-1400/bootstrapper.elf` exists. If ShellUI restarted, wait ~15 s for the watchdog to re-inject HEN, or reload HEN while TCP 9021 is alive |
| HEN overlay/Toolbox missing | Back out of User’s Guide to Home and wait ~10–15 s — the daemon injects Toolbox when no app is running, and the 2.1 watchdog re-injects after a ShellUI restart. Check ports 9021/5055/9048 and `/api/v1/health` (`shellui:true`); HEN can be reloaded while 9021 is alive |
| Orbit Store says “Orbit didn’t start” / no service | Ensure the patched Orbit Store release asset `orbit-store.elf` is the installed HEN payload and running; test `http://<PS5-IP>:34177/api/v1/system`. The image `PPSA99177.ffpkg` must be in `/data/homebrew` or a scanned storage |
| Orbit browser page shows “Can’t use this feature” | Automatic PS5 system browser toast on the Vikingfile provider page; not an Orbit failure. Leave the page open and wait — Orbit still captures the download link. AkiraBox did not show it |
| Orbit download fails with “provider temporarily unavailable” | Vikingfile S3 rate limit (`SlowDown` HTTP 503). Use `downloadConnections=1`, `concurrentDownloads=1`, `downloadRetries=10` and resume/retry; check host network too |
| RetroArch core loading fails with `EACCES`/errno 13 | Make sure the **P3 kstuff** artifact is the current one (`86ef057d…`) with the no-TF `SYS_mprotect` hook and is actually loaded on this boot; reload HEN |
| Extracted game fails `CE-107750-0` | Extraction modes were not `0777`. Use patched Orbit service `912faac0…` or `chmod -R 777` the game folder; check under `/data/homebrew` |
| Unity game crashes with `CE-108264-1` / `0xa0020318` | Check `/data/shadowmount/fakelib` and `/data/shadowmount/emus` contain the global fakelib files (`0777`) and SMP is the patched 14.00 build; retry launch |
| Safe Mode after power-cycle / only Reset available | **Known risk — the reinstall deletes all user data, but the console is not dead.** Follow [PS5 14.00 crash recovery](docs/RECOVERY.md): download the official **14.00 Recovery PUP**, put it at `PS5/UPDATE/PS5UPDATE.PUP` on a FAT32/exFAT USB drive, boot Safe Mode, and select **Reset PS5 (Reinstall System Software)**. The console returns to clean stock 14.00. Try Sony’s non-destructive recovery first if options are available (Clear Cache, Rebuild Database, Repair Console Storage); capture any error code/photo and report it in an issue |
| Another app cannot reach the internet | Restore PS5 DNS to **Automatic** after HEN is loaded |
| Unsupported firmware | Only **14.00** and **14.10** are supported; the tested package stack is **14.00** |

<img src="assets/kraken-wave.svg" alt="" width="100%">

## Experimental testing: PS5 14.10+ (Galberik 2.0)

**Experimental opt-in — Legacy Galberik 1.0 is the default validated chain for PS5 14.00.**

The **Legacy Galberik 1.0** calibrated chain is the default for 14.00/14.10 and has been verified end-to-end on retail 14.00 (jailbreak → probe757 → kernel R/W → ELF loader → HEN). **Galberik Userland 2.0** is an experimental alternative engine (`?engine=galberik`, or the default on the `testing` branch) using the same Inkjet page, Kraken kernel probe/payload loader, and HEN handoff. Its 14.00 GC/OOM issue is fixed (`FinalizationRegistry`-gated GC pressure, chunked 8-bit string building, and release of temporary font/marker allocations) and has been verified end-to-end on retail 14.00; 14.10+ profiles still need calibration data from real consoles.

> On the full Inkjet page, the first attempt can occasionally show the PS5 dialog **“There is not enough free system memory.”** Press **OK** and let User's Guide reload; the retry can complete normally.

If you have a PS5 on **14.10 or newer** and want to help:

1. Download the **[PS5 14.10+ testing package](https://github.com/MotoSquid/PS5-Kraken-Jailbreak/releases/download/v2.0.0/kraken-14.10-tester-package.zip)** from the **v2.0.0 Tester release** (also in [`Tester/experimental-14.10/`](Tester/experimental-14.10/)) and read its [testing instructions](Tester/experimental-14.10/README.md).
2. Unzip it and double-click the one-click launcher for your OS (`Kraken-Test-Setup-Windows.bat`, `Kraken-Test-Setup-macOS.command`, or `Kraken-Test-Setup-Linux.sh`). It auto-detects your PC LAN IP, sets up DNS/HTTPS, and relays calibration telemetry to the Kraken collector.
3. Set the PS5 Manual DNS to the IP printed by the launcher, open **User's Guide**, and keep the page open. This minimal test page shows a large **YES — KRAKEN 2.0 WORKED!** or **NO — <reason>**; no HEN is loaded.
4. On success the PS5 also displays **Welcome to Kraken 2.0!** as a debug notification. Report the result in an issue. 14.10 uses the existing `probe1410`; newer profiles run best-effort and report where they stop. Calibration telemetry is automatically relayed to the Kraken experimental collector so tester firmware/stage results can be compiled for offset calibration.

> The experimental host uses the same self-signed certificate flow as the normal
> host. Only calibration telemetry is sent — no PSN credentials, account data,
> Wi-Fi passwords, or personal files. The default legacy calibrated chain
> (Legacy Galberik 1.0) remains available at all times.

## Tester server (remote / public use)

For remote testers where the PS5 cannot reach your PC directly, use
[`Tester/server.py`](Tester/server.py). It serves DNS, HTTPS page and HTTP
bootstrapper pull from one public server; see
[`Tester/README.md`](Tester/README.md).

## How it works (short version)

<details>
<summary>Show flow and technical details</summary>

```text
User's Guide WebView
  └─ Inkjet page
       ├─ Jailbreak → probe757 (14.00) / probe1410 (14.10)
       │                → kernel R/W, Debug Settings, elfldr TCP :9021
       └─ Load HEN → kstuff-ng P3 ELF → TCP 9021
                       → AniketosHEN 2.1 bootstrapper
                           → HEN util + daemon + Toolbox + Home overlay
                           → autostart ShadowMountPlus + Orbit Store service
```

- The WebKit `CSSFontFace` use-after-free gives arbitrary userland read and a
  native ROP chain.
- The stale-GPU-PTE path gives kernel read/write, patches Debug Settings, unlocks
  `jitshm`, and executes a real ELF64 loader.
- `probe757`/`probe1410` leave stock `elfldr-v0.28` listening on TCP 9021.
- `Load HEN` sends P3 kstuff over TCP 9021 (HEN payload umask is `0000`, which
  Orbit extraction relies on) then sends/boots the source-rebuilt
  **AniketosHEN 2.1** bootstrapper.
- `probe757` scans all matching fd-table pages and injects/restores every target
  (multi-target), removing the old single-table-page miss.
- `ShadowMountPlus 1.7beta13` mounts folder/image titles on demand via its
  14.00 SceShellCore hooks; `orbit-store.elf` serves Orbit's web/TV API on
  `34177`; app files live under `/data/homebrew`.
- The Kraken banner is inserted after a successful **Jailbreak**, keeping the
  pre-exploit DOM/heap layout identical to the calibrated one.

Deep research, exploit history and evidence live in the engine repo:
[**MotoSquid/PS5-14.00-Debug-Menu**](https://github.com/MotoSquid/PS5-14.00-Debug-Menu).

</details>

<img src="assets/kraken-wave.svg" alt="" width="100%">

## Known limitations & alpha warning

> ### ⚠️ EARLY ALPHA / BETA — BACK UP YOUR USER DATA FIRST
>
> There are community reports on **PS5 14.00 and 14.10** where, after a
> power-cycle, the console boots into **Safe Mode** with most options greyed
> out and only **Reset PS5 (Reinstall System Software)** selectable. A reset or
> reinstall **deletes all user content** (saves, screenshots, installed games,
> accounts).
>
> This is experimental software. Upstream **AniketosHEN 2.1** lists PS5
> 13.60 as preferred and 14.00–14.23 with its embedded kstuff disabled; our
> source-rebuilt 2.1 bootstrapper is verified on 14.00 (14.10 remains
> untested). The port adds a ShellUI watchdog that re-injects HEN if ShellUI
> restarts, and it reduces the system-partition risk: it flushes writes,
> restores `/system` and `/system_ex` read-only after writing its assets,
> unmounts `/update` gracefully, skips embedded kstuff on 14.x, and detects an
> already-running external no-TF kstuff process. The optional experimental
> `kstuff-ng` no-TF P3 payload documented above is auto-sent by `host.py` on
> Load HEN. The exact cause of the reported Safe Mode loops is still under
> investigation, so a crash or hard power-cut may still leave the system unable
> to boot normally.
>
> **Before you start:** back up your saves/user data (USB drive) and keep the
> official **PS5 14.00 Recovery PUP** handy in case Safe Mode needs a reinstall
> — see [crash recovery](docs/RECOVERY.md) for the download link, checksum, USB
> layout, and steps. Reinstalling returns the console to clean stock 14.00 but
> deletes all user content. This is a risk of the current jailbreak; the final
> version will remove it or reduce it to a minor concern. Prefer a normal **PS
> menu power-off** over unplugging the console or hard power-cycling while HEN
> is running, and avoid Rest Mode until resume is verified.

<details>
<summary>Detailed limitations (14.00 validation, kstuff, Orbit, RetroArch)</summary>

- **14.00-only validation:** the package stack (HEN 2.1 port, P3 kstuff, SMP
  retail fallback, Orbit service patch, global fakelib, RetroArch libc fix) was
  validated on retail PS5 **14.00**. 14.10 uses the existing probe and has not
  been tested with these package builds.
- **No-TF kstuff trade-offs:** no full hardware-DR/crypto hook parity; crypt
  hooks are off in the clean P3 build; HEN's ShellUI/Toolbox bridge can be
  offline on some boots (`shellui:false`) — reload HEN or use the host/Tester
  flow.
- **Orbit/Vikingfile:** PS5 system browser toast on the Vikingfile page is
  harmless; 14.00 Orbit service patch is not tested on 14.10. Extracted games
  depend on the global fakelib and release/backport libs as described above.
- **RetroArch:** optional folder build only; fPKG repacks are not the working
  path; no games/BIOS/keys bundled; tests were game-mode `--max-frames`, not
  manual pad play.

</details>

<img src="assets/kraken-wave.svg" alt="" width="100%">

## Credits & research

> Inkjet/Kraken packaging and launcher: **MotoSquid**.

Built on the work of the PS5 homebrew community:

- **Andrew-dll** (`@Andriushkajs`) — original `galberik-userland` exploit

- **mja00** — stale-GPU-PTE / PF_ROUTE KASLR writeup, stability ideas, and the
  `kstuff-ng` `feat/14.00-no-tf` branch / P2 FPKG + P3 FSELF hooks

- **xS3Cx / AniketosHEN** — **AlexZero**, **Andriushka.exe (`negus_fire`)** and contributors

- **EchoStretch, Drakmor, Pharaoh2k, ArkSama and Fuuko** — kstuff-ng (built on
  sleirsgoevy's original kstuff)

- **thelogicalgate / PS5-TLG-Jailbreak** — bundling/distributing the prebuilt
  kstuff-ng no-TF artifact

- **ps5-payload-dev / elfldr** — John Törnblom and contributors

- **drakmor** — `ShadowMountPlus`; **ampr_emu**, `pgo_stub`, `dlc_emu`

- **saawant12 / Orbit Store** — Orbit Store 1.9.7 service + native TV app image

- **Mihawk / PS5_RetroArch** — RetroArch PS5 v4.7.0-beta-4 port, clean-room
  `libc.prx` shim and Lapy (GPL-3.0-or-later); RetroArch/libretro and core
  authors; full notices in the archive's `licenses/` folder

- **EchoStretch / sleirsgoevy** (kstuff-lite), **astrelsky** (libhijacker),
  **buzzer-re** (NineS), **timytookatimber**, **5a796d**, and all upstream
  contributors

See [`CREDITS.md`](CREDITS.md) for full links and attribution.

## License

MIT — see [`LICENSE`](LICENSE).
