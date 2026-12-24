"""Integration tests for the console-saved payload endpoints with mock 9021/9049."""

import hashlib
import json
import os
import socket
import ssl
import subprocess
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOST = "127.0.0.1"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def free_port():
    sock = socket.socket()
    sock.bind((HOST, 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


class MockConsole:
    """Fake elfldr (9021) + files helper (9049)."""

    def __init__(self):
        self.files = {}
        self.save_requests = []
        self.http_requests = []
        self.icon_state = "not installed"
        self.homebrew = set()
        self.versions = {}
        self.hashes = {}
        self.catalog_path = None
        self.running = False
        self.listeners = []
        self.threads = []

    def start(self):
        self.running = True
        for port, handler in ((9021, self._elfldr), (9049, self._helper)):
            sock = socket.socket()
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind((HOST, port))
            sock.listen(8)
            sock.settimeout(0.2)
            self.listeners.append(sock)
            thread = threading.Thread(target=self._accept, args=(sock, handler), daemon=True)
            thread.start()
            self.threads.append(thread)

    def stop(self):
        self.running = False
        for sock in self.listeners:
            try:
                sock.close()
            except OSError:
                pass
        for thread in self.threads:
            thread.join(timeout=2)

    def _accept(self, sock, handler):
        while self.running:
            try:
                conn, _ = sock.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            threading.Thread(target=handler, args=(conn,), daemon=True).start()

    def _elfldr(self, conn):
        conn.settimeout(0.2)
        data = bytearray()
        try:
            while True:
                chunk = conn.recv(65536)
                if not chunk:
                    break
                data.extend(chunk)
                if data.startswith(b"GET "):
                    # HTTP request ends at \r\n\r\n.
                    if b"\r\n\r\n" not in data:
                        continue
                    break
                # Raw elfldr send: wait for short idle instead of EOF.
                conn.settimeout(0.12)
        except (socket.timeout, ConnectionResetError):
            pass
        if data:
            if data.startswith(b"GET "):
                first = data.split(b"\r\n", 1)[0].decode("utf-8", "replace")
                self.http_requests.append(first)
                body = b"saved payload output\n"
                response = (b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: " +
                            str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n" + body)
                try:
                    conn.sendall(response)
                except OSError:
                    pass
            else:
                try:
                    conn.sendall(b"raw payload output\n")
                except OSError:
                    pass
        try:
            conn.close()
        except OSError:
            pass

    def _helper(self, conn):
        conn.settimeout(1.0)
        line = bytearray()
        try:
            while not line.endswith(b"\n"):
                chunk = conn.recv(1)
                if not chunk:
                    break
                line.extend(chunk)
        except (socket.timeout, ConnectionResetError):
            pass
        text = line.decode("utf-8", "replace").strip()
        reply = b""
        if text == "LIST":
            lines = ["OK %d" % len(self.files)]
            for name, (size, digest) in sorted(self.files.items()):
                lines.append("FILE %s %d %s" % (name, size, digest))
            lines.append("END")
            reply = ("\n".join(lines) + "\n").encode()
        elif text.startswith("SAVE "):
            parts = text.split()
            if len(parts) != 4:
                reply = b"ERROR expected SAVE\n"
            else:
                _, name, size_text, expected = parts
                size = int(size_text)
                data = bytearray()
                conn.settimeout(2.0)
                while len(data) < size:
                    chunk = conn.recv(min(65536, size - len(data)))
                    if not chunk:
                        break
                    data.extend(chunk)
                data = bytes(data)
                self.save_requests.append((name, len(data), sha(data), expected))
                if len(data) == size and sha(data) == expected:
                    self.files[name] = (size, expected)
                    reply = ("OK saved %s %d\n" % (name, size)).encode()
                else:
                    reply = b"ERROR hash mismatch\n"
        elif text.startswith("DELETE "):
            name = text.split(None, 1)[1]
            deleted = 1 if self.files.pop(name, None) is not None else 0
            reply = ("OK deleted %d\n" % deleted).encode()
        elif text.startswith("STAT "):
            rel = text[5:]
            reply = ("OK 1 0\n" if rel in self.homebrew else "OK 0\n").encode()
        elif text.startswith("VERSION "):
            rel = text[8:]
            reply = (("OK %s\n" % self.versions[rel]) if rel in self.versions else "OK 0\n").encode()
        elif text.startswith("HASH "):
            rel = text[5:]
            value = self.hashes.get(rel)
            if value is None:
                reply = b"OK 0\n"
            elif isinstance(value, tuple):
                reply = ("OK 1 %d %s\n" % (value[0], value[1])).encode()
            else:
                reply = ("OK 1 1 %s\n" % value).encode()
        elif text.startswith("RMTREE "):
            rel = text[7:]
            self.homebrew = {path for path in self.homebrew if path != rel and not path.startswith(rel + "/")}
            reply = b"OK removed\n"
        elif text == "ICON_STATUS":
            reply = ("OK %s\n" % self.icon_state).encode()
        elif text == "ICON_INSTALL":
            self.icon_state = "installed"
            reply = b"OK installed\n"
        elif text == "ICON_REMOVE":
            self.icon_state = "not installed"
            reply = b"OK removed\n"
        elif text == "QUIT":
            reply = b"OK bye\n"
        elif text:
            reply = b"ERROR unknown command\n"
        if reply:
            try:
                conn.sendall(reply)
            except OSError:
                pass
        try:
            conn.close()
        except OSError:
            pass


def request(url, data=None, timeout=20):
    context = ssl._create_unverified_context()
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=context) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            body = exc.read().decode("utf-8", "replace")
        finally:
            exc.close()
        try:
            parsed = json.loads(body)
        except ValueError:
            parsed = {"raw": body}
        return exc.code, parsed


class SavedPayloadHostTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not os.path.isfile(os.path.join(ROOT, "artifacts", "inkjet-files", "inkjet-files.elf")):
            raise unittest.SkipTest("inkjet-files.elf not built; run make -C artifacts/inkjet-files")
        cls.mock = MockConsole()
        try:
            cls.mock.start()
        except OSError as exc:
            raise unittest.SkipTest("mock console ports unavailable: %s" % exc)
        import tempfile
        with open(os.path.join(ROOT, "payloads", "catalog.json"), encoding="utf-8") as fp:
            catalog_data = json.load(fp)
        for item in catalog_data["payloads"]:
            if item.get("id") == "eglantineps5":
                item["previous_versions"] = [{
                    "version": "v1.000.003",
                    "content_version": "01.000.003",
                    "filename": "EglantinePS5-v1.000.003-14.00-libcfix.zip",
                    "url": "https://example.com/EglantinePS5-v1.000.003-14.00-libcfix.zip",
                    "size": 10,
                    "sha256": "1" * 64,
                }]
        fd, cls.temp_catalog = tempfile.mkstemp(prefix="inkjet-test-catalog-", suffix=".json")
        with os.fdopen(fd, "w", encoding="utf-8") as fp:
            json.dump(catalog_data, fp)
        cls.port = free_port()
        cls.log = open("/tmp/opencode-payload-saved-test.log", "w+")
        env = dict(os.environ)
        env["INKJET_REMOTE_CATALOG_URL"] = "off"
        if cls.temp_catalog:
            env["INKJET_CATALOG_PATH"] = cls.temp_catalog
        cls.proc = subprocess.Popen(
            [sys.executable, "host.py", "--port", str(cls.port), "--no-dns", "--ps5", HOST],
            cwd=ROOT, stdout=cls.log, stderr=subprocess.STDOUT, env=env,
        )
        cls.base = "https://%s:%d" % (HOST, cls.port)
        deadline = time.time() + 10
        while time.time() < deadline:
            if cls.proc.poll() is not None:
                cls.log.seek(0)
                raise RuntimeError("host.py exited early:\n" + cls.log.read())
            try:
                with socket.create_connection((HOST, cls.port), timeout=0.2):
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("host.py did not start listening")
        with open(os.path.join(ROOT, "artifacts", "payload-manager", "pldmgr_v0.6.6.elf"), "rb") as fp:
            cls.expected_elf = fp.read()

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "proc", None):
            cls.proc.terminate()
            try:
                cls.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                cls.proc.kill()
                cls.proc.wait(timeout=5)
        if getattr(cls, "log", None):
            cls.log.close()
        if getattr(cls, "temp_catalog", None):
            try:
                os.unlink(cls.temp_catalog)
            except OSError:
                pass
        if getattr(cls, "mock", None):
            cls.mock.stop()

    def test_1_list_initial(self):
        self.mock.files["existing@v1.elf"] = (5, sha(b"hello"))
        status, body = request(self.base + "/payloads/saved")
        self.assertEqual(status, 200, body)
        self.assertTrue(body["ok"])
        names = {item["name"]: item for item in body["files"]}
        self.assertIn("existing@v1.elf", names)
        self.assertEqual(names["existing@v1.elf"]["id"], "existing")
        self.assertEqual(names["existing@v1.elf"]["version"], "v1")
        self.assertEqual(names["existing@v1.elf"]["size"], 5)

    def test_2_save_list_run_delete(self):
        self.mock.files.clear()
        self.mock.save_requests.clear()
        status, body = request(self.base + "/payloads/save", data=json.dumps({"id": "payload-manager"}).encode())
        self.assertEqual(status, 200, body)
        self.assertTrue(body["ok"])
        self.assertEqual(body["name"], "payload-manager@local.elf")
        self.assertEqual(body["size"], len(self.expected_elf))
        self.assertEqual(len(self.mock.save_requests), 1)
        name, size, digest, expected = self.mock.save_requests[0]
        self.assertEqual(size, len(self.expected_elf))
        self.assertEqual(digest, sha(self.expected_elf))
        self.assertEqual(digest, expected)

        status, body = request(self.base + "/payloads/saved")
        self.assertEqual(status, 200, body)
        self.assertIn("payload-manager@local.elf", [item["name"] for item in body["files"]])

        status, body = request(self.base + "/payloads/saved/run",
                               data=json.dumps({"name": "payload-manager@local.elf"}).encode())
        self.assertEqual(status, 200, body)
        self.assertTrue(body["ok"])
        self.assertEqual(body["state"], "finished")
        self.assertIn("saved payload output", body["output"])
        self.assertTrue(self.mock.http_requests)
        self.assertIn("file%3A%2Fdata%2Finkjet%2Fpayloads%2Fpayload-manager%40local.elf",
                      self.mock.http_requests[-1])

        status, body = request(self.base + "/payloads/saved/delete",
                               data=json.dumps({"name": "payload-manager@local.elf"}).encode())
        self.assertEqual(status, 200, body)
        self.assertTrue(body["ok"])
        self.assertTrue(body["deleted"])
        status, body = request(self.base + "/payloads/saved/delete",
                               data=json.dumps({"name": "payload-manager@local.elf"}).encode())
        self.assertEqual(status, 200, body)
        self.assertFalse(body["deleted"])

    def test_3_icon_endpoints(self):
        self.mock.icon_state = "not installed"
        status, body = request(self.base + "/icon/status")
        self.assertEqual(status, 200, body)
        self.assertEqual(body["state"], "not installed")
        status, body = request(self.base + "/icon/install", data=b"{}")
        self.assertEqual(status, 200, body)
        self.assertEqual(body["state"], "installed")
        status, body = request(self.base + "/icon/status")
        self.assertEqual(body["state"], "installed")
        status, body = request(self.base + "/icon/remove", data=b"{}")
        self.assertEqual(status, 200, body)
        self.assertEqual(body["state"], "removed")
        status, body = request(self.base + "/icon/status")
        self.assertEqual(body["state"], "not installed")

    def test_4_package_status(self):
        self.mock.homebrew = {"PPSA98515/eboot.bin", "PPSA92000/eboot.bin"}
        status, body = request(self.base + "/packages/status")
        self.assertEqual(status, 200, body)
        self.assertTrue(body["ok"])
        packages = body["packages"]
        self.assertTrue(packages["eglantineps5"]["installed"])
        self.assertTrue(packages["recompstore-app"]["installed"])
        self.assertFalse(packages["prospero-store"]["installed"])
        self.assertFalse(packages["orbit-store-app"]["installed"])

    def test_5_package_remove(self):
        self.mock.homebrew = {"PPSA98515/eboot.bin"}
        status, body = request(self.base + "/packages/remove", json.dumps({"id": "eglantineps5"}).encode())
        self.assertEqual(status, 200, body)
        self.assertTrue(body["ok"])
        self.assertTrue(body["removed"])
        status, body = request(self.base + "/packages/status")
        self.assertFalse(body["packages"]["eglantineps5"]["installed"])

    def test_5b_package_updates_checker(self):
        with open(os.path.join(ROOT, "payloads", "catalog.json"), encoding="utf-8") as fp:
            catalog = json.load(fp)
        packages = {p["id"]: p for p in catalog["payloads"] if p.get("type") == "package"}
        orbit = packages["orbit-store-app"]
        self.mock.versions = {"PPSA98515/sce_sys/param.json": "01.000.003",
                              "PPSA99000/sce_sys/param.json": "01.000.123"}
        self.mock.hashes = {"PPSA99177.ffpkg": (orbit["size"], orbit["sha256"])}
        self.mock.homebrew = {"PPSA98515/eboot.bin", "PPSA99000/eboot.bin", "PPSA99177.ffpkg"}
        status, body = request(self.base + "/packages/updates?refresh=1")
        self.assertEqual(status, 200, body)
        self.assertTrue(body["ok"])
        self.assertEqual(body["source"], "local")
        egl = body["packages"]["eglantineps5"]
        self.assertTrue(egl["installed"])
        self.assertTrue(egl["update_available"])
        self.assertEqual(egl["installed_version"], "v1.000.003")
        self.assertEqual(egl["latest_version"], "v1.000.004")
        self.assertEqual([v["version"] for v in egl["available_versions"]], ["v1.000.004", "v1.000.003"])
        self.assertEqual([u["id"] for u in body["updates"]], ["eglantineps5"])
        self.assertFalse(body["packages"]["prospero-store"]["update_available"])
        self.assertEqual(body["packages"]["prospero-store"]["state"], "up_to_date")
        self.assertFalse(body["packages"]["orbit-store-app"]["update_available"])
        self.assertEqual(body["packages"]["orbit-store-app"]["state"], "up_to_date")
        # A different ffpkg hash is treated as an update even when its version is unknown.
        self.mock.hashes["PPSA99177.ffpkg"] = (orbit["size"], "0" * 64)
        status, body = request(self.base + "/packages/updates")
        self.assertEqual(status, 200, body)
        orb = body["packages"]["orbit-store-app"]
        self.assertTrue(orb["update_available"])
        self.assertEqual(orb["installed_version"], "unknown")
        self.assertEqual(sorted(u["id"] for u in body["updates"]), ["eglantineps5", "orbit-store-app"])
        self.mock.versions = {}
        self.mock.hashes = {}
        self.mock.homebrew = set()

    def test_6_validation_and_not_found(self):
        status, body = request(self.base + "/packages/install",
                               data=json.dumps({"id": "eglantineps5", "version": "../bad"}).encode())
        self.assertEqual(status, 400, body)
        status, body = request(self.base + "/packages/install",
                               data=json.dumps({"id": "eglantineps5", "version": "v9.9.9"}).encode())
        self.assertEqual(status, 404, body)
        status, body = request(self.base + "/payloads/save", data=b"{bad")
        self.assertEqual(status, 400, body)
        status, body = request(self.base + "/payloads/saved/run", data=json.dumps({"name": "../evil.elf"}).encode())
        self.assertEqual(status, 400, body)
        status, body = request(self.base + "/payloads/saved/run", data=json.dumps({"name": "missing.elf"}).encode())
        self.assertEqual(status, 404, body)
        status, body = request(self.base + "/payloads/saved/delete", data=json.dumps({"name": "bad/name"}).encode())
        self.assertEqual(status, 400, body)


if __name__ == "__main__":
    unittest.main()
