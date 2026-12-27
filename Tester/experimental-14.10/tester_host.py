#!/usr/bin/env python3
"""Kraken Experimental 14.10+ tester package host (local DNS + HTTPS + beacon relay).

Run on a PC on the same LAN as the tester PS5:
    sudo python3 tester_host.py --ip <PC_LAN_IP>

Every beacon/log from the experimental Galberik 2.0 page is saved locally to
beacons.jsonl and relayed to the Kraken calibration collector configured in
relay_config.json (or --relay-url).
"""
from __future__ import annotations
import argparse
import functools
import http.server
import ipaddress
import json
import os
import pathlib
import re
import socket
import ssl
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent
DOCROOT = ROOT / "document"
if not (DOCROOT / "en" / "ps5" / "experimental.html").is_file():
    _repo_docroot = ROOT.parent.parent / "document"
    if (_repo_docroot / "en" / "ps5" / "experimental.html").is_file():
        DOCROOT = _repo_docroot
CERT = ROOT / "certs" / "localhost.pem"
if not CERT.is_file():
    _repo_cert = ROOT.parent.parent / "certs" / "localhost.pem"
    if _repo_cert.is_file():
        CERT = _repo_cert
CONF = ROOT / "relay_config.json"
MANUALS = "manuals.playstation.net"


def utc_now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def load_relay_url(cli_value):
    if cli_value:
        return cli_value.rstrip("/")
    try:
        data = json.loads(CONF.read_text(encoding="utf-8"))
        return str(data.get("collector_url", "")).rstrip("/")
    except Exception:
        return ""


