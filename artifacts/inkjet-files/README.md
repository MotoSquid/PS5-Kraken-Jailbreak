# Inkjet files helper

`inkjet-files.elf` is a small console-side helper for Inkjet's payload-save
backend. `host.py` starts it on demand through elfldr TCP `9021`; it then
serves a line protocol on TCP `9049` for files under `/data/inkjet/payloads/`.

Commands (one request per TCP connection):

- `LIST` → `OK <count>`, `FILE <name> <size> <sha256>` lines, `END`
- `SAVE <name> <size> <sha256>` followed by `<size>` raw bytes → verifies the
  size and SHA-256 while writing a temp file, then renames it into place
- `DELETE <name>` → `OK deleted 0|1`
- `QUIT` → `OK bye`

Only safe base names are accepted (`A-Z a-z 0-9 . _ - @ +`, max 96 chars).
The helper is independent MIT-licensed code built with the upstream
ps5-payload-sdk; `monocypher` is not used.

Build:

```sh
make -C artifacts/inkjet-files PS5_PAYLOAD_SDK=/path/to/ps5-payload-sdk
```

Current build: 112,496 bytes, SHA-256
`90ec5d76d7db2e9095683608f759e6ca1514bd06d7e41e65690600e6c813527b`.

Host endpoints added in this tree:

- `GET /payloads/saved`
- `POST /payloads/save` `{"id": "<catalog id>"}`
- `POST /payloads/saved/run` `{"name": "<saved name>"}`
- `POST /payloads/saved/delete` `{"name": "<saved name>"}`

Existing `GET /payloads/catalog` and `POST /payloads/run` are unchanged. The
browser panel does not use the save/list/delete endpoints yet; they are ready
for the next frontend pass.
