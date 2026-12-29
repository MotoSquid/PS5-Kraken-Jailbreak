# Kraken 2.0 Test — Inkjet Experimental Test (RETIRED)

> **RETIRED — testing is now only done from the Kraken Server.**
>
> This downloaded PC-host package is retired. It no longer runs tests or relays
> beacons; it only shows the redirect notice. Close the launcher, restore the
> PS5 network to Automatic, then use the Kraken Server DNS:
>
> - **Primary DNS:** `192.227.249.227` (Secondary blank or `0.0.0.0`)
> - Open **User's Guide** on the PS5
> - **PS5 14.00 & 14.10:** use **Calibrated Jailbreak**
> - **PS5 14.10 and up:** use **Kraken Calibration Test**
>
> Existing downloaded copies auto-update to the retirement page when launched.

**Original package notes (archived below)**

**Inkjet basic-probe test page for PS5 14.00–14.42 (especially 14.2x–14.4x).**

The page runs the firmware's selected **Inkjet Kraken basic probe** with the
self-calibrating probe updates (stable KASLR data anchors + runtime kernel
ops-table resolution, no per-firmware hardcoded fake-ops thunk):

- 14.00: probe 757
- 14.10 / 14.20 / 14.22 / 14.23: self-calibrating probe 1410
- 14.40: self-calibrating probe 1440
- 14.42: self-calibrating probe 1442

It shows a huge **green YES** or **red NO**, sends diagnostics to the
calibration collector, auto-retries on failure (up to 20), and **stays on the
finished result screen** — there is no auto-close. On success the console also
shows the **“Welcome to Kraken 2.0!”** notification.

**No HEN, kstuff, staples, tiles, or other auto-loaders are loaded by this
experimental test page.** It only confirms whether the jailbreak probe worked.

- Build: `kraken-2.0-2026-12-29`
- New telemetry beacons: `CAL_SLIDE` (stable-anchor slide self-calibration) and
  `CAL_FOPS` (runtime kernel ops-table resolution).

## One-click setup

1. Unzip **`kraken-14.10-tester-package.zip`** on a PC on the same LAN as your
   PS5 (Python 3 required; standard library only — no pip packages).
2. Double-click the launcher for your OS:
   - Windows: **`Kraken-Test-Setup-Windows.bat`** (accept the Administrator prompt)
   - macOS: **`Kraken-Test-Setup-macOS.command`** (enter your password when asked)
   - Linux: **`Kraken-Test-Setup-Linux.sh`**
   If your firewall prompts, allow Python on the private/LAN network.
3. Keep the window open. It prints the exact number to enter on the PS5:
   **`SET YOUR PS5 PRIMARY DNS TO: <PC_LAN_IP>`**
4. On the PS5:
   - Settings → Network → Settings → Set Up Internet Connection
   - Your network → Options → Advanced Settings → DNS Settings → **Manual**
   - **Primary DNS:** the IP printed by the launcher
   - **Secondary DNS:** `0.0.0.0` (or blank)
   - Save.
5. Open **User's Guide** (accept the self-signed certificate prompt once).
   Keep the page open while the test runs. The page auto-starts the test.
6. Result:
   - **Big green YES** + **“Welcome to Kraken 2.0!”** notification = the
     jailbreak test succeeded. The page stays on the YES screen.
   - After YES, the page automatically runs **Kraken diagnostics** (served
     over HTTP so the PS5 can reach local `socksrv` on port 9021). Keep
     User’s Guide open until the banner says **Upload complete — you may
     close User’s Guide** (green). The console decrypts its own firmware’s
     `libkernel_web.sprx` and uploads the plaintext ELF to the VPS
     (`192.227.249.227`). If the banner turns red, keep Guide open and
     report the reason shown underneath.
   - **Big red NO** + short reason = the page auto-retries up to 20 times, then
     stays on the NO screen. Report the reason shown on screen.
   - If the PS5 briefly shows **“There is not enough free system memory.”**,
     press **OK** and let User's Guide reload; a retry can proceed normally.
7. Leave the page on the finished result screen while diagnostics finish
   sending, then stop the launcher (Ctrl-C / close the window). Restore PS5 DNS
   to Automatic when done.

## What is collected

Only calibration telemetry: firmware/User-Agent, build id, WebKit module base,
Inkjet/Kraken/ARW stage results, gadget-scan/discover results, `CAL_SLIDE`
and `CAL_FOPS` self-calibration values, tail setup/miss reason, kernel/ELF
stage results, YES/NO status, retry attempt number, and failure messages. No
PSN credentials, account data, Wi-Fi passwords, or personal files.

## Files

- `Kraken-Test-Setup-Windows.bat` / `Kraken-Test-Setup-macOS.command` / `Kraken-Test-Setup-Linux.sh` — one-click launchers
- `tester_host.py` — minimal DNS + HTTPS host and beacon relay
- `relay_config.json` — calibration collector URL
- `document/en/ps5/experimental.html` + bundled Inkjet chain/probe files
- `certs/localhost.pem` — self-signed certificate for `manuals.playstation.net`

## Automatic updates

On launch, `tester_host.py` refreshes the page, Inkjet chain, probes, ELF
payload, launcher host itself (`tester_host.py`, applied on the next launch),
and relay config from the repository `testing` branch when online (bundled
files are used as fallback offline). Restart the launcher to pick up updates;
use `--no-update` for fully offline runs.
