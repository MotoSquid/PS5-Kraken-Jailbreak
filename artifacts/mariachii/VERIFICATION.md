# Mariachii 01.000.004 — PS5 14.00 package verification

Date: 2026-12-23. Retail PS5 `CFI-7119 B01X`, firmware **14.00**, Kraken
`probe757` + P3 kstuff `86ef057dfb1bbd787b0c8e8e9d388bb48a9a5ed6f142172c64031a5ba8cdd0d5`
+ AniketosHEN 2.1 + ShadowMountPlus 1.7beta13 + payload loader TCP `9021`.

## Artifact changes

- Upstream ZIP `PPSA99021.zip`: `84,994,239` B, SHA-256
  `df5a8faa68df44aadc66da448ec5f2f5d23612e8936e1cf6087295b82a3b74b4`.
- Patched ZIP `Mariachii-01.000.004-14.00-libcfix.zip`: `114,194,394` B,
  SHA-256 `a0affbe4c35eb4dacfe23ea42d250a9d937de50190a3272f9e4295d7183dcd0d`.
- `PPSA99021/sce_module/libc.prx` upstream SHA-256
  `e6ff45d16adf687855cc3b33b0c8a4132b6504360b221e0a34c7e99fb3ba0036`
  → patched SHA-256
  `f8ef6543bed7bad256e10577e027d35ea2e059bb4a4d1bd90c9395115e298536`
  (Kraken canonical-NID hash repair; same bytes as
  `artifacts/retroarch/libc.prx`).
- All other file payloads are upstream unchanged; `PPSA99021/eboot.bin` SHA-256
  `2bb28eea282e6e438ed8370df53e5f678f277dbe7d7b911dc741facb8f433b21`.
- ZIP entries are stored `0777`.

## Status on retail PS5 14.00

- `PPSA99021` was appended to `[app_jailbreak] exact_title_ids` in
  `/data/AniketosHEN_2.0/config.ini` together with `PPSA98515` on the test
  console.
- **Not separately runtime-verified in the captured evidence run:** EglantinePS5
  handled the Zelda `.nup` and Metroid Dread `.xci` boots recorded in
  `Research/evidence/2026-12-23-switch-xbox-14.00/`; Mariachii was not
  installed/game-tested in that run. The package itself passed structural and
  hash checks (only `libc.prx` changed, `0777` ZIP entries).
- HLE/no-key behavior and `/data/mariachii` paths are documented upstream in
  `PPSA99021/NOTICE.md`, `PPSA99021/DOWNLOADS.md` and the upstream release
  notes.

## Limitations

- 14.10 untested.
- On-console Mariachii boot/gameplay verification remains to be captured; do not
  treat it as device-verified beyond the shared libc fix.
- No game files/keys/firmware are bundled.
