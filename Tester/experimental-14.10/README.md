# Kraken 2.0 Test — YES/NO Tester Package

**Minimal PS5 test page for all supported firmwares (14.00–14.42).**

The page runs the firmware's selected chain (Galberik 2.0 with groom-free ARW
for 14.00/14.10, FontRanges 14.20 for 14.20, ElNino FontRanges for
14.22–14.42), shows a huge **green YES** or **red NO**, and sends the result
back to the calibration collector.

**No HEN or kstuff is loaded by the test page.** It only verifies whether the
jailbreak chain ran and reports the result. On success the console also shows
the **“Welcome to Kraken 2.0!”** notification.

- Build: `tester-pkg-2026-12-27-r6`
- 14.00/14.10: Galberik 2.0 + groom-free ARW self-check (`ARW_DONE`) and
  firmware probe 757 / 1410.
- 14.20: FontRanges 14.20 chain.
- 14.22/14.23/14.40/14.42: ElNino FontRanges chain (build r6 includes the
  tester-diagnostic calibration fixes for 14.42: skip fd-0 fgetfl candidates,
  keep libkernel GOT clusters when mapped inside the WebKit span).
- Every probe path uses the same minimal YES/NO page and relays calibration
  beacons to the collector in `relay_config.json` (also saved locally to
  `beacons.jsonl`).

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
     jailbreak test succeeded.
   - **Big red NO** + short reason = report the reason shown on screen.
   - If the PS5 briefly shows **“There is not enough free system memory.”**,
     press **OK** and let User's Guide reload; a retry can proceed normally.
7. Leave the page open a few seconds after the result, then stop the launcher
   (Ctrl-C / close the window). Restore PS5 DNS to Automatic when done.

## What is collected

Only calibration telemetry: firmware/User-Agent, build id, WebKit module base,
Galberik/ARW/FontRanges stage results, gadget-scan/discover results, tail
setup/miss reason, kernel/ELF stage results, YES/NO status, and failure
messages. No PSN credentials, account data, Wi-Fi passwords, or personal files.

## Files

- `Kraken-Test-Setup-Windows.bat` / `Kraken-Test-Setup-macOS.command` / `Kraken-Test-Setup-Linux.sh` — one-click launchers
- `tester_host.py` — minimal DNS + HTTPS host and beacon relay
- `relay_config.json` — calibration collector URL
- `document/en/ps5/experimental.html` + bundled chain/probe files
- `certs/localhost.pem` — self-signed certificate for `manuals.playstation.net`

## Automatic updates

On launch, `tester_host.py` refreshes the page, Galberik chain, groom-free ARW,
FontRanges chains, probes, ELF payload, launcher host itself (`tester_host.py`,
applied on the next launch), and relay config from the repository `testing`
branch when online (bundled files are used as fallback offline). Restart the
launcher to pick up updates; use `--no-update` for fully offline runs.
