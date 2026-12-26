#!/usr/bin/env python3
"""Offline firmware calibration helpers for Kraken/Inkjet.

This tool is deliberately console-free: it reads ELF files, probe/profile JS
tables, and unpacked PUP trees.  It can:

  * verify probe kernel constants against a target kernel ELF;
  * derive the per-firmware kernel probe constants from a baseline ELF/probe;
  * verify or derive WebKit profile offsets from a plaintext libSceNKWebKit ELF;
  * verify or derive libkernel NID offsets from a plaintext libkernel_web ELF;
  * inventory unpacked firmware trees and report which SELF files still need
    on-console decryption.

Examples:
  python3 scripts/offline_calibrate.py kernel-verify \
      --elf ../Documents/extracted/14.42/x86_kernel.elf \
      --probe document/en/ps5/src/poc/payload.probe1442.js

  python3 scripts/offline_calibrate.py kernel-derive \
      --elf ../Documents/extracted/14.42/x86_kernel.elf \
      --baseline-elf ../Documents/extracted/14.40/x86_kernel.elf \
      --baseline-probe document/en/ps5/src/poc/payload.probe1440.js \
      --out-probe /tmp/payload.probe1442.generated.js

  python3 scripts/offline_calibrate.py webkit-verify \
      --elf ../galberik-userland/dump/libSceNKWebKit.sprx \
      --profile document/en/ps5/src/chain/profiles.js --block OFFSETS_14_00

  python3 scripts/offline_calibrate.py libkernel-verify \
      --elf ../galberik-userland/dump/libkernel_web.sprx \
      --profile document/en/ps5/src/chain/profiles.js --block OFFSETS_14_00
"""
from __future__ import annotations

import argparse
import bisect
import hashlib
import json
import re
import struct
import sys
from pathlib import Path

try:
    from capstone import Cs, CS_ARCH_X86, CS_MODE_64
except ImportError as exc:  # pragma: no cover
    raise SystemExit("offline_calibrate.py requires python3-capstone") from exc

NID_KEY = bytes([0x51, 0x8d, 0x64, 0xa6, 0x35, 0xde, 0xd8, 0xc1,
                 0xe6, 0xb0, 0x39, 0xb1, 0xc3, 0xe5, 0x52, 0x30])
NID_B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-"

PYNID_CACHE: dict[str, str] = {}


def ps5_nid(name: str) -> str:
    """Compute the 11-character PS5 NID for a symbol name."""
    if name in PYNID_CACHE:
        return PYNID_CACHE[name]
    d = hashlib.sha1(name.encode("ascii") + NID_KEY).digest()[:8]
    rev = bytes(reversed(d))
    out = ""
    for i in range(0, 9, 3):
        a = rev[i] if i < 8 else 0
        b = rev[i + 1] if i + 1 < 8 else 0
        c = rev[i + 2] if i + 2 < 8 else 0
        x = (a << 16) | (b << 8) | c
        out += NID_B64[(x >> 18) & 63] + NID_B64[(x >> 12) & 63]
        out += NID_B64[(x >> 6) & 63] + NID_B64[x & 63]
    out = out[:11]
    PYNID_CACHE[name] = out
    return out


