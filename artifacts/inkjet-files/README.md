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

Current build: 391,504 bytes, SHA-256
`d235fd7d1c4e3438050db59e5eafbef19a58e01c624eb3b9c6ba4668ff1ce544`
(includes embedded `icon/param.json` and 512×512 `icon/icon0.png`).

Host endpoints:

- `GET /payloads/saved`
- `POST /payloads/save` `{"id": "<catalog id>"}`
- `POST /payloads/saved/run` `{"name": "<saved name>"}`
- `POST /payloads/saved/delete` `{"name": "<saved name>"}`
- `GET /icon/status` → `{"ok": true, "state": "installed|not installed|outdated|used by another app"}`
- `POST /icon/install` → installs/updates `KRKN00001` Kraken Auto Loader tile
- `POST /icon/remove` → uninstalls `KRKN00001`

The browser panel wires Run/Save, the SAVED tab (Run/Delete), and the
**INSTALL KRAKEN ICON** button. `icon/param.json` points the tile at
`https://manuals.playstation.net/document/en/ps5/index.html?auto=1` so it
opens Inkjet with auto Jailbreak + HEN while the Kraken host/DNS is in use.
