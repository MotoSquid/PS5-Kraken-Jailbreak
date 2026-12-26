# ElNino chain (GPL-3.0) — vendored for Kraken testing

Source: https://github.com/BreadJS/elnino commit e58691ef137a52636a1e100991cafd6851927a2f
plus the stability fixes from upstream PR #54 (commit 0219c32dd5aa4987f9ee0b5b9f75834b21df5d80,
by gringoestrangeiro / ElAborto).
Authors: BreadJS, Ascend, GK1899. Licensed under GPL-3.0 (see LICENSE).

Vendored unchanged except:
- `native/boot.fast.js`: first `elfldr.elf` candidate path points to `src/chain_elnino/elfldr.elf`.
- `webkit/arw.js`: beacon URLs include Kraken's `sid` query parameter when available.

Kraken loads the chain only on 14.22/14.23/14.40/14.42 through
`src/chain_elnino/engine.js`; 14.20 keeps the MIT Unkown607 chain.
