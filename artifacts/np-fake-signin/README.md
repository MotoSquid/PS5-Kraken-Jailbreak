# NP Fake Sign-in (Payload Deck)

`np-fake-signin.elf` is the locally rebuilt PS5 payload from upstream
[np-fake-signin v1.4](https://git.etawen.dev/earthonion/np-fake-signin) by
earthonion, linked against `libkernel_web` so it runs via HEN/elfldr on 14.00.

- SHA-256: `e71441a4a68ca9fca906a1f6de2d8ff6cb43b813f9ed8d9a97d1128189985050`
- Size: 122,048 bytes
- Catalogue entry: `np-fake-signin` (System)

Run it from Payload Deck after offline account activation, then reboot. It
writes the NP auth/config files and sign-in registry keys for the foreground
user; it is a workaround until the HEN Toolbox activation path is fixed.
