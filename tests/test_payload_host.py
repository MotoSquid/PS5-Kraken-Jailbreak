"""Integration test for host.py /payloads endpoints using a mock 9021 listener."""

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


def free_port():
    sock = socket.socket()
    sock.bind((HOST, 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


class Mock9021:
    def __init__(self, response=b"mock payload output\n", delay=0.0):
        self.response = response
        self.delay = delay
        self.received = []
        self.sock = socket.socket()
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind((HOST, 9021))
        self.sock.listen(8)
        self.sock.settimeout(0.2)
        self.running = False
        self.threads = []

    def start(self):
        self.running = True
        self.thread = threading.Thread(target=self._accept_loop, daemon=True)
        self.thread.start()

    def stop(self):
        self.running = False
        try:
            self.sock.close()
        except OSError:
            pass
        self.thread.join(timeout=2)
        for thread in self.threads:
            thread.join(timeout=2)

    def _accept_loop(self):
        while self.running:
            try:
                conn, _ = self.sock.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            thread = threading.Thread(target=self._handle, args=(conn,), daemon=True)
            self.threads.append(thread)
            thread.start()

    def _handle(self, conn):
        # Real elfldr parses the ELF header instead of waiting for EOF. After
        # the first chunk, a short idle read is enough for this mock.
        conn.settimeout(0.12 if self.received else 1.0)
        data = bytearray()
        try:
            while True:
                chunk = conn.recv(65536)
                if not chunk:
                    break
                data.extend(chunk)
                conn.settimeout(0.12)
        except (socket.timeout, ConnectionResetError):
            pass
        if data:
            self.received.append(bytes(data))
            if self.delay:
                time.sleep(self.delay)
            try:
                conn.sendall(self.response)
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


class PayloadHostTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mock = Mock9021()
        try:
            cls.mock.start()
        except OSError as exc:
            raise unittest.SkipTest("127.0.0.1:9021 unavailable: %s" % exc)
        cls.port = free_port()
        cls.log = open(os.path.join("/tmp", "opencode-payload-host-test.log"), "w+")
        cls.proc = subprocess.Popen(
            [sys.executable, "host.py", "--port", str(cls.port), "--no-dns", "--ps5", HOST],
            cwd=ROOT, stdout=cls.log, stderr=subprocess.STDOUT,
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
        if getattr(cls, "mock", None):
            cls.mock.stop()

    def test_catalog_endpoint(self):
        status, body = request(self.base + "/payloads/catalog")
        self.assertEqual(status, 200)
        self.assertIn("payloads", body)
        self.assertGreaterEqual(len(body["payloads"]), 5)
        self.assertEqual(body["ps5_ip"], HOST)
        self.assertFalse(body["busy"])
        ids = [item["id"] for item in body["payloads"]]
        self.assertIn("payload-manager", ids)
        self.assertNotIn("file", body["payloads"][0])

    def test_run_sends_exact_elf_and_returns_output(self):
        with open(os.path.join(ROOT, "artifacts", "payload-manager", "pldmgr_v0.6.6.elf"), "rb") as fp:
            expected = fp.read()
        self.mock.received.clear()
        body = json.dumps({"id": "payload-manager"}).encode()
        status, reply = request(self.base + "/payloads/run", data=body)
        self.assertEqual(status, 200, reply)
        self.assertTrue(reply["ok"])
        self.assertEqual(reply["id"], "payload-manager")
        self.assertEqual(reply["state"], "finished")
        self.assertIn("mock payload output", reply["output"])
        self.assertEqual(reply["web_port"], 8084)
        self.assertEqual(len(self.mock.received), 1)
        self.assertEqual(self.mock.received[0], expected)

    def test_unknown_payload_and_bad_json(self):
        status, reply = request(self.base + "/payloads/run", data=json.dumps({"id": "nope"}).encode())
        self.assertEqual(status, 404)
        self.assertFalse(reply["ok"])
        status, reply = request(self.base + "/payloads/run", data=b"{bad")
        self.assertEqual(status, 400)
        self.assertFalse(reply["ok"])
        status, reply = request(self.base + "/payloads/run", data=json.dumps({"id": "../x"}).encode())
        self.assertEqual(status, 400)
        self.assertFalse(reply["ok"])

    def test_elfldr_error_is_reported(self):
        self.mock.response = b"[elfldr.elf] Error reading HTTP payload\n"
        body = json.dumps({"id": "shellui-reset"}).encode()
        status, reply = request(self.base + "/payloads/run", data=body)
        self.assertEqual(status, 502, reply)
        self.assertFalse(reply["ok"])
        self.assertIn("[elfldr.elf] Error", reply["error"])
        self.mock.response = b"mock payload output\n"

    def test_z_busy_lock_and_jailbreak_required(self):
        self.mock.delay = 0.8
        self.mock.received.clear()
        results = []
        barrier = threading.Barrier(2)

        def run():
            barrier.wait()
            results.append(request(self.base + "/payloads/run", data=json.dumps({"id": "payload-manager"}).encode()))

        threads = [threading.Thread(target=run) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)
        self.mock.delay = 0.0
        codes = sorted(status for status, _ in results)
        self.assertEqual(codes, [200, 409], results)

        self.mock.stop()
        status, reply = request(self.base + "/payloads/run", data=json.dumps({"id": "payload-manager"}).encode())
        self.assertEqual(status, 503, reply)
        self.assertIn("not jailbroken", reply["error"])

    def test_pre_exploit_index_dom_unchanged(self):
        context = ssl._create_unverified_context()
        with urllib.request.urlopen(self.base + "/document/en/ps5/index.html", timeout=10, context=context) as response:
            html = response.read().decode("utf-8")
        self.assertIn("id=\"btn-jailbreak\"", html)
        self.assertNotIn("payload-browser", html)

    def test_live_host_log_endpoint(self):
        context = ssl._create_unverified_context()
        status, initial = request(self.base + "/inkjet/log?since=-1")
        self.assertEqual(status, 200)
        self.assertTrue(initial.get("ok"))
        seq = initial["seq"]
        req = urllib.request.Request(
            self.base + "/beacon/LOGTEST",
            data=b"hello=1",
            headers={"Content-Type": "text/plain"},
        )
        with urllib.request.urlopen(req, timeout=10, context=context) as response:
            self.assertEqual(response.status, 204)
        status, reply = request(self.base + "/inkjet/log?since=%d" % seq)
        self.assertEqual(status, 200)
        self.assertIn("[LOG] beacon LOGTEST hello=1", reply.get("lines", []))


if __name__ == "__main__":
    unittest.main()
