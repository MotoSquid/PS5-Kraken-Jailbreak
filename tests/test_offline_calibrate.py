"""Offline tests for scripts/offline_calibrate.py (stdlib + capstone only)."""
import struct
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import offline_calibrate as oc  # noqa: E402


class NidTests(unittest.TestCase):
    def test_known_ps5_nids(self):
        self.assertEqual(oc.ps5_nid("__error"), "9BcDykPmo1I")
        self.assertEqual(oc.ps5_nid("getpid"), "HoLVWNanBBc")
        self.assertEqual(oc.ps5_nid("sceKernelSendNotificationRequest"), "zl7hupSO0C0")
        self.assertEqual(oc.ps5_nid("_close"), "NNtFaKJbPt0")
        self.assertEqual(oc.ps5_nid("strerror"), "RIa6GnWp+iU")


class JsParsingTests(unittest.TestCase):
    def test_parse_js_blocks_and_comments(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "profile.js"
            p.write_text(
                "// header comment\n"
                "const OFFSETS = {\n"
                "  wk_ret: 0x1234,\n"
                "  wk_pop_rax_ret: 0x1233, // inline\n"
                "  wk_opt: null,\n"
                "  lk_errno: 0xf890,\n"
                "};\n",
                encoding="utf-8",
            )
            blocks = oc.parse_js_blocks(p)
            self.assertEqual(blocks["OFFSETS"]["wk_ret"], 0x1234)
            self.assertEqual(blocks["OFFSETS"]["wk_pop_rax_ret"], 0x1233)
            self.assertIsNone(blocks["OFFSETS"]["wk_opt"])
            self.assertEqual(blocks["OFFSETS"]["lk_errno"], 0xf890)

    def test_parse_probe_constants(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "probe.js"
            p.write_text(
                "const P1410_SIG = { STACK_CHK: 0xffffffff83b5c310n, "
                "RET1: 0xffffffff80d08650n, RET2: 0xffffffff809e3db7n, "
                "LOCKCLS: 0xffffffff8277d910n };\n"
                "const P1410_SHMOPS = 0xffffffff8277fc98n;\n"
                "p1410PutU64(page24, P1410_FAKE_OPS + 0x40, "
                "BigInt.asUintN(64, 0xffffffff804753e8n + q.slide));\n",
                encoding="utf-8",
            )
            got = oc.parse_probe_constants(p)
            self.assertEqual(got["STACK_CHK"], 0xffffffff83b5c310)
            self.assertEqual(got["RET1"], 0xffffffff80d08650)
            self.assertEqual(got["RET2"], 0xffffffff809e3db7)
            self.assertEqual(got["LOCKCLS"], 0xffffffff8277d910)
            self.assertEqual(got["SHMOPS"], 0xffffffff8277fc98)
            self.assertEqual(got["FAKE_OPS_THUNK"], 0xffffffff804753e8)


class MaskedMatchTests(unittest.TestCase):
    def test_wildcard_bytes(self):
        md = oc.SignatureMatcher()
        # 48 8b 07 <4 wildcard bytes> 48 85 ff
        pat = bytes.fromhex("488b07000000004885ff")
        mask = bytes([1, 1, 1, 0, 0, 0, 0, 1, 1, 1])
        target = bytes.fromhex("aaaa488b07123456784885ffbbbb")
        self.assertEqual(md.find_masked(target, pat, mask), [2])
        bad = bytes.fromhex("aaaa488b0712345678488500bbbb")
        self.assertEqual(md.find_masked(bad, pat, mask), [])

    def test_synthetic_elf_relocations_and_exports(self):
        # Minimal synthetic ELF with one PT_LOAD and dynamic symbol/reloc tables.
        data = bytearray(0x3000)
        ehdr = struct.pack(
            "<16sHHIQQQIHHHHHH",
            b"\x7fELF\x02\x01\x01\x09" + b"\x00" * 8,
            3, 62, 1, 0, 64, 0, 0, 64, 56, 2, 0, 0, 0,
        )
        data[0:64] = ehdr
        # PT_LOAD: always maps file offset 0x1000..0x3000 at VA 0x1000.
        data[64:64 + 56] = struct.pack(
            "<IIQQQQQQ", 1, 7, 0x1000, 0x1000, 0x1000, 0x2000, 0x2000, 0x1000)
        # PT_DYNAMIC at file offset 0x1800 (VA 0x1800).
        data[64 + 56:64 + 112] = struct.pack(
            "<IIQQQQQQ", 2, 6, 0x1800, 0x1800, 0x1800, 0x100, 0x100, 8)
        # Strings.
        err_name = b"9BcDykPmo1I#I#A"
        pid_name = b"HoLVWNanBBc#I#A"
        strtab = b"\x00" + err_name + b"\x00" + pid_name + b"\x00"
        data[0x1500:0x1500 + len(strtab)] = strtab
        # Symbols: index 1 exports __error at 0x123; index 2 getpid at 0x456.
        def sym(name_off, value):
            return struct.pack("<IBBHQQ", name_off, 0x12, 0, 1, value, 0)
        data[0x1300:0x1300 + 24] = b"\x00" * 24
        data[0x1318:0x1318 + 24] = sym(1, 0x123)
        data[0x1330:0x1330 + 24] = sym(1 + len(err_name) + 1, 0x456)
        # RELA (type 8) and JMPREL (type 7, __error symbol).
        data[0x1600:0x1600 + 24] = struct.pack("<QQq", 0x1200, 8, 0x100)
        data[0x1620:0x1620 + 24] = struct.pack("<QQq", 0x1900, (1 << 32) | 7, 0)
        # Dynamic table.
        dyn = [
            (6, 0x1300), (5, 0x1500), (11, 24),
            (7, 0x1600), (8, 24), (9, 24),
            (23, 0x1620), (2, 24), (0, 0),
        ]
        for i, (tag, val) in enumerate(dyn):
            data[0x1800 + i * 16:0x1800 + i * 16 + 16] = struct.pack("<qQ", tag, val)
        with tempfile.NamedTemporaryFile(suffix=".elf") as f:
            f.write(data)
            f.flush()
            elf = oc.ELFImage(f.name)
            self.assertEqual(elf.exports_by_nid()["9BcDykPmo1I"], 0x123)
            self.assertEqual(elf.exports_by_nid()["HoLVWNanBBc"], 0x456)
            self.assertIn(0x1900, elf.find_got_by_nid("9BcDykPmo1I"))
            self.assertEqual(elf.relocs_at(0x1200)[0][0], 8)


if __name__ == "__main__":
    unittest.main()
