# Inkjet files helper

`inkjet-files.elf` is a small console-side helper for Inkjet's payload-save
backend. `host.py` starts it on demand through elfldr TCP `9021`; it then
serves a line protocol on TCP `9049` for files under `/data/inkjet/payloads/`.

Commands (one request per TCP connection):

- `LIST` → `OK <count>`, `FILE <name> <size> <sha256>` lines, `END`
- `SAVE <name> <size> <sha256>` followed by `<size>` raw bytes → verifies the
  size and SHA-256 while writing a temp file, then renames it into place
- `DELETE <name>` → `OK deleted 0|1`
- `ICON_STATUS` → `OK installed|not installed|outdated|used by another app`
- `ICON_INSTALL` → writes the Kraken Auto Loader tile (`KRKN00001`,
  `icon/param.json`, `icon/icon0.png`) under `/user/app/KRKN00001/sce_sys`,
  registers it as a main **Games** tile (`applicationCategoryType: 0`,
  `contentBadgeType: 1`, `launchActivity`) with deeplink `?auto=1`, and replies
  `OK installed` (or `ERROR ...`)
- `ICON_REMOVE` → unregisters `KRKN00001` and removes its files
- `STAT <rel>` → `OK 1 <size>` / `OK 0` for a path under `/data/homebrew/`
- `VERSION <rel>` → reads a package `param.json` under `/data/homebrew/` and returns `OK <NN.NNN.NNN>` (`OK 0` if missing/unparseable)
- `HASH <rel>` → `OK 1 <size> <sha256>` / `OK 0` for a regular file under `/data/homebrew/` (used to compare Orbit `.ffpkg` updates)
- `RMTREE <rel>` → recursively removes a path under `/data/homebrew/`
- `UNPACK` followed by `D <rel>` / `F <rel> <size>` + raw bytes / `END`
  frames → writes 0777 files/dirs under `/data/homebrew/` (used to install
  folder-app ZIPs and the Orbit `.ffpkg` on one TCP connection)
- `QUIT` → `OK bye`

The icon installer portion follows the behavior of
[mja00/ps5-payload-portal](https://github.com/mja00/ps5-payload-portal)
(`helpers/icon.c`, GPL-3.0); Kraken's helper is an independent MIT
implementation using the same public PS5 installer APIs. Only safe base names
are accepted (`A-Z a-z 0-9 . _ - @ +`, max 96 chars).
The helper is independent MIT-licensed code built with the upstream
ps5-payload-sdk; `monocypher` is not used.

Build:

```sh
make -C artifacts/inkjet-files PS5_PAYLOAD_SDK=/path/to/ps5-payload-sdk
```

Current build: 637,864 bytes, SHA-256
`5c467d2637372c8bc65cd0347d6a2d503e6706d9240fbc6ed644ce3ac32e118d`
(includes embedded `icon/param.json` and the 512×512 Kraken Auto Loader `icon/icon0.png`; icon status also treats a changed icon PNG as outdated).

Host endpoints:

- `GET /payloads/saved`
- `POST /payloads/save` `{"id": "<catalog id>"}`
- `POST /payloads/saved/run` `{"name": "<saved name>"}`
- `POST /payloads/saved/delete` `{"name": "<saved name>"}`
- `GET /icon/status` → `{"ok": true, "state": "installed|not installed|outdated|used by another app"}`
- `POST /icon/install` → installs/updates `KRKN00001` Kraken Auto Loader tile
- `POST /icon/remove` → uninstalls `KRKN00001`
- `GET /packages/status` → installed state for each folder-app package
- `GET /packages/updates[?refresh=1]` → validates installed content versions/hashes against the live repo catalog (or local fallback) and returns available package updates, kept `available_versions` for revert, and the source catalog mode
- `POST /packages/install` `{"id": "<package id>", "version": "<optional kept version>", "uninstall": true|false}` → downloads/verifies the latest or chosen repo version, optionally uninstalls the current target first, and streams the ZIP contents (or `.ffpkg`) into `/data/homebrew/` with `0777` modes
- `POST /packages/remove` `{"id": "<package id>"}` → removes the installed package target

The browser panel wires Run/Save, the SAVED tab (Run/Delete), and the
**INSTALL KRAKEN ICON** button. `icon/param.json` points the tile at
`https://manuals.playstation.net/document/en/ps5/index.html?auto=1` so it
opens Inkjet with auto Jailbreak + HEN while the Kraken host/DNS is in use.
