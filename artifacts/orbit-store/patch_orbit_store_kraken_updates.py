#!/usr/bin/env python3
"""Apply Kraken's Orbit Store 1.9.7 update lock + PS5 announcement override.

Run on the release ELF after patch_orbit_store_1400_perms.py:

    python3 patch_orbit_store_1400.py orbit_store.elf
    python3 patch_orbit_store_1400_perms.py orbit_store.elf
    python3 patch_orbit_store_kraken_updates.py orbit_store.elf
    python3 patch_orbit_store_kraken_updates.py PPSA99177.ffpkg

PPSA99177.ffpkg carries the same service ELF at a fixed 0x48000 image shift;
the script patches both service copies inside the UFS2 image in place.
"""
import sys
from pathlib import Path

OLD_URL = b"https://raw.githubusercontent.com/saawant12/orbit-store-ps5/main/announcements.json"
NEW_URL = b"https://raw.githubusercontent.com/MotoSquid/PS5-Kraken-Jailbreak/main/orbit.json"
# updates_status / tvapp_status: force the "available" bool to false (r14d == 0
# at both sites): cmove %r14d,%edx -> mov %r14d,%edx ; nop
STATUS_PATCHES = (0x73CCA, 0x71015)
OLD_STATUS_BYTES = bytes.fromhex("410f44d6")
NEW_STATUS_BYTES = bytes.fromhex("4489f290")
# VA -> file offset in the release ELF is VA + 0x4000 for .text.
TEXT_FILE_BIAS = 0x4000
FFPKG_SERVICE_SHIFT = 0x48000


def patch_urls(data: bytearray) -> int:
    positions = []
    start = 0
    while True:
        at = data.find(OLD_URL, start)
        if at < 0:
            break
        positions.append(at)
        start = at + 1
    for at in positions:
        data[at:at + len(OLD_URL)] = NEW_URL + b"\0" + b"\0" * (len(OLD_URL) - len(NEW_URL) - 1)
    return len(positions)


def patch_elf(data: bytearray) -> None:
    count = patch_urls(data)
    if count != 2:
        raise SystemExit("expected 2 announcement URL strings in ELF, found %d" % count)
    for va in STATUS_PATCHES:
        off = va + TEXT_FILE_BIAS
        if data[off:off + 4] == NEW_STATUS_BYTES:
            continue
        if data[off:off + 4] != OLD_STATUS_BYTES:
            raise SystemExit("unexpected bytes at %#x: %s" % (off, data[off:off + 4].hex()))
        data[off:off + 4] = NEW_STATUS_BYTES


def patch_ffpkg(data: bytearray) -> None:
    count = patch_urls(data)
    if count != 2:
        raise SystemExit("expected 2 announcement URL strings in FFPKG, found %d" % count)
    for va in STATUS_PATCHES:
        off = va + TEXT_FILE_BIAS + FFPKG_SERVICE_SHIFT
        if data[off:off + 4] == NEW_STATUS_BYTES:
            continue
        if data[off:off + 4] != OLD_STATUS_BYTES:
            raise SystemExit("unexpected bytes at %#x: %s" % (off, data[off:off + 4].hex()))
        data[off:off + 4] = NEW_STATUS_BYTES


def main(argv):
    if len(argv) != 2:
        raise SystemExit("usage: patch_orbit_store_kraken_updates.py orbit_store.elf|PPSA99177.ffpkg")
    path = Path(argv[1])
    data = bytearray(path.read_bytes())
    if path.name.lower().endswith(".ffpkg"):
        patch_ffpkg(data)
    else:
        patch_elf(data)
    path.write_bytes(data)
    print("patched %s (%d bytes)" % (path, len(data)))


if __name__ == "__main__":
    main(sys.argv)
