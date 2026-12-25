# Kraken Experimental — PS5 14.10+ Testing Package

**Experimental Galberik Userland 2.0 build — community testing needed on PS5 14.10 and newer.**

Kraken 14.00 is validated end-to-end with Galberik 2.0 (including the
Kraken probe, kernel read/write, ELF loader, and HEN handoff). The 14.00 path
uses the validated full Inkjet page; 14.10+ uses the minimal **YES or NO**
tester page. No HEN is loaded and the 14.10+ page is intentionally simple.

Firmware routing in this tester build:
- **14.20:** vendored FontRanges 14.20 chain (Unkown607, MIT).
- **14.10 / 14.40 / 14.42:** Galberik 2.0 tester path with the shared probes
  unchanged; 14.40/14.42 resolve missing WebKit r8/r9/rsp gadgets on-console
  and emit calibration telemetry before the ROP init trigger.
- **Experimental diagnostics:** profile, discover, gadget-scan, tail-miss,
  init-trigger, pagehide and JS-error beacons are emitted by the tester adapter.

- On success the page shows a huge **YES — KRAKEN 2.0 WORKED!** and the PS5
  also shows **Welcome to Kraken 2.0!** as a debug notification.
- On failure the page shows **NO — <reason>**.
- Calibration telemetry (firmware, WebKit module base, heap/stage results, probe
  stages, failure reason) is automatically relayed to the Kraken collector in
  `relay_config.json` and saved locally to `beacons.jsonl`.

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
   Keep the page open while the probe runs. The page auto-starts the test.
6. Result:
   - **YES — KRAKEN 2.0 WORKED!** plus **Welcome to Kraken 2.0!** debug
     notification = full Kraken 2.0 exploit succeeded.
   - **NO — <reason>** = report the reason shown on screen.
   - If the PS5 briefly shows **“There is not enough free system memory.”**,
     press **OK** and let User's Guide reload; a retry can proceed normally.
7. Leave the page open a few seconds after the result, then stop the launcher
   (Ctrl-C / close the window). Restore PS5 DNS to Automatic when done.
   Report the result in the Kraken repo testing issue.

## What is collected

Only calibration telemetry: firmware/User-Agent, build id, WebKit module base,
Galberik profile/heap/OOB marker results, stage scan sizes and top runs,
gadget-scan/discover results, tail setup/miss reason, probe stage beacons,
fd-table/JIT/ELF loader results, YES/NO status, and failure messages. No PSN
credentials, account data, Wi-Fi passwords, or personal files.

## Files

- `Kraken-Test-Setup-Windows.bat` / `Kraken-Test-Setup-macOS.command` / `Kraken-Test-Setup-Linux.sh` — one-click launchers
- `tester_host.py` — minimal DNS + HTTPS host and beacon relay
- `relay_config.json` — calibration collector URL
- `document/en/ps5/experimental.html` + bundled chain/probe files
- `certs/localhost.pem` — self-signed certificate for `manuals.playstation.net`

## Hosted DNS option

If an experimental testing server address is announced in the repo testing
section, you can alternatively point PS5 DNS directly to that address and open
User's Guide — no local PC or package needed.

## Automatic updates

On launch, `tester_host.py` refreshes the page, Galberik chain, 14.20 chain,
probes, ELF payload, launcher host itself (`tester_host.py`, applied on the
next launch), and relay config from the repository `testing` branch when online
(bundled files are used as fallback offline). Future chain/probe/collector/host
fixes therefore do not require testers to re-download the package; just restart
the launcher. Use `--no-update` for fully offline runs.