UPDATE_RAW = "https://raw.githubusercontent.com/MotoSquid/PS5-Kraken-Jailbreak/testing/"
UPDATE_FILES = [
    ("Tester/experimental-14.10/tester_host.py", "tester_host.py"),
    ("Tester/experimental-14.10/relay_config.json", "relay_config.json"),
    ("document/en/ps5/experimental.html", "document/en/ps5/experimental.html"),
    ("document/en/ps5/index.html", "document/en/ps5/index.html"),
    ("document/en/ps5/assets/kraken-pre-bg.jpg", "document/en/ps5/assets/kraken-pre-bg.jpg"),
    ("document/en/ps5/assets/kraken-pre-header.jpg", "document/en/ps5/assets/kraken-pre-header.jpg"),
    ("document/en/ps5/src/core.js", "document/en/ps5/src/core.js"),
    ("document/en/ps5/src/telemetry.js", "document/en/ps5/src/telemetry.js"),
    ("document/en/ps5/src/main.js", "document/en/ps5/src/main.js"),
    ("document/en/ps5/src/chain/notify.js", "document/en/ps5/src/chain/notify.js"),
    ("document/en/ps5/src/chain/rop.js", "document/en/ps5/src/chain/rop.js"),
    ("document/en/ps5/src/chain/profiles.js", "document/en/ps5/src/chain/profiles.js"),
    ("document/en/ps5/src/chain/heap.js", "document/en/ps5/src/chain/heap.js"),
    ("document/en/ps5/src/chain/arw.js", "document/en/ps5/src/chain/arw.js"),
    ("document/en/ps5/src/chain/fake.js", "document/en/ps5/src/chain/fake.js"),
    ("document/en/ps5/src/chain/calibrate.js", "document/en/ps5/src/chain/calibrate.js"),
    ("document/en/ps5/src/chain/engine.js", "document/en/ps5/src/chain/engine.js"),
    ("document/en/ps5/src/poc/payload.probe757.js", "document/en/ps5/src/poc/payload.probe757.js"),
    ("document/en/ps5/src/poc/payload.probe1410.js", "document/en/ps5/src/poc/payload.probe1410.js"),
    ("document/en/ps5/src/poc/payload.probe1440.js", "document/en/ps5/src/poc/payload.probe1440.js"),
    ("document/en/ps5/src/poc/payload.probe1442.js", "document/en/ps5/src/poc/payload.probe1442.js"),
    ("document/en/ps5/src/poc/probe757_payload.elf", "document/en/ps5/src/poc/probe757_payload.elf"),
    ("document/en/ps5/src/chain1420/engine.js", "document/en/ps5/src/chain1420/engine.js"),
    ("document/en/ps5/src/chain1420/firmware/offsets/14.20.js", "document/en/ps5/src/chain1420/firmware/offsets/14.20.js"),
    ("document/en/ps5/src/chain1420/firmware/calibration/14.20.js", "document/en/ps5/src/chain1420/firmware/calibration/14.20.js"),
    ("document/en/ps5/src/chain1420/firmware/impl.js", "document/en/ps5/src/chain1420/firmware/impl.js"),
    ("document/en/ps5/src/chain1420/webkit/arw.js", "document/en/ps5/src/chain1420/webkit/arw.js"),
    ("document/en/ps5/src/chain1420/webkit/fontranges-entry.js", "document/en/ps5/src/chain1420/webkit/fontranges-entry.js"),
    ("document/en/ps5/src/chain1420/native/boot.fast.js", "document/en/ps5/src/chain1420/native/boot.fast.js"),
    ("document/en/ps5/src/chain1420/native/rop.js", "document/en/ps5/src/chain1420/native/rop.js"),
    ("document/en/ps5/src/chain1420/native/call.js", "document/en/ps5/src/chain1420/native/call.js"),
    ("document/en/ps5/src/chain1420/native/arena.js", "document/en/ps5/src/chain1420/native/arena.js"),
    ("document/en/ps5/src/chain1420/userland.js", "document/en/ps5/src/chain1420/userland.js"),
    ("document/en/ps5/src/chain1420/elfldr.elf", "document/en/ps5/src/chain1420/elfldr.elf"),
    ("document/en/ps5/src/chain_elnino/LICENSE", "document/en/ps5/src/chain_elnino/LICENSE"),
    ("document/en/ps5/src/chain_elnino/README.md", "document/en/ps5/src/chain_elnino/README.md"),
    ("document/en/ps5/src/chain_elnino/elfldr.elf", "document/en/ps5/src/chain_elnino/elfldr.elf"),
    ("document/en/ps5/src/chain_elnino/engine.js", "document/en/ps5/src/chain_elnino/engine.js"),
    ("document/en/ps5/src/chain_elnino/firmware/calibration/14.20.js", "document/en/ps5/src/chain_elnino/firmware/calibration/14.20.js"),
    ("document/en/ps5/src/chain_elnino/firmware/calibration/14.22.js", "document/en/ps5/src/chain_elnino/firmware/calibration/14.22.js"),
    ("document/en/ps5/src/chain_elnino/firmware/calibration/14.23.js", "document/en/ps5/src/chain_elnino/firmware/calibration/14.23.js"),
    ("document/en/ps5/src/chain_elnino/firmware/calibration/14.40.js", "document/en/ps5/src/chain_elnino/firmware/calibration/14.40.js"),
    ("document/en/ps5/src/chain_elnino/firmware/calibration/14.42.js", "document/en/ps5/src/chain_elnino/firmware/calibration/14.42.js"),
    ("document/en/ps5/src/chain_elnino/firmware/impl.js", "document/en/ps5/src/chain_elnino/firmware/impl.js"),
    ("document/en/ps5/src/chain_elnino/firmware/offsets/14.20.js", "document/en/ps5/src/chain_elnino/firmware/offsets/14.20.js"),
    ("document/en/ps5/src/chain_elnino/firmware/offsets/14.22.js", "document/en/ps5/src/chain_elnino/firmware/offsets/14.22.js"),
    ("document/en/ps5/src/chain_elnino/firmware/offsets/14.23.js", "document/en/ps5/src/chain_elnino/firmware/offsets/14.23.js"),
    ("document/en/ps5/src/chain_elnino/firmware/offsets/14.40.js", "document/en/ps5/src/chain_elnino/firmware/offsets/14.40.js"),
    ("document/en/ps5/src/chain_elnino/firmware/offsets/14.42.js", "document/en/ps5/src/chain_elnino/firmware/offsets/14.42.js"),
    ("document/en/ps5/src/chain_elnino/firmware/supported.js", "document/en/ps5/src/chain_elnino/firmware/supported.js"),
    ("document/en/ps5/src/chain_elnino/native/arena.js", "document/en/ps5/src/chain_elnino/native/arena.js"),
    ("document/en/ps5/src/chain_elnino/native/boot.fast.js", "document/en/ps5/src/chain_elnino/native/boot.fast.js"),
    ("document/en/ps5/src/chain_elnino/native/call.js", "document/en/ps5/src/chain_elnino/native/call.js"),
    ("document/en/ps5/src/chain_elnino/native/rop.js", "document/en/ps5/src/chain_elnino/native/rop.js"),
    ("document/en/ps5/src/chain_elnino/userland.js", "document/en/ps5/src/chain_elnino/userland.js"),
    ("document/en/ps5/src/chain_elnino/webkit/arw.js", "document/en/ps5/src/chain_elnino/webkit/arw.js"),
    ("document/en/ps5/src/chain_elnino/webkit/fontranges-entry.js", "document/en/ps5/src/chain_elnino/webkit/fontranges-entry.js"),
]


