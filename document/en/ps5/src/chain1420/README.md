# PS5 14.20 FontRanges chain (Kraken experimental)

Vendored from **Unkown607/PS5-14.20-WebKit-Chain** (MIT), commit
`d5e299fc661d87f5f57de6e2a1d6ce988fcf030b` (2026-12-21):

<https://github.com/Unkown607/PS5-14.20-WebKit-Chain>

The upstream chain is verified end-to-end on retail **PS5 Pro firmware 14.20**
(`CSSFontFace`/`fontRanges` UAF → native ROP/SROP → GPU stale-PTE fd-table
reclaim → fake-pipe kernel R/W → `ucred` root → temporary `security_flags`
write → SceShellUI root-swap → `jitshm` shellcode → ELF loader on TCP 9021).
It is temporary per boot and does not require kstuff.

## Files

- `LICENSE` — upstream MIT license (Copyright 2026 Andrew-dll)
- `elfldr.elf` — upstream elfldr v0.50 image (394,480 B, SHA-256
  `414b08604a058c6a464b13bdbc43b1cc200096bdbd1b16412b31c360e3856b84`),
  built from ps5-payload-dev/elfldr commit
  `569a642092ede64a5fc15f5f859d810bc20fe6e3`
- `elfldr-src/` — matching GPL-3.0 elfldr source and license
- `firmware/offsets/14.20.js`, `firmware/calibration/14.20.js`,
  `firmware/impl.js` — upstream 14.20 offsets/geometry/selector
- `webkit/arw.js`, `webkit/fontranges-entry.js` — upstream userland/kernel entry
- `native/boot.fast.js`, `native/rop.js`, `native/call.js`,
  `native/arena.js` — upstream native boot/ROP/arena helpers
- `userland.js` — upstream userland helpers
- `engine.js` — Kraken adapter (loads the files above through the Inkjet /
  experimental page and reports its `{ok, verdict}`; sends Kraken telemetry
  with the session ID)

## Local adaptations

Only two small path/telemetry adaptations were made to upstream files:

1. `native/boot.fast.js`: the synchronous XHR that fetches the ELF loader now
   uses the relative URL `src/chain1420/elfldr.elf` instead of `/elfldr.elf`,
   so it works under Kraken's `/document/en/ps5/` path and the Tester package.
2. `webkit/arw.js`: `flush_beacons()` appends Kraken's `sid` query parameter
   when `window.__krakenSessionId` is present. The raw chain beacons/logs are
   otherwise unchanged.

`engine.js` is Kraken-only glue (not upstream).

## Status

- 14.20 exploit chain: upstream-verified on one retail PS5 Pro 14.20
  (and `2ax4` confirmed the chain + `kdump.elf` on retail PS5 Slim 14.20).
- Kraken integration: static/syntax-tested locally; **not yet live-tested on
  a 14.20 console** (our current test console is 14.00). Keep 14.00/14.10 as
  the validated path and treat 14.20 as experimental.
