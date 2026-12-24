"""Offline tests for payload_catalog.py (run: python3 -m unittest discover tests)."""

import hashlib
import io
import json
import os
import shutil
import tempfile
import unittest
from unittest import mock

from payload_catalog import CatalogError, PayloadCatalog, verify_file

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def sha(data):
    return hashlib.sha256(data).hexdigest()


class FakeResponse:
    def __init__(self, data):
        self.data = io.BytesIO(data)
        self.reads = 0

    def read(self, size):
        return self.data.read(size)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class PayloadCatalogTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="payload-catalog-test-")
        self.root = os.path.join(self.tmp, "root")
        os.makedirs(os.path.join(self.root, "payloads"))
        self.payload_bytes = b"\x7fELF-test-payload"
        with open(os.path.join(self.root, "tool.elf"), "wb") as fp:
            fp.write(self.payload_bytes)
        self.catalog_path = os.path.join(self.root, "payloads", "catalog.json")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def write_catalog(self, payloads):
        with open(self.catalog_path, "w", encoding="utf-8") as fp:
            json.dump({"payloads": payloads}, fp)

    def entry(self, **overrides):
        entry = {
            "id": "tool",
            "name": "Tool",
            "description": "Test tool",
            "category": "utilities",
            "source": "https://example.com/tool",
            "license": "MIT",
            "file": "tool.elf",
            "size": len(self.payload_bytes),
            "sha256": sha(self.payload_bytes),
        }
        entry.update(overrides)
        return entry

    def test_repository_catalog_is_valid(self):
        catalog = PayloadCatalog(ROOT)
        entries = catalog.load()
        ids = {entry["id"] for entry in entries}
        self.assertIn("payload-manager", ids)
        self.assertIn("kstuff", ids)
        for expected in ("shadowmountplus", "orbit-store", "recompstore-installer", "mount-retro"):
            self.assertIn(expected, ids)
        packages = {entry["id"] for entry in entries if entry["type"] == "package"}
        for expected in ("prospero-store", "retroarch", "recompstore-app", "eglantineps5", "mariachii", "orbit-store-app"):
            self.assertIn(expected, packages)
        public = catalog.public_list()
        for item in public:
            self.assertIn("type", item)
            if item["type"] == "package":
                self.assertIn("filename", item)
            self.assertNotIn("file", item)
            self.assertNotIn("url", item)

    def test_resolve_local_verifies_file(self):
        self.write_catalog([self.entry()])
        catalog = PayloadCatalog(self.root)
        path, entry = catalog.resolve("tool")
        self.assertEqual(path, os.path.realpath(os.path.join(self.root, "tool.elf")))
        self.assertEqual(entry["id"], "tool")
        self.assertTrue(verify_file(path, len(self.payload_bytes), sha(self.payload_bytes)))

    def test_corrupt_local_file_is_rejected(self):
        self.write_catalog([self.entry()])
        with open(os.path.join(self.root, "tool.elf"), "ab") as fp:
            fp.write(b"x")
        catalog = PayloadCatalog(self.root)
        with self.assertRaisesRegex(CatalogError, "SHA-256"):
            catalog.resolve("tool")

    def test_rejects_traversal_and_bad_fields(self):
        bad_entries = [
            self.entry(file="../outside.elf"),
            self.entry(file="/tmp/absolute.elf"),
            self.entry(sha256="0" * 63),
            self.entry(size=0),
            self.entry(category="misc"),
            self.entry(url="http://example.com/tool.elf"),
        ]
        for entry in bad_entries:
            with self.subTest(entry=entry):
                self.write_catalog([entry])
                with self.assertRaises(CatalogError):
                    PayloadCatalog(self.root).load()

    def test_package_validation(self):
        entry = self.entry(type="package", filename="PPSA99177.ffpkg", target="/data/homebrew/PPSA99177.ffpkg", url="https://example.com/x.zip", version="v1")
        entry.pop("file")
        self.write_catalog([entry])
        catalog = PayloadCatalog(self.root)
        public = catalog.public_list()
        self.assertEqual(public[0]["type"], "package")
        self.assertEqual(public[0]["filename"], "PPSA99177.ffpkg")
        self.assertEqual(public[0]["target"], "/data/homebrew/PPSA99177.ffpkg")
        bad = dict(entry, filename="../evil.zip")
        self.write_catalog([bad])
        with self.assertRaises(CatalogError):
            PayloadCatalog(self.root).load()
        missing = dict(entry)
        missing.pop("filename")
        self.write_catalog([missing])
        with self.assertRaises(CatalogError):
            PayloadCatalog(self.root).load()

    def test_package_previous_versions_and_content_version(self):
        entry = self.entry(type="package", filename="old.zip", target="/data/homebrew/PPSA99177",
                           url="https://example.com/new.zip", version="v2", content_version="01.000.002",
                           previous_versions=[{
                               "version": "v1",
                               "content_version": "01.000.001",
                               "filename": "old-1.zip",
                               "url": "https://example.com/old-1.zip",
                               "size": 10,
                               "sha256": "1" * 64,
                           }])
        entry.pop("file")
        self.write_catalog([entry])
        catalog = PayloadCatalog(self.root)
        loaded = catalog.load()[0]
        self.assertEqual(loaded["content_version"], "01.000.002")
        self.assertEqual(loaded["previous_versions"][0]["version"], "v1")
        public = catalog.public_list()[0]
        self.assertEqual(public["content_version"], "01.000.002")
        self.assertEqual(public["previous_versions"][0]["version"], "v1")
        self.assertNotIn("url", public["previous_versions"][0])
        bad_cases = [
            [dict(entry, previous_versions=[{"version": "v2", "url": "https://example.com/old.zip", "size": 1, "sha256": "1" * 64}])],
            [dict(entry, previous_versions=[{"version": "v1", "url": "http://example.com/old.zip", "size": 1, "sha256": "1" * 64}])],
            [dict(entry, previous_versions=[{"version": "v1", "url": "https://example.com/old.zip", "size": 0, "sha256": "1" * 64}])],
            [dict(entry, content_version="1.0.0")],
        ]
        for bad in bad_cases:
            with self.subTest(bad=bad):
                self.write_catalog(bad)
                with self.assertRaises(CatalogError):
                    PayloadCatalog(self.root).load()

    def test_resolve_previous_version_entry(self):
        old = b"previous-package-bytes"
        entry = self.entry(type="package", filename="new.zip", target="/data/homebrew/PPSA99177",
                           url="https://example.com/new.zip", version="v2", content_version="01.000.002",
                           previous_versions=[{
                               "version": "v1",
                               "content_version": "01.000.001",
                               "filename": "old.zip",
                               "url": "https://example.com/old.zip",
                               "size": len(old),
                               "sha256": sha(old),
                           }])
        entry.pop("file")
        self.write_catalog([entry])
        catalog = PayloadCatalog(self.root)
        loaded = catalog.load()[0]
        chosen = dict(loaded)
        chosen.update(loaded["previous_versions"][0])
        with mock.patch("payload_catalog.urllib.request.urlopen", lambda request, timeout=0: FakeResponse(old)):
            path, resolved = catalog.resolve_entry(chosen)
        self.assertEqual(resolved["version"], "v1")
        self.assertTrue(verify_file(path, len(old), sha(old)))

    def test_rejects_file_and_url_both(self):
        self.write_catalog([self.entry(file="tool.elf", url="https://example.com/tool.elf", version="v1")])
        with self.assertRaises(CatalogError):
            PayloadCatalog(self.root).load()

    def test_rejects_duplicate_ids(self):
        self.write_catalog([self.entry(), self.entry()])
        with self.assertRaisesRegex(CatalogError, "duplicate"):
            PayloadCatalog(self.root).load()

    def test_download_verifies_and_caches(self):
        remote = b"\x7fELF-remote"
        self.write_catalog([{
            "id": "remote",
            "name": "Remote",
            "description": "Remote tool",
            "category": "networking",
            "source": "https://example.com/remote",
            "url": "https://example.com/remote/releases/v1/remote.elf",
            "version": "v1.0",
            "size": len(remote),
            "sha256": sha(remote),
        }])
        catalog = PayloadCatalog(self.root)
        calls = []

        def fake_urlopen(request, timeout=0):
            calls.append((request.full_url, timeout))
            return FakeResponse(remote)

        with mock.patch("payload_catalog.urllib.request.urlopen", fake_urlopen):
            path, entry = catalog.resolve("remote")
            self.assertTrue(verify_file(path, len(remote), sha(remote)))
            self.assertEqual(len(calls), 1)
            # Second resolve uses the verified cache, not the network.
            path2, _ = catalog.resolve("remote")
            self.assertEqual(path2, path)
            self.assertEqual(len(calls), 1)
        self.assertTrue(path.startswith(os.path.join(self.root, "cache", "payloads")))

    def test_download_rejects_bad_hash_and_removes_partial(self):
        remote = b"\x7fELF-remote"
        self.write_catalog([{
            "id": "remote",
            "name": "Remote",
            "description": "Remote tool",
            "category": "networking",
            "source": "https://example.com/remote",
            "url": "https://example.com/remote/releases/v1/remote.elf",
            "version": "v1.0",
            "size": len(remote),
            "sha256": sha(b"different"),
        }])
        catalog = PayloadCatalog(self.root, cache_dir=os.path.join(self.root, "cache"))
        with mock.patch("payload_catalog.urllib.request.urlopen", lambda request, timeout=0: FakeResponse(remote)):
            with self.assertRaisesRegex(CatalogError, "SHA-256"):
                catalog.resolve("remote")
        self.assertEqual(os.listdir(os.path.join(self.root, "cache")), [])

    def test_download_rejects_oversize_stream(self):
        remote = b"too-big"
        self.write_catalog([{
            "id": "remote",
            "name": "Remote",
            "description": "Remote tool",
            "category": "networking",
            "source": "https://example.com/remote",
            "url": "https://example.com/remote/releases/v1/remote.elf",
            "version": "v1.0",
            "size": 2,
            "sha256": sha(remote[:2]),
        }])
        catalog = PayloadCatalog(self.root, cache_dir=os.path.join(self.root, "cache"))
        with mock.patch("payload_catalog.urllib.request.urlopen", lambda request, timeout=0: FakeResponse(remote)):
            with self.assertRaisesRegex(CatalogError, "exceeded"):
                catalog.resolve("remote")

    def test_unknown_payload(self):
        self.write_catalog([self.entry()])
        with self.assertRaisesRegex(CatalogError, "unknown payload"):
            PayloadCatalog(self.root).resolve("missing")

    def test_lzma_fallback_unpacks_bootstrapper_style_entry(self):
        import lzma

        unpacked = b"\x7fELF-unpacked-data" * 100
        os.unlink(os.path.join(self.root, "tool.elf"))
        with open(os.path.join(self.root, "tool.elf.lzma"), "wb") as fp:
            fp.write(lzma.compress(unpacked))
        self.write_catalog([self.entry(size=len(unpacked), sha256=sha(unpacked))])
        catalog = PayloadCatalog(self.root)
        path, _ = catalog.resolve("tool")
        self.assertTrue(os.path.isfile(path))
        with open(path, "rb") as fp:
            self.assertEqual(fp.read(), unpacked)


if __name__ == "__main__":
    unittest.main()