def refresh_from_github(root, timeout=3.0):
    """Pull latest page/chain/probe/relay/host files from repo testing; keep bundle on failure."""
    root = pathlib.Path(root)
    if not (root / "document" / "en" / "ps5" / "experimental.html").is_file():
        return 0
    ctx = ssl._create_unverified_context()

    def fetch(item):
        remote, local = item
        try:
            req = urllib.request.Request(UPDATE_RAW + remote, headers={"User-Agent": "kraken-tester"})
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                data = resp.read()
            if local == "relay_config.json":
                conf = json.loads(data.decode("utf-8"))
                if not conf.get("collector_url"):
                    return 0
            dest = root / local
            dest.parent.mkdir(parents=True, exist_ok=True)
            if dest.is_file() and dest.read_bytes() == data:
                return 0
            tmp = dest.with_name(dest.name + ".tmp")
            tmp.write_bytes(data)
            os.replace(tmp, dest)
            return 1
        except Exception:
            return 0

    try:
        with ThreadPoolExecutor(max_workers=6) as ex:
            return sum(ex.map(fetch, UPDATE_FILES))
    except Exception:
        return 0


class State:
    def __init__(self, relay_url):
        self.relay_url = relay_url
        self.lock = threading.Lock()
        self.log_path = ROOT / "beacons.jsonl"
        self.log_path.parent.mkdir(parents=True, exist_ok=True)

    def on_beacon(self, tag, data, ip, sid=""):
        rec = {"ts": utc_now(), "ip": ip, "tag": tag, "data": data}
        if sid:
            rec["sid"] = sid
        with self.lock:
            with self.log_path.open("a", encoding="utf-8") as fp:
                fp.write(json.dumps(rec, separators=(",", ":")) + "\n")
        print("[beacon] %s %s %s" % (ip, tag, data[:300]), flush=True)
        if self.relay_url:
            threading.Thread(target=self._relay, args=(tag, data, sid), daemon=True).start()

    def _relay(self, tag, data, sid=""):
        url = self.relay_url + "/beacon/" + urllib.parse.quote(str(tag), safe="")
        if sid:
            url += "?sid=" + urllib.parse.quote(str(sid), safe="")
        ctx = ssl._create_unverified_context() if url.startswith("https://") else None
        last_exc = None
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, data=str(data).encode("utf-8"), method="POST")
                req.add_header("Content-Type", "text/plain")
                with urllib.request.urlopen(req, timeout=5, context=ctx) as resp:
                    resp.read(1)
                return
            except Exception as exc:
                last_exc = exc
                if attempt < 3:
                    time.sleep(0.5 * (attempt + 1))
        print("[relay] error %s: %s" % (tag, last_exc), flush=True)


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()
    def log_request(self, code="-", size="-"):
        if not self.path.startswith("/beacon/"):
            print("[http] %s %s %s" % (self.command, self.path, code), flush=True)
    def do_GET(self):
        path = re.sub(r"^/document/\w{2}/ps5", "/document/en/ps5", urllib.parse.urlsplit(self.path).path)
        if path in ("/", "/document/en/ps5/", "/document/en/ps5/index.html", "/document/en/ps5/experimental.html"):
            # Minimal YES/NO test page for every firmware (no HEN/kstuff launcher).
            html_path = DOCROOT / "en" / "ps5" / "experimental.html"
            if not html_path.is_file():
                html_path = DOCROOT / "en" / "ps5" / "index.html"
            body = html_path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/notice":
            fw = (urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("fw") or [""])[0]
            relay = getattr(self.server.state, "relay_url", "")
            out = {"message": "", "fw": "", "updated": ""}
            if relay:
                try:
                    ctx = ssl._create_unverified_context() if relay.startswith("https://") else None
                    url = relay + "/notice?fw=" + urllib.parse.quote(str(fw), safe="")
                    build = (urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("build") or [""])[0]
                    if build:
                        url += "&build=" + urllib.parse.quote(str(build), safe="")
                    req = urllib.request.Request(url, headers={"User-Agent": "kraken-tester"})
                    with urllib.request.urlopen(req, timeout=2, context=ctx) as resp:
                        out = json.loads(resp.read(2048).decode("utf-8", "replace") or "{}")
                except Exception:
                    pass
            body = json.dumps(out).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path.startswith("/src/") or path.startswith("/assets/"):
            self.path = "/en/ps5" + path
            return super().do_GET()
        if path.startswith("/document/en/ps5/"):
            self.path = "/en/ps5/" + path[len("/document/en/ps5/"):]
            return super().do_GET()
        self.send_error(404)
    def do_POST(self):
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        if path == "/gf-log":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                line = self.rfile.read(min(max(length, 0), 1024)).decode("utf-8", "replace").strip()
                if line:
                    print("[GF] " + line, flush=True)
            except Exception:
                pass
            self.send_response(204)
            self.end_headers()
            return
        if path.startswith("/beacon/"):
            tag = path[len("/beacon/"):]
            sid = (urllib.parse.parse_qs(parsed.query).get("sid") or [""])[0]
            try:
                n = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                n = 0
            data = self.rfile.read(n).decode("utf-8", "replace")
            self.server.state.on_beacon(tag, data, self.client_address[0], sid)
            self.send_response(204)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.end_headers()


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class Dns:
    def __init__(self, ip, port):
        self.ip = ip
        self.port = port
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind(("0.0.0.0", port))
        self.sock.settimeout(0.5)
        self.running = True
    def start(self):
        threading.Thread(target=self.run, daemon=True).start()
    def stop(self):
        self.running = False
        try: self.sock.close()
        except OSError: pass
    def run(self):
        while self.running:
            try:
                data, addr = self.sock.recvfrom(2048)
            except socket.timeout:
                continue
            except OSError:
                break
            if len(data) < 12:
                continue
            off = 12
            labels = []
            try:
                while off < len(data):
                    ln = data[off]; off += 1
                    if ln == 0: break
                    labels.append(data[off:off+ln].decode("ascii", "replace")); off += ln
                if off + 4 > len(data): continue
                qtype = int.from_bytes(data[off:off+2], "big")
            except Exception:
                continue
            qname = ".".join(labels).lower()
            if qname == MANUALS or qname.endswith("." + MANUALS):
                if qtype == 1:
                    flags = 0x8180
                    q = data[12:off+4]
                    ans = b"\xc0\x0c" + (1).to_bytes(2,"big") + (1).to_bytes(2,"big") + (60).to_bytes(4,"big") + (4).to_bytes(2,"big") + socket.inet_aton(self.ip)
                    reply = data[:2] + flags.to_bytes(2,"big") + (1).to_bytes(2,"big") + (1).to_bytes(2,"big") + (0).to_bytes(2,"big") + (0).to_bytes(2,"big") + q + ans
                else:
                    reply = data[:2] + (0x8180).to_bytes(2,"big") + (1).to_bytes(2,"big") + (0).to_bytes(2,"big") * 3 + data[12:off+4]
                self.sock.sendto(reply, addr)