class ELFImage:
    """Minimal ELF64 reader with PT_LOAD and dynamic relocation access."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.data = self.path.read_bytes()
        if self.data[:4] != b"\x7fELF" or self.data[4] != 2:
            raise ValueError(f"not an ELF64 file: {path}")
        hdr = struct.unpack_from("<16sHHIQQQIHHHHHH", self.data, 0)
        self.e_type = hdr[1]
        self.e_phoff = hdr[5]
        self.e_phentsize = hdr[9]
        self.e_phnum = hdr[10]
        self.segments: list[dict] = []
        self.dynamic: tuple[int, int] | None = None
        for i in range(self.e_phnum):
            off = self.e_phoff + i * self.e_phentsize
            p_type, p_flags, p_offset, p_vaddr, p_paddr, p_filesz, p_memsz, p_align = struct.unpack_from(
                "<IIQQQQQQ", self.data, off)
            seg = {
                "type": p_type, "flags": p_flags, "offset": p_offset,
                "vaddr": p_vaddr, "filesz": p_filesz, "memsz": p_memsz,
                "align": p_align,
            }
            self.segments.append(seg)
            if p_type == 1 and (p_flags & 1):
                self.text_seg = seg
            if p_type == 2:
                self.dynamic = (p_offset, p_filesz)
        self._relocs: list[tuple[int, int, int, int, str]] | None = None
        self._reloc_by_off: dict[int, list[tuple[int, int, int, str]]] | None = None
        self._symbols: list[str] | None = None

    def va_to_off(self, va: int) -> int | None:
        for s in self.segments:
            if s["type"] == 1 and s["vaddr"] <= va < s["vaddr"] + s["filesz"]:
                return s["offset"] + (va - s["vaddr"])
        return None

    def va_in_mem(self, va: int) -> bool:
        for s in self.segments:
            if s["type"] == 1 and s["vaddr"] <= va < s["vaddr"] + s["memsz"]:
                return True
        return False

    def va_in_bss(self, va: int) -> bool:
        for s in self.segments:
            if s["type"] == 1 and s["vaddr"] + s["filesz"] <= va < s["vaddr"] + s["memsz"]:
                return True
        return False

    def read_va(self, va: int, length: int) -> bytes | None:
        off = self.va_to_off(va)
        if off is None or off + length > len(self.data):
            return None
        return self.data[off:off + length]

    def text(self) -> bytes:
        s = self.text_seg
        return self.data[s["offset"]:s["offset"] + s["filesz"]]

    def text_va(self) -> int:
        return self.text_seg["vaddr"]

    def file_to_va(self, off: int) -> int | None:
        for s in self.segments:
            if s["type"] == 1 and s["offset"] <= off < s["offset"] + s["filesz"]:
                return s["vaddr"] + (off - s["offset"])
        return None

    def _parse_dynamic(self) -> dict[int, list[int]]:
        if not self.dynamic:
            return {}
        fo, sz = self.dynamic
        tags: dict[int, list[int]] = {}
        for j in range(0, sz, 16):
            tag, val = struct.unpack_from("<qQ", self.data, fo + j)
            if tag == 0:
                break
            tags.setdefault(tag, []).append(val)
        return tags

    def _load_symbols(self) -> list[str]:
        if self._symbols is not None:
            return self._symbols
        tags = self._parse_dynamic()
        symtab_va = (tags.get(6) or [0])[0]
        strtab_va = (tags.get(5) or [0])[0]
        syment = (tags.get(11) or [24])[0]
        symtab_off = self.va_to_off(symtab_va) if symtab_va else None
        strtab_off = self.va_to_off(strtab_va) if strtab_va else None
        names: list[str] = []
        if symtab_off is not None and strtab_off is not None and syment:
            # Symbol count is bounded by the end of its containing file segment.
            max_count = 0
            for s in self.segments:
                if s["type"] == 1 and s["offset"] <= symtab_off < s["offset"] + s["filesz"]:
                    max_count = (s["offset"] + s["filesz"] - symtab_off) // syment
                    break
            for i in range(max_count):
                st_name = struct.unpack_from("<I", self.data, symtab_off + i * syment)[0]
                name = ""
                if st_name:
                    end = self.data.find(b"\x00", strtab_off + st_name)
                    if end != -1 and end - (strtab_off + st_name) < 512:
                        name = self.data[strtab_off + st_name:end].decode("ascii", "replace")
                names.append(name)
        self._symbols = names
        return names

    def relocations(self) -> list[tuple[int, int, int, str]]:
        """Return (r_offset, r_type, r_addend, symbol_name)."""
        if self._relocs is not None:
            return self._relocs
        tags = self._parse_dynamic()
        names = self._load_symbols()
        out: list[tuple[int, int, int, str]] = []
        for va_tag, sz_tag in ((7, 8), (23, 2)):
            va = (tags.get(va_tag) or [0])[0]
            sz = (tags.get(sz_tag) or [0])[0]
            if not va or not sz:
                continue
            fo = self.va_to_off(va)
            if fo is None:
                continue
            ent = (tags.get(9) or [24])[0]
            for i in range(0, sz, ent):
                r_offset, r_info, r_addend = struct.unpack_from("<QQq", self.data, fo + i)
                r_type = r_info & 0xffffffff
                sym_idx = r_info >> 32
                sym_name = names[sym_idx] if 0 <= sym_idx < len(names) else ""
                out.append((r_offset, r_type, r_addend, sym_name))
        out.sort(key=lambda x: x[0])
        self._relocs = out
        self._reloc_by_off = {}
        for item in out:
            self._reloc_by_off.setdefault(item[0], []).append((item[1], item[2], item[3]))
        return out

    def relocs_at(self, va: int) -> list[tuple[int, int, str]]:
        self.relocations()
        assert self._reloc_by_off is not None
        return self._reloc_by_off.get(va, [])

    def find_got_by_nid(self, nid: str) -> list[int]:
        hits = []
        for off, rtype, _addend, sym in self.relocations():
            short = sym.split("#", 1)[0]
            if short == nid:
                hits.append(off)
        return sorted(set(hits))

    def exports_by_nid(self) -> dict[str, int]:
        """Map exported NID -> symbol st_value (module RVA)."""
        tags = self._parse_dynamic()
        symtab_va = (tags.get(6) or [0])[0]
        strtab_va = (tags.get(5) or [0])[0]
        syment = (tags.get(11) or [24])[0]
        symtab_off = self.va_to_off(symtab_va) if symtab_va else None
        strtab_off = self.va_to_off(strtab_va) if strtab_va else None
        out: dict[str, int] = {}
        if symtab_off is None or strtab_off is None or not syment:
            return out
        max_count = 0
        for s in self.segments:
            if s["type"] == 1 and s["offset"] <= symtab_off < s["offset"] + s["filesz"]:
                max_count = (s["offset"] + s["filesz"] - symtab_off) // syment
                break
        for i in range(max_count):
            off = symtab_off + i * syment
            st_name, st_info, st_other, st_shndx, st_value, st_size = struct.unpack_from(
                "<IBBHQQ", self.data, off)
            if not st_value or not st_name:
                continue
            end = self.data.find(b"\x00", strtab_off + st_name)
            if end == -1 or end - (strtab_off + st_name) > 512:
                continue
            name = self.data[strtab_off + st_name:end].decode("ascii", "replace")
            if "#" not in name:
                continue
            nid = name.split("#", 1)[0]
            out.setdefault(nid, st_value)
        return out


# ---------------------------------------------------------------------------
# JS table parsing


def _strip_js_comments(text: str) -> str:
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    text = re.sub(r"//[^\n]*", "", text)
    return text


def parse_js_blocks(path: str | Path) -> dict[str, dict[str, int | None]]:
    text = _strip_js_comments(Path(path).read_text(encoding="utf-8"))
    blocks: dict[str, dict[str, int | None]] = {}
    for m in re.finditer(r"const\s+([A-Za-z_]\w*)\s*=\s*\{(.*?)\};", text, re.S):
        name, body = m.group(1), m.group(2)
        vals: dict[str, int | None] = {}
        for km in re.finditer(
                r"^\s*([A-Za-z_]\w*)\s*:\s*(0x[0-9a-fA-F]+|\d+|null)\s*,?",
                body, re.M):
            key, val = km.group(1), km.group(2)
            if val == "null":
                vals[key] = None
            else:
                vals[key] = int(val, 0)
        if vals:
            blocks[name] = vals
    return blocks


def select_profile_block(blocks: dict[str, dict[str, int | None]],
                         block: str | None) -> tuple[str, dict[str, int | None]]:
    if block:
        if block not in blocks:
            raise SystemExit(f"profile block {block!r} not found; have: {', '.join(blocks)}")
        return block, blocks[block]
    for name, vals in blocks.items():
        if "wk_errno_got" in vals or "wk_ret" in vals:
            return name, vals
    raise SystemExit("could not find a profile block (use --block)")


def parse_probe_constants(path: str | Path) -> dict[str, int]:
    text = Path(path).read_text(encoding="utf-8")
    out: dict[str, int] = {}
    m = re.search(
        r"const\s+P(?:1410|756)_SIG\s*=\s*\{\s*STACK_CHK:\s*0x([0-9a-fA-F]+)n,\s*"
        r"RET1:\s*0x([0-9a-fA-F]+)n,\s*RET2:\s*0x([0-9a-fA-F]+)n,\s*"
        r"LOCKCLS:\s*0x([0-9a-fA-F]+)n\s*\};", text)
    if not m:
        raise SystemExit(f"probe signature not found in {path}")
    out["STACK_CHK"] = int(m.group(1), 16)
    out["RET1"] = int(m.group(2), 16)
    out["RET2"] = int(m.group(3), 16)
    out["LOCKCLS"] = int(m.group(4), 16)
    m = re.search(r"const\s+P(?:1410|756)_SHMOPS\s*=\s*0x([0-9a-fA-F]+)n;", text)
    if not m:
        raise SystemExit(f"probe SHMOPS not found in {path}")
    out["SHMOPS"] = int(m.group(1), 16)
    thunk = None
    m = re.search(r"P(?:1410|756)_FAKE_OPS\s*\+\s*0x40[^\n]*?0x(ffffffff[0-9a-fA-F]+)n", text)
    if m:
        thunk = int(m.group(1), 16)
    if thunk is None:
        m = re.search(r"newFoLow\s*=\s*Number\(\(0x(ffffffff[0-9a-fA-F]+)n", text)
        if m:
            thunk = int(m.group(1), 16)
    if thunk is None:
        raise SystemExit(f"probe fake-ops thunk not found in {path}")
    out["FAKE_OPS_THUNK"] = thunk
    return out


# ---------------------------------------------------------------------------
# Instruction signature transfer


class SignatureMatcher:
    def __init__(self):
        self.md = Cs(CS_ARCH_X86, CS_MODE_64)
        self.md.detail = True

    def pattern_at(self, elf: ELFImage, va: int, count: int = 8) -> tuple[bytes, bytes]:
        text = elf.text()
        text_va = elf.text_va()
        off = va - text_va
        if off < 0 or off >= len(text):
            raise ValueError(f"address {va:#x} not in text segment")
        out = bytearray()
        mask = bytearray()
        got = 0
        for ins in self.md.disasm(text[off:off + 0x300], va, count=count):
            raw_off = ins.address - text_va
            raw = text[raw_off:raw_off + ins.size]
            m = [1] * len(raw)
            if "rip" in ins.op_str and ins.disp_size and ins.disp_offset:
                for j in range(ins.disp_size):
                    m[ins.disp_offset + j] = 0
            if (ins.mnemonic in ("call", "jmp") or ins.mnemonic.startswith("j")) \
                    and ins.imm_size and ins.imm_offset:
                for j in range(ins.imm_size):
                    m[ins.imm_offset + j] = 0
            out.extend(raw)
            mask.extend(m)
            got += 1
        if got < count:
            raise ValueError(f"could not disassemble {count} instructions at {va:#x}")
        return bytes(out), bytes(mask)

    @staticmethod
    def find_masked(text: bytes, pat: bytes, mask: bytes) -> list[int]:
        """Return offsets in text matching pat with wildcarded bytes mask=0."""
        # Find the longest contiguous run of fixed bytes to use as a raw
        # search anchor (never search wildcarded bytes literally).
        best_len = 0
        best_pos = 0
        run = 0
        for i, m in enumerate(mask):
            if m:
                run += 1
                if run > best_len:
                    best_len = run
                    best_pos = i - run + 1
            else:
                run = 0
        if best_len == 0:
            return []
        anchor_len = min(best_len, 16)
        anchor = pat[best_pos:best_pos + anchor_len]
        res = []
        start = 0
        while True:
            idx = text.find(anchor, start)
            if idx < 0:
                break
            start = idx + 1
            base = idx - best_pos
            if base < 0 or base + len(pat) > len(text):
                continue
            if all(mask[j] == 0 or text[base + j] == pat[j] for j in range(len(pat))):
                res.append(base)
        return res

    def find_unique_va(self, elf: ELFImage, pat: bytes, mask: bytes) -> int | None:
        hits = self.find_masked(elf.text(), pat, mask)
        if len(hits) == 1:
            return elf.text_va() + hits[0]
        return None

    def transfer_candidates(self, baseline_elf: ELFImage, baseline_va: int,
                            target_elf: ELFImage, min_count: int = 4,
                            max_count: int = 128) -> tuple[list[int], int]:
        """Return (candidate target VAs, instruction count) for an anchor."""
        best: list[int] = []
        best_n = 0
        best_len = 1 << 30
        n = min_count
        while n <= max_count:
            try:
                pat, mask = self.pattern_at(baseline_elf, baseline_va, n)
            except ValueError:
                break
            hits = self.find_masked(target_elf.text(), pat, mask)
            if hits:
                va_hits = [target_elf.text_va() + x for x in hits]
                if len(va_hits) < best_len:
                    best, best_n, best_len = va_hits, n, len(va_hits)
                if len(va_hits) == 1:
                    return va_hits, n
            n += 4
        return best, best_n

    def transfer_va(self, baseline_elf: ELFImage, baseline_va: int,
                    target_elf: ELFImage, min_count: int = 4, max_count: int = 64) -> int | None:
        """Transfer an instruction-boundary anchor using masked instruction bytes."""
        cands, _ = self.transfer_candidates(baseline_elf, baseline_va, target_elf,
                                            min_count, max_count)
        if len(cands) == 1:
            return cands[0]
        if len(cands) > 1:
            # Clones of the same function can remain byte-identical; prefer
            # the one closest to the baseline location.
            return min(cands, key=lambda x: (abs(x - baseline_va), x))
        return None


# ---------------------------------------------------------------------------
# Kernel probe verification/derivation

KERNEL_LOCK_PATTERN = bytes.fromhex("e8030000f40100006400000088130000")
KERNEL_RET1_PATTERN_A = bytes.fromhex(
    "488d9528feffff" "488d8d4cfeffff" "48899d38feffff" "4489a528feffff" "e8")
KERNEL_RET1_POST = bytes.fromhex("488bbd00feffff")


def _kernel_validate_data(elf: ELFImage, vals: dict[str, int]) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    notes: list[str] = []
    # LOCKCLS lives in rodata and has a recognizable 16-byte payload.
    got = elf.read_va(vals["LOCKCLS"], len(KERNEL_LOCK_PATTERN))
    if got is None:
        if elf.va_in_mem(vals["LOCKCLS"]):
            notes.append(f"LOCKCLS {vals['LOCKCLS']:#x}: in memory image but not file-backed")
        else:
            errors.append(f"LOCKCLS {vals['LOCKCLS']:#x}: outside all PT_LOAD segments")
    elif got != KERNEL_LOCK_PATTERN:
        errors.append(f"LOCKCLS {vals['LOCKCLS']:#x}: payload mismatch {got.hex()}")
    else:
        notes.append(f"LOCKCLS {vals['LOCKCLS']:#x}: payload verified")

    # SHMOPS is a struct fileops in rodata: 14 text pointers, gap, then 3.
    raw = elf.read_va(vals["SHMOPS"], 0x80)
    if raw is None:
        errors.append(f"SHMOPS {vals['SHMOPS']:#x}: not file-backed")
    else:
        qs = struct.unpack("<16Q", raw)
        good = all(0xffffffff80000000 <= x < 0xffffffff81000000 for x in qs[:14])
        if not good or qs[15] != 3:
            errors.append(f"SHMOPS {vals['SHMOPS']:#x}: structure invariant failed ({qs.hex()})")
        else:
            notes.append(f"SHMOPS {vals['SHMOPS']:#x}: 14 pointer slots + size 3 verified")

    # BSS/global offsets are not file-backed; check they are in the RW image.
    for name in ("STACK_CHK", "pidhashtbl", "dmap", "security_flags", "vmid"):
        va = vals.get(name)
        if va is None:
            continue
        if not elf.va_in_mem(va):
            errors.append(f"{name} {va:#x}: outside all PT_LOAD memsz ranges")
        elif elf.va_in_bss(va):
            notes.append(f"{name} {va:#x}: in BSS (address inherited/layout-checked)")
        elif elf.read_va(va, 8) is None:
            notes.append(f"{name} {va:#x}: in zero-fill region")
        else:
            notes.append(f"{name} {va:#x}: in file-backed data segment")

    # kdata is the start of the read-only image segment in all 14.x kernels.
    kdata = vals.get("kdata")
    if kdata is not None:
        seg = next((s for s in elf.segments if s["type"] == 1 and s["vaddr"] == kdata), None)
        if seg is None:
            errors.append(f"kdata {kdata:#x}: no PT_LOAD starts there")
        else:
            notes.append(f"kdata {kdata:#x}: matches PT_LOAD vaddr")
    return errors, notes


def kernel_verify(elf_path: str, probe_path: str) -> dict:
    elf = ELFImage(elf_path)
    probe = parse_probe_constants(probe_path)
    text_va = elf.text_va()
    text_end = text_va + elf.text_seg["filesz"]
    errors: list[str] = []
    notes: list[str] = []
    for key in ("RET1", "RET2"):
        va = probe[key]
        if not (text_va <= va < text_end):
            errors.append(f"{key} {va:#x}: outside text segment")
            continue
        code = elf.read_va(va, 8)
        if code is None or set(code) == {0xcc}:
            errors.append(f"{key} {va:#x}: not usable code ({code.hex() if code else 'unmapped'})")
        else:
            notes.append(f"{key} {va:#x}: in text")
    thunk = probe["FAKE_OPS_THUNK"]
    if not (text_va <= thunk < text_end):
        errors.append(f"FAKE_OPS_THUNK {thunk:#x}: outside text segment")
    else:
        raw = elf.read_va(thunk, 8)
        if not raw or raw[0] != 0xe9:
            errors.append(f"FAKE_OPS_THUNK {thunk:#x}: not an E9 thunk")
        else:
            rel = struct.unpack_from("<i", raw, 1)[0]
            target = thunk + 5 + rel
            target_code = elf.read_va(target, 8)
            if not (text_va <= target < text_end):
                errors.append(f"FAKE_OPS_THUNK target {target:#x}: outside text")
            elif target_code is not None and set(target_code) == {0xcc}:
                notes.append(f"FAKE_OPS_THUNK {thunk:#x} -> {target:#x}: target is INT3 padding")
            else:
                notes.append(f"FAKE_OPS_THUNK {thunk:#x} -> {target:#x}: E9 thunk verified")
    vals = {
        "STACK_CHK": probe["STACK_CHK"],
        "LOCKCLS": probe["LOCKCLS"],
        "SHMOPS": probe["SHMOPS"],
        "STACK_CHK": probe["STACK_CHK"],
    }
    # Parse static data addresses from the probe so the same layout checks apply.
    extra = parse_probe_static_addrs(probe_path)
    vals.update(extra)
    # STACK_CHK appears in P*_SIG; the extra parser has the rest.
    d_err, d_notes = _kernel_validate_data(elf, vals)
    errors.extend(d_err)
    notes.extend(d_notes)
    return {"ok": not errors, "errors": errors, "notes": notes,
            "probe": probe, "elf": str(elf_path)}


def parse_probe_static_addrs(probe_path: str | Path) -> dict[str, int]:
    text = Path(probe_path).read_text(encoding="utf-8")
    out: dict[str, int] = {}
    # Known static globals in probe files (some probes omit older copies).
    m = re.search(r"0xffffffff837c9e30n", text)
    if m:
        out["pidhashtbl"] = 0xffffffff837c9e30
    m = re.search(r"0xffffffff83d89294n", text)
    if m:
        out["dmap"] = 0xffffffff83d89294
    m = re.search(r"0xffffffff81c94064n", text)
    if m:
        out["security_flags"] = 0xffffffff81c94064
    m = re.search(r"0xffffffff83dea570n", text)
    if m:
        out["vmid"] = 0xffffffff83dea570
    m = re.search(r"0xffffffff80ef0000n", text)
    if m:
        out["kdata"] = 0xffffffff80ef0000
    return out


def _resolve_thunk(elf: ELFImage, thunk: int) -> int | None:
    raw = elf.read_va(thunk, 5)
    if not raw or raw[0] != 0xe9:
        return None
    return thunk + 5 + struct.unpack_from("<i", raw, 1)[0]


def _thunks_to(elf: ELFImage, target: int) -> list[int]:
    data = elf.text()
    text_va = elf.text_va()
    out = []
    for i in range(len(data) - 5):
        if data[i] != 0xe9:
            continue
        rel = struct.unpack_from("<i", data, i + 1)[0]
        if text_va + i + 5 + rel == target:
            after = data[i + 5] if i + 5 < len(data) else 0
            if after in (0xcc, 0x90) and (text_va + i) % 8 == 0:
                out.append(text_va + i)
    return out


def kernel_derive(elf_path: str, baseline_elf_path: str,
                  baseline_probe_path: str,
                  out_probe_path: str | None = None) -> dict:
    target = ELFImage(elf_path)
    base = ELFImage(baseline_elf_path)
    probe = parse_probe_constants(baseline_probe_path)
    matcher = SignatureMatcher()
    errors: list[str] = []
    notes: list[str] = []

    def transfer_or_semantic_ret1(base_va: int) -> int | None:
        va = matcher.transfer_va(base, base_va, target, 4, 24)
        if va is not None:
            return va
        # Semantic pattern used by 14.00/14.40/14.42 for RET1: return site
        # right after the call following the 4 lea/mov stack-setup sequence.
        t = target.text()
        start = 0
        hits = []
        while True:
            i = t.find(KERNEL_RET1_PATTERN_A, start)
            if i < 0:
                break
            start = i + 1
            post_off = i + len(KERNEL_RET1_PATTERN_A) + 4
            if t[post_off:post_off + len(KERNEL_RET1_POST)] == KERNEL_RET1_POST:
                hits.append(target.text_va() + post_off)
        return hits[0] if len(hits) == 1 else None

    ret1 = transfer_or_semantic_ret1(probe["RET1"])
    ret2 = matcher.transfer_va(base, probe["RET2"], target, 4, 24)
    if ret1 is None:
        errors.append("RET1 could not be uniquely located in target ELF")
    else:
        notes.append(f"RET1 -> {ret1:#x}")
    if ret2 is None:
        errors.append("RET2 could not be uniquely located in target ELF")
    else:
        notes.append(f"RET2 -> {ret2:#x}")

    base_thunk = probe["FAKE_OPS_THUNK"]
    fn_va = _resolve_thunk(base, base_thunk)
    new_thunk = None
    if fn_va is None:
        errors.append(f"baseline FAKE_OPS_THUNK {base_thunk:#x} is not an E9 thunk")
    else:
        # The 14.40/14.42 chmod-like target starts with a distinctive 16-insn
        # prologue; keep extending until the match is unique.
        fn_pat = None
        fn_mask = None
        for n in (8, 12, 16, 20, 24, 32):
            try:
                fn_pat, fn_mask = matcher.pattern_at(base, fn_va, n)
            except ValueError:
                continue
            hits = matcher.find_masked(target.text(), fn_pat, fn_mask)
            if len(hits) == 1:
                fn_target = target.text_va() + hits[0]
                candidates = _thunks_to(target, fn_target)
                if len(candidates) == 1:
                    new_thunk = candidates[0]
                elif candidates:
                    # Preserve relative ordering inside the thunk table.
                    base_candidates = _thunks_to(base, fn_va)
                    if base_thunk in base_candidates and len(base_candidates) == len(candidates):
                        new_thunk = candidates[base_candidates.index(base_thunk)]
                break
        if new_thunk is None:
            # Adjacent-version fallback: baseline thunk's target may be a tiny
            # stub (or change shape slightly); try a short signature + relation
            # to the baseline thunk address.
            for n in (4, 6):
                try:
                    fn_pat, fn_mask = matcher.pattern_at(base, fn_va, n)
                except ValueError:
                    break
                hits = matcher.find_masked(target.text(), fn_pat, fn_mask)
                if len(hits) == 1:
                    candidates = _thunks_to(target, target.text_va() + hits[0])
                    if len(candidates) == 1:
                        new_thunk = candidates[0]
                    break
        if new_thunk is None:
            errors.append("FAKE_OPS_THUNK target could not be uniquely located in target ELF")
        else:
            notes.append(f"FAKE_OPS_THUNK -> {new_thunk:#x} (target fn {fn_target:#x})")

    derived = dict(probe)
    if ret1 is not None:
        derived["RET1"] = ret1
    if ret2 is not None:
        derived["RET2"] = ret2
    if new_thunk is not None:
        derived["FAKE_OPS_THUNK"] = new_thunk

    # Validate inherited data constants against target ELF.
    static = parse_probe_static_addrs(baseline_probe_path)
    vals = {
        "STACK_CHK": derived["STACK_CHK"],
        "LOCKCLS": derived["LOCKCLS"],
        "SHMOPS": derived["SHMOPS"],
    }
    vals.update(static)
    d_err, d_notes = _kernel_validate_data(target, vals)
    errors.extend(d_err)
    notes.extend(d_notes)

    written = None
    if out_probe_path and not errors:
        text = Path(baseline_probe_path).read_text(encoding="utf-8")
        old_sig = re.search(
            r"const\s+P(1410|756)_SIG\s*=\s*\{[^}]*\};", text)
        if old_sig is None:
            errors.append("could not patch probe signature in output template")
        else:
            sig = (f"const P{old_sig.group(1)}_SIG = {{ STACK_CHK: 0x{derived['STACK_CHK']:x}n, "
                   f"RET1: 0x{derived['RET1']:x}n, RET2: 0x{derived['RET2']:x}n, "
                   f"LOCKCLS: 0x{derived['LOCKCLS']:x}n }};")
            text = text[:old_sig.start()] + sig + text[old_sig.end():]
        # Replace all occurrences of baseline thunk hex (SIG/comment/ops).
        old_hex = f"0x{base_thunk:x}"
        new_hex = f"0x{derived['FAKE_OPS_THUNK']:x}"
        text = text.replace(old_hex, new_hex)
        # Also replace baseline RET1/RET2 hex in the header comment only if any.
        if ret1 is not None:
            text = text.replace(f"0x{probe['RET1']:x}", f"0x{ret1:x}")
        if ret2 is not None:
            text = text.replace(f"0x{probe['RET2']:x}", f"0x{ret2:x}")
        Path(out_probe_path).write_text(text, encoding="utf-8")
        written = out_probe_path
        notes.append(f"wrote {out_probe_path}")

    return {"ok": not errors, "errors": errors, "notes": notes,
            "derived": derived, "wrote": written}


# ---------------------------------------------------------------------------
# WebKit profile verification/derivation

SIMPLE_BYTE_PATTERNS: dict[str, list[bytes]] = {
    "wk_pop_rax_ret": [b"\x58\xc3"],
    "wk_pop_rdi_ret": [b"\x5f\xc3"],
    "wk_pop_rsi_ret": [b"\x5e\xc3"],
    "wk_pop_rdx_ret": [b"\x5a\xc3"],
    "wk_pop_rcx_ret": [b"\x59\xc3"],
    "wk_pop_r8_ret": [b"\x41\x58\xc3"],
    "wk_pop_r9_ret": [b"\x41\x59\xc3", b"\x47\x59\xc3"],
    "wk_pop_r14_ret": [b"\x41\x5e\xc3"],
    "wk_pop_rsp_ret": [b"\x5c\xc3"],
    "wk_store_rax_ret": [b"\x48\x89\x07\xc3"],
    "wk_load_rax_rdi_ret": [b"\x48\x8b\x07\xc3"],
    "wk_mov_rax_ptr_rdi": [b"\x48\x8b\x07\xc3"],
    "wk_mov_rdi_rax": [b"\x48\x89\xc7\x48\x89\xf8\xc3"],
    "wk_mov_rdx_rax": [b"\x48\x89\xc2\xc3"],
    "wk_leave_ret": [b"\xc9\xc3"],
    "wk_ret_true": [b"\xb8\x01\x00\x00\x00\xc3"],
    "wk_pivot": [b"\x48\x89\xfc\xc3"],
    "wk_add_rax_rcx_ret": [b"\x48\x01\xc8\xc3"],
    "wk_push_rax_ret": [b"\x50\xc3"],
    "wk_jmp_rcx": [b"\xff\xe1"],
    "wk_capture": [bytes.fromhex(
        "488b374889e24889174889e74839f476124889f44831d24889164883c608")],
    "wk_function_slot2": [bytes.fromhex("488b47104885c07406488b7f08ffe0c3")],
}

WEBKIT_PATTERN_ALIASES = {
    "add_rax_rcx_ret": "wk_add_rax_rcx_ret",
    "push_rax_ret": "wk_push_rax_ret",
    "jmp_rcx": "wk_jmp_rcx",
    "wk_add_rax_rcx_ret": "wk_add_rax_rcx_ret",
    "wk_push_rax_ret": "wk_push_rax_ret",
    "wk_jmp_rcx": "wk_jmp_rcx",
}

WEBKIT_GOT_NIDS = {
    "wk_errno_got": ps5_nid("__error"),
    "wk_strerror_got": ps5_nid("strerror"),
}

WEBKIT_DATA_RELOC_KEYS = {
    "wk_client_ap",
    "wk_function_ap",
    "wk_fake_client_vtable",
    "vtable_css_font_accessor",
    "vtable_trivial_font_accessor",
}

# Keys that are offsets into libkernel/libc rather than WebKit.
LIBKERNEL_PROFILE_KEYS = {
    "lk_errno", "lk_getpid", "lk_notify", "lk_close", "lk_umtx_op", "lc_strerror",
}


def _find_pattern_hits(elf: ELFImage, patterns: list[bytes]) -> list[int]:
    text = elf.text()
    text_va = elf.text_va()
    hits: list[int] = []
    for pat in patterns:
        start = 0
        while True:
            i = text.find(pat, start)
            if i < 0:
                break
            hits.append(text_va + i)
            start = i + 1
    return sorted(set(hits))


def _choose_candidate(hits: list[int], baseline: int | None) -> int | None:
    if not hits:
        return None
    if baseline is not None:
        return min(hits, key=lambda x: (abs(x - baseline), x))
    return hits[0]


def webkit_verify(elf_path: str, profile_path: str,
                  block: str | None = None) -> dict:
    elf = ELFImage(elf_path)
    blocks = parse_js_blocks(profile_path)
    block_name, prof = select_profile_block(blocks, block)
    errors: list[str] = []
    notes: list[str] = []
    checked = 0
    for key, val in prof.items():
        if val is None:
            notes.append(f"{key}: null (runtime discovery/fallback)")
            continue
        canonical = WEBKIT_PATTERN_ALIASES.get(key, key)
        if canonical in SIMPLE_BYTE_PATTERNS:
            checked += 1
            pats = SIMPLE_BYTE_PATTERNS[canonical]
            raw = elf.read_va(val, max(len(p) for p in pats))
            if raw is None or not any(raw.startswith(p) for p in pats):
                errors.append(f"{key} {val:#x}: byte pattern mismatch ({raw.hex() if raw else 'unmapped'})")
            else:
                notes.append(f"{key} {val:#x}: byte pattern verified")
        elif key == "wk_ret" or key == "wk_client_font_property_changed":
            checked += 1
            raw = elf.read_va(val, 1)
            if raw != b"\xc3":
                errors.append(f"{key} {val:#x}: expected ret (c3), got {raw.hex() if raw else 'unmapped'}")
            else:
                notes.append(f"{key} {val:#x}: ret verified")
        elif key in WEBKIT_GOT_NIDS:
            checked += 1
            hits = elf.find_got_by_nid(WEBKIT_GOT_NIDS[key])
            if val not in hits:
                errors.append(f"{key} {val:#x}: NID {WEBKIT_GOT_NIDS[key]} reloc at {[hex(x) for x in hits]}")
            else:
                notes.append(f"{key} {val:#x}: GOT NID {WEBKIT_GOT_NIDS[key]} verified")
        elif key in WEBKIT_DATA_RELOC_KEYS:
            checked += 1
            if not elf.va_in_mem(val):
                errors.append(f"{key} {val:#x}: outside PT_LOAD memsz")
            elif not elf.relocs_at(val):
                errors.append(f"{key} {val:#x}: no relocation entry at address")
            else:
                rels = elf.relocs_at(val)
                notes.append(f"{key} {val:#x}: reloc {[(t, hex(a & ((1 << 64) - 1))) for t, a, _ in rels]}")
        elif key in LIBKERNEL_PROFILE_KEYS:
            notes.append(f"{key} {val:#x}: libkernel/libc offset (use libkernel-verify)")
        else:
            notes.append(f"{key} {val:#x}: no offline checker")
    return {"ok": not errors, "errors": errors, "notes": notes,
            "checked": checked, "block": block_name, "elf": str(elf_path)}


def _transfer_realloc_data_addr(base: ELFImage, target: ELFImage,
                                matcher: SignatureMatcher,
                                base_va: int) -> int | None:
    """Find the corresponding vtable/address-point using relocation slots.

    Each baseline slot points to a text function.  We locate candidate target
    equivalents by masked instruction matching, then require the same slot
    layout to exist at one aligned address in the target's relocation table.
    """
    slots = []
    for rel in base.relocations():
        off = rel[0]
        if base_va <= off < base_va + 0x40:
            rtype, addend, sym = rel[1], rel[2], rel[3]
            if rtype == 8 and sym == "":  # R_X86_64_RELATIVE: module-relative pointer
                addend &= (1 << 64) - 1
                if base.text_va() <= addend < base.text_va() + base.text_seg["filesz"]:
                    slots.append((off - base_va, addend))
    if len(slots) < 2:
        return None
    # Translate as many slots as possible to candidate target method RVAs.
    target_rel_by_off = target.relocations()
    rel_map: dict[int, list[tuple[int, int]]] = {}
    for off, rtype, addend, sym in target_rel_by_off:
        if rtype == 8 and sym == "":
            rel_map.setdefault(off, []).append((rtype, addend & ((1 << 64) - 1)))
    slot_candidates: list[tuple[int, set[int]]] = []
    for delta, addend in slots:
        cand_fn, _n = matcher.transfer_candidates(base, addend, target, 4, 96)
        if not cand_fn:
            continue
        # Keep up to 16 closest clones to bound the search.
        cand_fn = sorted(cand_fn, key=lambda x: (abs(x - addend), x))[:16]
        slot_candidates.append((delta, set(cand_fn)))
    if len(slot_candidates) < 2:
        return None
    # Restrict to target RELATIVE relocations whose addend is one of the
    # translated function candidates for each slot, then intersect by data VA.
    possible: set[int] | None = None
    for delta, fn_set in slot_candidates:
        data_vas = set()
        for off, vals in rel_map.items():
            if any(a in fn_set for _t, a in vals):
                cand = off - delta
                if cand >= 0 and cand % 8 == 0 and target.va_in_mem(cand):
                    data_vas.add(cand)
        if possible is None:
            possible = data_vas
        else:
            possible &= data_vas
        if not possible:
            break
    if not possible:
        return None
    # Verify every mapped slot at each surviving candidate.
    matches = []
    for cand in possible:
        ok = True
        for delta, fn_set in slot_candidates:
            vals = rel_map.get(cand + delta)
            if not vals or not any(a in fn_set for _t, a in vals):
                ok = False
                break
        if ok:
            matches.append(cand)
    matches = sorted(set(matches))
    if len(matches) == 1:
        return matches[0]
    if matches:
        return min(matches, key=lambda x: (abs(x - base_va), x))
    return None


def webkit_derive(elf_path: str, baseline_elf_path: str | None = None,
                  baseline_profile_path: str | list[str] | None = None,
                  block: str | None = None) -> dict:
    target = ELFImage(elf_path)
    base: ELFImage | None = ELFImage(baseline_elf_path) if baseline_elf_path else None
    base_vals: dict[str, int | None] = {}
    if baseline_profile_path:
        paths = baseline_profile_path if isinstance(baseline_profile_path, list) \
            else [baseline_profile_path]
        for profile_path in paths:
            blocks = parse_js_blocks(profile_path)
            # A requested block name may not exist in a companion profile
            # file (e.g. chain/profiles.js vs firmware/offsets/14.00.js);
            # if that file has a single block, use it.
            if block and block not in blocks and len(blocks) == 1:
                _, vals = next(iter(blocks.items()))
            else:
                _, vals = select_profile_block(blocks, block)
            base_vals.update(vals)
    baseline = {k: v for k, v in base_vals.items() if isinstance(v, int)}
    matcher = SignatureMatcher()
    errors: list[str] = []
    notes: list[str] = []
    out: dict[str, int | None] = {}

    # GOT slots are firmware-independent via NID relocation lookup.
    for key, nid in WEBKIT_GOT_NIDS.items():
        hits = target.find_got_by_nid(nid)
        if len(hits) == 1:
            out[key] = hits[0]
            notes.append(f"{key} -> {hits[0]:#x} (NID {nid})")
        else:
            errors.append(f"{key}: NID {nid} relocated {len(hits)} times: {[hex(x) for x in hits]}")

    # Simple gadgets: accept any semantically valid occurrence, preferring the
    # one closest to the baseline RVA when a baseline profile is present.
    for key, pats in SIMPLE_BYTE_PATTERNS.items():
        hits = _find_pattern_hits(target, pats)
        if not hits:
            # Nullable/optional keys in profiles are left unset.
            notes.append(f"{key}: pattern not found")
            continue
        aliases = [a for a, canonical in WEBKIT_PATTERN_ALIASES.items()
                   if canonical == key and a != key]
        base_for_choice = baseline.get(key)
        if base_for_choice is None:
            for alias in aliases:
                if alias in baseline:
                    base_for_choice = baseline[alias]
                    break
        chosen = _choose_candidate(hits, base_for_choice)
        out[key] = chosen
        for alias in aliases:
            out[alias] = chosen
        notes.append(f"{key} -> {chosen:#x} ({len(hits)} candidates)")
    # wk_ret is by convention pop_rax+1 (a bare ret) where available.
    if "wk_pop_rax_ret" in out and out["wk_pop_rax_ret"] is not None:
        ret_va = out["wk_pop_rax_ret"] + 1
        if target.read_va(ret_va, 1) == b"\xc3":
            out["wk_ret"] = ret_va
    if "wk_ret" in baseline and "wk_ret" not in out:
        hits = _find_pattern_hits(target, [b"\xc3"])
        chosen = _choose_candidate(hits, baseline.get("wk_ret"))
        if chosen is not None:
            out["wk_ret"] = chosen
    if "wk_client_font_property_changed" in baseline and "wk_ret" in out:
        out["wk_client_font_property_changed"] = out["wk_ret"]

    # Relocated data/address-point fields need a baseline binary for slot
    # matching.  Without one, leave them for explicit inspection.
    for key in WEBKIT_DATA_RELOC_KEYS:
        base_va = baseline.get(key)
        if base is None or base_va is None:
            notes.append(f"{key}: needs baseline ELF/profile for relocation-slot transfer")
            continue
        va = _transfer_realloc_data_addr(base, target, matcher, base_va)
        if va is None:
            errors.append(f"{key}: relocation-slot transfer failed")
        else:
            out[key] = va
            notes.append(f"{key} -> {va:#x} (relocation-slot transfer)")

    for key in LIBKERNEL_PROFILE_KEYS:
        if key in baseline:
            out[key] = baseline[key]
    return {"ok": not errors, "errors": errors, "notes": notes, "derived": out}


# ---------------------------------------------------------------------------
# libkernel NID verification

LIBKERNEL_SYMBOLS = {
    "lk_errno": "__error",
    "lk_getpid": "getpid",
    "lk_notify": "sceKernelSendNotificationRequest",
    # lk_close is the raw syscall stub exported as _close (stub entry at
    # 0x1c500 in 14.00; lk_close+7 is the syscall instruction).
    "lk_close": "_close",
    "lk_umtx_op": "_umtx_op",
}


def libkernel_derive(elf_path: str) -> dict:
    elf = ELFImage(elf_path)
    exports = elf.exports_by_nid()
    out: dict[str, int | None] = {}
    errors: list[str] = []
    notes: list[str] = []
    for key, name in LIBKERNEL_SYMBOLS.items():
        nid = ps5_nid(name)
        if nid in exports:
            out[key] = exports[nid]
            notes.append(f"{key} -> {exports[nid]:#x} ({name} export NID {nid})")
        else:
            errors.append(f"{key}: {name} NID {nid} not exported")
    return {"ok": not errors, "errors": errors, "notes": notes, "derived": out}


def libkernel_verify(elf_path: str, profile_path: str,
                     block: str | None = None) -> dict:
    elf = ELFImage(elf_path)
    blocks = parse_js_blocks(profile_path)
    block_name, prof = select_profile_block(blocks, block)
    errors: list[str] = []
    notes: list[str] = []
    derived = libkernel_derive(elf_path)["derived"]
    for key, name in LIBKERNEL_SYMBOLS.items():
        if key not in prof:
            continue
        expected = prof[key]
        actual = derived.get(key)
        if expected != actual:
            errors.append(f"{key}: profile {expected:#x} != ELF {actual:#x}" if actual is not None
                          else f"{key}: {name} missing in ELF")
        else:
            notes.append(f"{key} {expected:#x}: NID {ps5_nid(name)} verified")
    return {"ok": not errors, "errors": errors, "notes": notes,
            "block": block_name, "elf": str(elf_path)}


# ---------------------------------------------------------------------------
# Inventory of unpacked PUP trees


def inventory(root: str) -> dict:
    rootp = Path(root)
    versions: dict[str, dict] = {}
    for ver_dir in sorted(p for p in rootp.iterdir() if p.is_dir() and p.name.startswith("14.")):
        pup = ver_dir / "PS5UPDATE.PUP"
        if not pup.is_file():
            continue
        versions[ver_dir.name] = {
            "pup": str(pup), "pup_size": pup.stat().st_size,
            "runs": [],
        }
    for run in sorted((rootp / "lan" / "runs").glob("*")):
        ext = run / "extracted" / "PS5_PUP_PS5UPDATE1"
        if not ext.is_dir():
            continue
        # Match a firmware version from the run name (e.g. 14.42-from-...).
        m = re.match(r"(14\.\d+)", run.name)
        ver = m.group(1) if m else ""
        key_files = {}
        for name in ("libSceNKWebKit.sprx", "libkernel_web.sprx", "libkernel_sys.sprx", "libSceNet.sprx"):
            hits = list(ext.glob(f"exfat/**/{name}"))
            for p in hits[:2]:
                head = p.read_bytes()[:4]
                kind = "ELF" if head == b"\x7fELF" else "SELF" if head == b"\x54\x14\xf5\xee" else "other"
                key_files[str(p.relative_to(ext))] = {"size": p.stat().st_size, "kind": kind}
        roots = []
        exfat = ext / "exfat"
        if exfat.is_dir():
            for r in sorted(exfat.iterdir()):
                if r.is_dir() and r.name.startswith("rootfs"):
                    roots.append((r.name, sum(1 for _ in r.rglob("*") if _.is_file())))
        kernel = ext / "5_kernel.bin"
        k_info = None
        if kernel.is_file():
            head = kernel.read_bytes()[:16]
            k_info = {"size": kernel.stat().st_size, "head": head.hex(),
                      "kind": "ELF" if head[:4] == b"\x7fELF" else "opaque"}
        entry = {
            "run": run.name, "path": str(ext), "roots": roots,
            "key_files": key_files, "kernel": k_info,
        }
        if ver:
            versions.setdefault(ver, {"runs": []})["runs"].append(entry)
        else:
            versions.setdefault("unknown", {"runs": []})["runs"].append(entry)
    # Also record plaintext decrypted files dropped by manual work.
    decrypted = []
    decdir = rootp / "lan"
    for p in sorted(decdir.glob("**/*.sprx")):
        if p.is_file() and p.read_bytes()[:4] == b"\x7fELF":
            decrypted.append({"path": str(p), "size": p.stat().st_size})
    return {"root": str(rootp), "versions": versions, "plaintext_sprx": decrypted}


# ---------------------------------------------------------------------------
# CLI


def print_result(res: dict) -> None:
    for note in res.get("notes", []):
        print("  " + note)
    for err in res.get("errors", []):
        print("  ERROR: " + err)
    print("OK" if res.get("ok") else "FAIL")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("kernel-verify")
    p.add_argument("--elf", required=True)
    p.add_argument("--probe", required=True)

    p = sub.add_parser("kernel-derive")
    p.add_argument("--elf", required=True)
    p.add_argument("--baseline-elf", required=True)
    p.add_argument("--baseline-probe", required=True)
    p.add_argument("--out-probe")

    p = sub.add_parser("webkit-verify")
    p.add_argument("--elf", required=True)
    p.add_argument("--profile", required=True)
    p.add_argument("--block")

    p = sub.add_parser("webkit-derive")
    p.add_argument("--elf", required=True)
    p.add_argument("--baseline-elf")
    p.add_argument("--baseline-profile", action="append",
                   help="baseline profile JS (repeatable to merge files)")
    p.add_argument("--block")

    p = sub.add_parser("libkernel-verify")
    p.add_argument("--elf", required=True)
    p.add_argument("--profile", required=True)
    p.add_argument("--block")

    p = sub.add_parser("libkernel-derive")
    p.add_argument("--elf", required=True)

    p = sub.add_parser("inventory")
    p.add_argument("--root", required=True)

    p = sub.add_parser("all")
    p.add_argument("--kernel-elf")
    p.add_argument("--kernel-probe")
    p.add_argument("--baseline-kernel-elf")
    p.add_argument("--baseline-kernel-probe")
    p.add_argument("--webkit-elf")
    p.add_argument("--webkit-profile")
    p.add_argument("--webkit-block")
    p.add_argument("--libkernel-elf")
    p.add_argument("--libkernel-profile")
    p.add_argument("--libkernel-block")
    p.add_argument("--firmware-root")

    args = ap.parse_args(argv)
    if args.cmd == "kernel-verify":
        res = kernel_verify(args.elf, args.probe)
        print(f"kernel-verify {args.elf} vs {args.probe}")
        print_result(res)
        return 0 if res["ok"] else 1
    if args.cmd == "kernel-derive":
        res = kernel_derive(args.elf, args.baseline_elf, args.baseline_probe,
                            args.out_probe)
        print(f"kernel-derive {args.elf} from {args.baseline_elf}")
        print_result(res)
        if res.get("derived"):
            print("  derived:", json.dumps(res["derived"], sort_keys=True))
        return 0 if res["ok"] else 1
    if args.cmd == "webkit-verify":
        res = webkit_verify(args.elf, args.profile, args.block)
        print(f"webkit-verify {args.elf} vs {args.profile} [{res['block']}]")
        print_result(res)
        return 0 if res["ok"] else 1
    if args.cmd == "webkit-derive":
        res = webkit_derive(args.elf, args.baseline_elf, args.baseline_profile,
                            args.block)
        print(f"webkit-derive {args.elf}")
        print_result(res)
        print("  derived:", json.dumps(res["derived"], sort_keys=True))
        return 0 if res["ok"] else 1
    if args.cmd == "libkernel-verify":
        res = libkernel_verify(args.elf, args.profile, args.block)
        print(f"libkernel-verify {args.elf} vs {args.profile} [{res['block']}]")
        print_result(res)
        return 0 if res["ok"] else 1
    if args.cmd == "libkernel-derive":
        res = libkernel_derive(args.elf)
        print(f"libkernel-derive {args.elf}")
        print_result(res)
        print("  derived:", json.dumps(res["derived"], sort_keys=True))
        return 0 if res["ok"] else 1
    if args.cmd == "inventory":
        res = inventory(args.root)
        print(json.dumps(res, indent=2, sort_keys=True))
        return 0
    if args.cmd == "all":
        rc = 0
        if args.kernel_elf and args.kernel_probe:
            res = kernel_verify(args.kernel_elf, args.kernel_probe)
            print(f"=== kernel-verify {args.kernel_elf}")
            print_result(res); rc |= 0 if res["ok"] else 1
            if args.baseline_kernel_elf and args.baseline_kernel_probe:
                res = kernel_derive(args.kernel_elf, args.baseline_kernel_elf,
                                    args.baseline_kernel_probe)
                print(f"=== kernel-derive {args.kernel_elf}")
                print_result(res); rc |= 0 if res["ok"] else 1
        if args.webkit_elf and args.webkit_profile:
            res = webkit_verify(args.webkit_elf, args.webkit_profile, args.webkit_block)
            print(f"=== webkit-verify {args.webkit_elf}")
            print_result(res); rc |= 0 if res["ok"] else 1
        if args.libkernel_elf and args.libkernel_profile:
            res = libkernel_verify(args.libkernel_elf, args.libkernel_profile,
                                   args.libkernel_block)
            print(f"=== libkernel-verify {args.libkernel_elf}")
            print_result(res); rc |= 0 if res["ok"] else 1
        if args.firmware_root:
            res = inventory(args.firmware_root)
            print("=== inventory")
            print(json.dumps(res, indent=2, sort_keys=True))
        return rc
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