def try_firewall(dns_port, https_port):
    """Best-effort automatic firewall allowance for the one-click package."""
    try:
        if os.name == "nt":
            for name, proto, port in (("Kraken Tester DNS", "UDP", dns_port), ("Kraken Tester HTTPS", "TCP", https_port)):
                subprocess.run(["netsh", "advfirewall", "firewall", "add", "rule",
                                "name=" + name, "dir=in", "action=allow",
                                "protocol=" + proto, "localport=" + str(port)],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
            return "Windows firewall rule attempted"
        if shutil.which("ufw") and os.geteuid() == 0:
            subprocess.run(["ufw", "allow", f"{dns_port}/udp"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
            subprocess.run(["ufw", "allow", f"{https_port}/tcp"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
            return "ufw allow attempted"
    except Exception:
        pass
    return "manual firewall allow if prompted"


def main():
    ap = argparse.ArgumentParser(description="Kraken Experimental 14.10+ local tester host")
    ap.add_argument("--ip", default="")
    ap.add_argument("--https-port", type=int, default=443)
    ap.add_argument("--dns-port", type=int, default=53)
    ap.add_argument("--relay-url", default="")
    ap.add_argument("--no-dns", action="store_true")
    ap.add_argument("--auto", action="store_true", help="one-click mode: auto-detect LAN IP and try firewall setup")
    ap.add_argument("--no-update", action="store_true", help="skip fetching latest page/chain/probe files from GitHub testing")
    args = ap.parse_args()
    ip = args.ip
    if not ip:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try: s.connect(("1.1.1.1", 80)); ip = s.getsockname()[0]
        except OSError: ip = ""
        finally: s.close()
    if not ip:
        print("ERROR: pass --ip <PC_LAN_IP>", file=sys.stderr); return 1
    try: ipaddress.IPv4Address(ip)
    except ValueError:
        print("ERROR: --ip must be IPv4", file=sys.stderr); return 1
    if not args.no_update:
        changed = refresh_from_github(ROOT)
        if changed:
            print("[update] refreshed %d page/chain/probe file(s) from GitHub testing" % changed, flush=True)
    relay = load_relay_url(args.relay_url)
    state = State(relay)
    fw_note = try_firewall(args.dns_port, args.https_port) if args.auto else "manual if prompted"
    try:
        handler = functools.partial(Handler, directory=str(DOCROOT))
        srv = Server(("0.0.0.0", args.https_port), handler)
    except OSError as exc:
        print("\nERROR: cannot bind TCP port %d (%s). Close anything using port 443 or run as Administrator/root." % (args.https_port, exc), file=sys.stderr)
        return 1
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(CERT))
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    except Exception as exc:
        print("\nERROR: TLS setup failed: %s" % exc, file=sys.stderr)
        return 1
    srv.state = state
    dns = None
    if not args.no_dns:
        try:
            dns = Dns(ip, args.dns_port)
            dns.start()
        except OSError as exc:
            print("\nERROR: cannot bind UDP port %d (%s). Close anything using port 53 or run as Administrator/root." % (args.dns_port, exc), file=sys.stderr)
            return 1
    print("\n============================================================")
    print("  KRAKEN 2.0 TESTER — YES/NO TEST")
    print("============================================================")
    print("  SET YOUR PS5 PRIMARY DNS TO:   %s" % ip)
    print("  Secondary DNS:                 0.0.0.0 (or blank)")
    print("============================================================")
    print("  Then open User's Guide on the PS5.")
    print("  The page shows a big green YES or red NO. No HEN or kstuff is loaded.")
    print("  On success the PS5 also shows: Welcome to Kraken 2.0!")
    print("============================================================")
    print("PC LAN IP       : %s" % ip)
    print("HTTPS           : https://%s:%d/" % (ip, args.https_port))
    print("Collector relay : %s" % (relay or "(not configured; local beacons.jsonl only)"))
    print("Local capture   : %s" % state.log_path)
    print("Firewall        : %s" % fw_note)
    print("\nKeep this window open until the test finishes. Press Ctrl-C to stop.\n", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if dns: dns.stop()
        srv.server_close()
    return 0

if __name__ == "__main__":
    sys.exit(main())
