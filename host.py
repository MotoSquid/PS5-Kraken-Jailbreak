import argparse
import collections
import functools
import http.client
import http.server
import json
import lzma
import os
import re
import shutil
import signal
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import zipfile

import probe_tracker
from payload_catalog import CatalogError, PayloadCatalog, VERSION_RE

ROOT = os.path.dirname(os.path.abspath(__file__))
CERT = os.path.join(ROOT, "certs", "localhost.pem")
DUMP_DIR = os.path.join(ROOT, "dump")
CONFIG_DIR = os.path.join(ROOT, "config")
# Use user-writable path for dns.conf to avoid permission issues
DNS_CONF = os.path.join(tempfile.gettempdir(), "galberik_dns.conf")
DNS_SCRIPT = os.path.join(ROOT, "scripts", "fakedns.py")
AUTO_HEN_DEFAULT = os.path.join(ROOT, "artifacts", "aniketoshen-1400", "bootstrapper.elf")
AUTO_KSTUFF_DEFAULT = os.path.join(
    ROOT, "artifacts", "kstuff", "kstuff-ng-14.00-notf-fpkgp2-p3.elf"
)
PS5_IP = os.environ.get("PS5_IP", "")
AUTO_KSTUFF_CLI = AUTO_KSTUFF_DEFAULT
SHELLUI_RESET_HELPER = os.path.join(
    ROOT, "artifacts", "shellui-reset", "shellui-toolbox.elf"
)
INKJET_FILES_HELPER = os.path.join(
    ROOT, "artifacts", "inkjet-files", "inkjet-files.elf"
)
CONSOLE_PAYLOAD_DIR = "/data/inkjet/payloads"
CONSOLE_FILES_PORT = 9049
CONSOLE_FILE_NAME_RE = re.compile(r"^[A-Za-z0-9._@+-]{1,96}$")
AUTO_HEN = True
AUTO_HEN_CLI = AUTO_HEN_DEFAULT
AUTO_KSTUFF = True
AUTO_HEN_ON_SUCCESS = False
AUTO_JAILBREAK = False
_AUTO_HEN_LOCK = threading.Lock()
_AUTO_HEN_STARTED = False
_HEN_STATUS_LOCK = threading.Lock()
_HEN_STATUS = {"state": "idle", "message": "HEN has not been requested yet.", "updated": 0}
_GUIDE_LOCK = threading.Lock()
_GUIDE = {"last_seen": 0.0, "away_at": 0.0, "load_at": 0.0}
_SHELLUI_RESET_LOCK = threading.Lock()
_SHELLUI_RESET_STARTED = False
_SHELLUI_RESET = {"state": "idle", "message": "ShellUI has not been reset yet.", "updated": 0}
_STATE_LOCK = threading.Lock()
_STATE_CACHE = {"time": 0.0, "data": None}
_PROBE_TRACKER = None
_PROBE_TRACKER_LOCK = threading.Lock()
ACTIVE_PROBE = os.environ.get("KRAKEN_PROBE_SCRIPT", "")
EXPERIMENTAL_MODE = os.environ.get("KRAKEN_EXPERIMENTAL", "") == "1"
RELAY_URL = os.environ.get("KRAKEN_RELAY_URL", "").rstrip("/")
_PS5_IP_LOCK = threading.Lock()
_AUTO_PS5_IP_ANNOUNCED = False
_PAYLOAD_CATALOG = None
_PAYLOAD_CATALOG_LOCK = threading.Lock()
REMOTE_CATALOG_URL = os.environ.get(
    "INKJET_REMOTE_CATALOG_URL",
    "https://raw.githubusercontent.com/MotoSquid/PS5-Kraken-Jailbreak/main/payloads/catalog.json",
)
REMOTE_CATALOG_TIMEOUT = float(os.environ.get("INKJET_REMOTE_CATALOG_TIMEOUT", "8"))
_REMOTE_CATALOG_LOCK = threading.Lock()
_REMOTE_CATALOG = {"time": 0.0, "catalog": None, "entries": None, "error": ""}
_PAYLOAD_RUN_LOCK = threading.Lock()
_PAYLOAD_RUN = {"busy": False, "id": None, "started": 0}
_PACKAGE_PROGRESS_LOCK = threading.Lock()
_PACKAGE_PROGRESS = {
    "active": False, "id": None, "name": "", "target": "", "phase": "",
    "download": 0, "total_download": 0, "did_download": False,
    "files": 0, "total_files": 0, "dirs": 0, "bytes": 0, "total_bytes": 0,
    "message": "", "error": "", "started": 0, "updated": 0,
}
_LIVE_LOG_LOCK = threading.Lock()
_LIVE_LOG_RING = collections.deque(maxlen=6000)
_LIVE_LOG_SEQ = 0


def live_log_append(line):
    global _LIVE_LOG_SEQ
    line = str(line).rstrip("\r\n")
    if not line:
        return
    with _LIVE_LOG_LOCK:
        _LIVE_LOG_SEQ += 1
        _LIVE_LOG_RING.append((_LIVE_LOG_SEQ, line))


def live_log_since(since, limit=1500):
    global _LIVE_LOG_SEQ
    limit = max(1, min(int(limit or 1500), 5000))
    with _LIVE_LOG_LOCK:
        current = _LIVE_LOG_SEQ
        if since < 0:
            return current, [], False
        rows = [(seq, line) for seq, line in _LIVE_LOG_RING if seq > since]
        more = len(rows) > limit
        if more:
            rows = rows[:limit]
        if rows:
            return rows[-1][0], [line for _, line in rows], more
        return current, [], False


class _LiveLogTee:
    """Mirror host.py console lines into the in-memory page log ring."""

    def __init__(self, stream):
        self._stream = stream
        self._pending = ""

    def write(self, text):
        if not text:
            return 0
        self._stream.write(text)
        self._pending += text
        while "\n" in self._pending:
            line, self._pending = self._pending.split("\n", 1)
            if line.startswith("[LOG]") and not line.startswith(("[LOG] GET ", "[LOG] POST ")):
                live_log_append(line)
        return len(text)

    def flush(self):
        self._stream.flush()

    def __getattr__(self, name):
        return getattr(self._stream, name)


def reset_package_progress(payload_id, name, target):
    with _PACKAGE_PROGRESS_LOCK:
        _PACKAGE_PROGRESS.clear()
        _PACKAGE_PROGRESS.update({
            "active": True, "id": payload_id, "name": name, "target": target,
            "phase": "prepare", "download": 0, "total_download": 0,
            "did_download": False, "files": 0, "total_files": 0, "dirs": 0,
            "bytes": 0, "total_bytes": 0, "message": "Preparing package…",
            "error": "", "started": time.time(), "updated": time.time(),
        })


def update_package_progress(**fields):
    with _PACKAGE_PROGRESS_LOCK:
        _PACKAGE_PROGRESS.update(fields)
        _PACKAGE_PROGRESS["updated"] = time.time()


def package_progress_snapshot():
    with _PACKAGE_PROGRESS_LOCK:
        progress = dict(_PACKAGE_PROGRESS)
    phase = progress.get("phase")
    percent = 0.0
    if phase == "download":
        total = float(progress.get("total_download") or 0)
        ratio = min(1.0, max(0.0, float(progress.get("download") or 0) / total)) if total else 0.0
        percent = ratio * (50.0 if progress.get("did_download") else 100.0)
    elif phase == "transfer":
        total = float(progress.get("total_bytes") or 0)
        ratio = min(1.0, max(0.0, float(progress.get("bytes") or 0) / total)) if total else 0.0
        base = 50.0 if progress.get("did_download") else 0.0
        span = 50.0 if progress.get("did_download") else 100.0
        percent = base + ratio * span
    elif phase == "prepare":
        percent = 50.0 if progress.get("did_download") else 0.0
    elif phase == "done":
        percent = 100.0
    progress["percent"] = round(percent, 1)
    return progress


def learn_ps5_ip(client_address):
    """Auto-detect the PS5 IP from the first non-loopback request if --ps5 is unset."""
    global PS5_IP, _AUTO_PS5_IP_ANNOUNCED
    if not client_address:
        return
    try:
        ip = client_address[0] if isinstance(client_address, (tuple, list)) else str(client_address)
    except (TypeError, IndexError):
        return
    if not ip or ip.startswith("127.") or ip in ("::1", "0.0.0.0", "localhost"):
        return
    with _PS5_IP_LOCK:
        if PS5_IP:
            return
        PS5_IP = ip
        _STATE_CACHE["time"] = 0.0
        _STATE_CACHE["data"] = None
        if not _AUTO_PS5_IP_ANNOUNCED:
            _AUTO_PS5_IP_ANNOUNCED = True
            print("[LOG] PS5 IP auto-detected from request: %s" % ip, flush=True)


def set_hen_status(state, message):
    with _HEN_STATUS_LOCK:
        _HEN_STATUS.update({
            "state": state,
            "message": message,
            "updated": int(time.time()),
        })


def hen_status_snapshot():
    with _HEN_STATUS_LOCK:
        status = dict(_HEN_STATUS)
    # TLG's offline tile can load HEN without this host process sending the
    # bootstrapper, so the worker status alone may be stale after a reboot.
    # Refresh the public status from the console ports before serving it.
    try:
        live = console_state(force=True)
        if live.get("shellui") and live.get("hen_running"):
            status.update({
                "state": "live",
                "message": "HEN live (console reports ShellUI and HEN services).",
                "updated": int(time.time()),
            })
        elif not live.get("jailbroken"):
            status.update({
                "state": "idle",
                "message": "Console is not jailbroken yet.",
                "updated": int(time.time()),
            })
    except Exception:
        pass
    return status


def probe_tracker_instance():
    global _PROBE_TRACKER
    if _PROBE_TRACKER is None:
        with _PROBE_TRACKER_LOCK:
            if _PROBE_TRACKER is None:
                _PROBE_TRACKER = probe_tracker.ProbeTracker(
                    ROOT, os.path.join(ROOT, "probe_history.jsonl"),
                    active_probe=ACTIVE_PROBE)
    return _PROBE_TRACKER


def note_guide_seen():
    with _GUIDE_LOCK:
        _GUIDE["last_seen"] = time.time()


def note_guide_away():
    with _GUIDE_LOCK:
        _GUIDE["away_at"] = time.time()


def note_hen_load_request():
    now = time.time()
    with _GUIDE_LOCK:
        _GUIDE["load_at"] = now
        _GUIDE["away_at"] = 0.0


def guide_is_away(now=None):
    now = time.time() if now is None else now
    with _GUIDE_LOCK:
        away_at = _GUIDE["away_at"]
        last_seen = _GUIDE["last_seen"]
        load_at = _GUIDE["load_at"]
    if away_at and load_at and away_at >= load_at - 1.0 and now - away_at >= 0.8:
        return True, "page hidden/closed beacon"
    if last_seen or load_at:
        if now - max(last_seen, load_at) >= 2.5:
            return True, "no page polling"
    else:
        return True, "no page seen"
    return False, ""


def set_shellui_reset_status(state, message):
    with _SHELLUI_RESET_LOCK:
        _SHELLUI_RESET.update({
            "state": state,
            "message": message,
            "updated": int(time.time()),
        })


def shellui_reset_snapshot():
    with _SHELLUI_RESET_LOCK:
        return dict(_SHELLUI_RESET)


def hen_health_shellui(timeout=0.8):
    health = fetch_json(5055, "/api/v1/health", timeout)
    data = health.get("data") if isinstance(health, dict) else None
    return bool(isinstance(data, dict) and data.get("shellui"))


def port_open(host, port, timeout=0.5):
    try:
        sock = socket.create_connection((host, port), timeout=timeout)
        sock.close()
        return True
    except OSError:
        return False


def fetch_json(port, path, timeout=0.8):
    conn = http.client.HTTPConnection(PS5_IP, port, timeout=timeout)
    try:
        conn.request("GET", path, headers={"Connection": "close"})
        response = conn.getresponse()
        if response.status != 200:
            return None
        return json.loads(response.read(8192).decode("utf-8", "replace"))
    except Exception:
        return None
    finally:
        try:
            conn.close()
        except Exception:
            pass


def console_state(force=False):
    """Best-effort view of the console from the host side.

    9021 is elfldr/socksrv (the jailbreak process stays alive after the probe);
    5055 is the HEN HTTP API and 9048 is its control listener.  The public
    /api/v1/health endpoint reports whether ShellUI/Toolbox is actually
    connected, which distinguishes a healthy HEN from a half-started one.
    """
    now = time.time()
    with _STATE_LOCK:
        if not force and _STATE_CACHE["data"] and now - _STATE_CACHE["time"] < 1.0:
            return dict(_STATE_CACHE["data"])
    ports = {port: port_open(PS5_IP, port, 0.25) for port in (9021, 5055, 9048)}
    health = fetch_json(5055, "/api/v1/health", 0.8) if ports[5055] else None
    health_data = health.get("data") if isinstance(health, dict) else None
    if not isinstance(health_data, dict):
        health_data = {}
    shellui = bool(health_data.get("shellui"))
    hen_http = bool(health_data)
    hen_running = bool(ports[5055] or ports[9048] or hen_http)
    jailbroken = bool(ports[9021])
    if jailbroken and shellui:
        label = "jailbroken + HEN healthy"
    elif jailbroken and hen_running:
        label = "jailbroken, HEN daemon up (ShellUI not connected)"
    elif jailbroken:
        label = "jailbroken, HEN not running"
    else:
        label = "not jailbroken"
    data = {
        "jailbroken": jailbroken,
        "hen_running": hen_running,
        "hen_http": hen_http,
        "shellui": shellui,
        "hen_version": str(health_data.get("version", "")) if health_data else "",
        "ports": {str(k): bool(v) for k, v in ports.items()},
        "label": label,
        "updated": int(now),
    }
    with _STATE_LOCK:
        _STATE_CACHE["time"] = now
        _STATE_CACHE["data"] = data
    return dict(data)


def wait_port(host, port, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if port_open(host, port, 0.3):
            return True
        time.sleep(0.2)
    return port_open(host, port, 0.3)


def resolve_bootstrapper(path):
    """Return the bootstrapper path, decompressing the bundled .lzma on first use."""
    if os.path.isfile(path):
        return path
    archive = path + ".lzma"
    if os.path.isfile(archive):
        tmp = path + ".tmp"
        print("[LOG] unpacking bundled bootstrapper (%s -> %s)..." %
              (os.path.basename(archive), os.path.basename(path)), flush=True)
        with lzma.open(archive, "rb") as src, open(tmp, "wb") as dst:
            shutil.copyfileobj(src, dst)
        os.replace(tmp, path)
        try:
            os.chmod(path, 0o755)
        except OSError:
            pass
        print("[LOG] bootstrapper ready: %s" % path, flush=True)
    return path


def send_kstuff_to_9021(path):
    """Send the P3 kstuff ELF raw to socksrv :9021 before the HEN bootstrapper.

    kstuff-ng stays resident, so the connection may remain open after it prints
    `FPKG patch installed successfully`; stop reading on the success marker,
    EOF, or a short deadline and then let HEN load on top of it.
    """
    with open(path, "rb") as fp:
        data = fp.read()
    print("[LOG] AUTO-HEN: sending kstuff %s (%d bytes) to %s:9021" %
          (os.path.basename(path), len(data), PS5_IP), flush=True)
    sock = socket.create_connection((PS5_IP, 9021), timeout=10)
    sock.settimeout(0.5)
    t0 = time.time()
    sock.sendall(data)
    sent_s = time.time() - t0
    print("[LOG] AUTO-KSTUFF: sent in %.2fs; waiting for kstuff installation" % sent_s, flush=True)
    deadline = time.time() + 12.0
    buf = b""
    ok = False
    closed = False
    while time.time() < deadline:
        try:
            chunk = sock.recv(4096)
            if not chunk:
                closed = True
                break
            buf += chunk
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                txt = line.decode("utf-8", "replace").strip()
                if txt:
                    print("[LOG] KSTUFF: " + txt, flush=True)
                    if ("FPKG patch installed successfully" in txt or
                            "already loaded" in txt or
                            "Prosp" in txt and "success" in txt):
                        ok = True
            if ok:
                break
        except socket.timeout:
            continue
    sock.close()
    if not ok and not closed:
        print("[LOG] AUTO-KSTUFF: no completion marker before deadline; continuing", flush=True)
    time.sleep(1.0)


def auto_hen_worker(force=False):
    global _AUTO_HEN_STARTED
    try:
        set_hen_status("waiting", "Waiting for socksrv on TCP 9021...")
        if not wait_port(PS5_IP, 9021, 25):
            print("[LOG] AUTO-HEN: TCP 9021 did not open", flush=True)
            set_hen_status("failed", "TCP 9021 did not open; is the jailbreak ready?")
            return
        if not force and wait_port(PS5_IP, 9048, 0.3):
            print("[LOG] AUTO-HEN: HEN already running (9048 open)", flush=True)
            set_hen_status("live", "HEN already running (TCP 9048 open).")
            return
        if AUTO_HEN:
            resolve_bootstrapper(AUTO_HEN_CLI)
        if not AUTO_HEN or not os.path.isfile(AUTO_HEN_CLI):
            print("[LOG] AUTO-HEN: bootstrapper missing: %s" % AUTO_HEN_CLI, flush=True)
            set_hen_status("failed", "bootstrapper missing on host: %s" % AUTO_HEN_CLI)
            return
        # Do not touch ShellUI (kstuff or Toolbox) until User's Guide is
        # actually away/closed. The page keeps polling /hen/status while the
        # Guide is open, so wait for GUIDE_CLOSED/GUIDE_AWAY or polling to stop
        # rather than forcing the bootstrapper while the webview is foreground.
        with _GUIDE_LOCK:
            if not _GUIDE["load_at"]:
                _GUIDE["load_at"] = time.time()
                _GUIDE["away_at"] = 0.0
        set_hen_status("waiting_home", "Waiting for User's Guide to close before sending kstuff + AniketosHEN (back out to Home if it stays open)...")
        away = False
        why = ""
        while not away:
            away, why = guide_is_away()
            if away:
                break
            time.sleep(0.25)
        print("[LOG] AUTO-HEN: User's Guide away (%s); sending kstuff + bootstrapper" % why, flush=True)
        if AUTO_KSTUFF:
            if os.path.isfile(AUTO_KSTUFF_CLI):
                set_hen_status("kstuff", "Sending P3 kstuff (%d MB) to the PS5..." %
                               (os.path.getsize(AUTO_KSTUFF_CLI) // (1024 * 1024)))
                send_kstuff_to_9021(AUTO_KSTUFF_CLI)
                set_hen_status("sending", "P3 kstuff sent — sending AniketosHEN 2.1 bootstrapper...")
            else:
                print("[LOG] AUTO-HEN: kstuff missing (continuing): %s" % AUTO_KSTUFF_CLI, flush=True)
        with open(AUTO_HEN_CLI, "rb") as fp:
            data = fp.read()
        print("[LOG] AUTO-HEN: sending %s (%d bytes) to %s:9021" %
              (os.path.basename(AUTO_HEN_CLI), len(data), PS5_IP), flush=True)
        set_hen_status("sending", "Sending %s (%d MB) to the PS5..." %
                       (os.path.basename(AUTO_HEN_CLI), len(data) // (1024 * 1024)))
        sock = socket.create_connection((PS5_IP, 9021), timeout=10)
        sock.settimeout(60)
        t0 = time.time()
        sock.sendall(data)
        sent_s = time.time() - t0
        print("[LOG] AUTO-HEN: sent in %.2fs; HEN is injecting on Home; reading boot logs" % sent_s, flush=True)
        set_hen_status("sent", "Bootstrapper sent in %.2fs — stay on Home while HEN injects the Toolbox." % sent_s)
        sock.settimeout(1.0)
        deadline = time.time() + 100
        buf = b""
        while time.time() < deadline:
            try:
                chunk = sock.recv(4096)
                if not chunk:
                    break
                buf += chunk
                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    txt = line.decode("utf-8", "replace").strip()
                    if txt:
                        print("[LOG] HEN: " + txt, flush=True)
                        set_hen_status("booting", txt[:200])
            except socket.timeout:
                continue
        sock.close()
        if wait_port(PS5_IP, 9048, 30):
            print("[LOG] AUTO-HEN: HEN_LIVE (TCP 9048 open)", flush=True)
            set_hen_status("live", "HEN live (TCP 9048 open).")
        else:
            print("[LOG] AUTO-HEN: sent but TCP 9048 did not open", flush=True)
            set_hen_status("stalled", "Bootstrapper sent, but TCP 9048 did not open. Press Load HEN to retry.")
    except Exception as exc:
        print("[LOG] AUTO-HEN: failed: %s" % exc, flush=True)
        set_hen_status("failed", "HEN send failed: %s" % exc)
    finally:
        with _AUTO_HEN_LOCK:
            _AUTO_HEN_STARTED = False


def start_auto_hen(force=False):
    global _AUTO_HEN_STARTED
    if not AUTO_HEN:
        return
    with _AUTO_HEN_LOCK:
        if _AUTO_HEN_STARTED:
            return
        _AUTO_HEN_STARTED = True
    threading.Thread(target=auto_hen_worker, args=(force,), daemon=True).start()


def shellui_reset_worker(was_connected):
    global _SHELLUI_RESET_STARTED
    try:
        set_shellui_reset_status("running", "Resetting ShellUI and re-injecting the Toolbox...")
        if not wait_port(PS5_IP, 9021, 3):
            set_shellui_reset_status("failed", "Jailbreak socksrv (TCP 9021) is not running.")
            return
        if not os.path.isfile(SHELLUI_RESET_HELPER):
            set_shellui_reset_status("failed", "ShellUI reset helper missing on host: %s" %
                                     os.path.basename(SHELLUI_RESET_HELPER))
            return
        with open(SHELLUI_RESET_HELPER, "rb") as fp:
            data = fp.read()
        print("[LOG] SHELLUI_RESET: sending %s (%d bytes) to %s:9021" %
              (os.path.basename(SHELLUI_RESET_HELPER), len(data), PS5_IP), flush=True)
        sock = socket.create_connection((PS5_IP, 9021), timeout=10)
        sock.settimeout(10)
        sock.sendall(data)
        try:
            sock.shutdown(socket.SHUT_WR)
        except OSError:
            pass
        sock.close()
        print("[LOG] SHELLUI_RESET: helper sent; waiting for ShellUI respawn and Toolbox", flush=True)
        set_shellui_reset_status("running", "ShellUI reset sent; waiting for the Toolbox to reconnect...")

        # If ShellUI was connected before the reset, wait for the old bridge to
        # drop first so a stale health=true cannot be mistaken for success.
        if was_connected:
            down_deadline = time.time() + 12
            saw_down = False
            while time.time() < down_deadline:
                if not hen_health_shellui(0.5):
                    saw_down = True
                    break
                time.sleep(0.25)
            if not saw_down:
                set_shellui_reset_status("failed", "ShellUI did not restart; try Reload HEN.")
                return

        up_deadline = time.time() + 75
        while time.time() < up_deadline:
            if port_open(PS5_IP, 5055, 0.4) and hen_health_shellui(0.8):
                print("[LOG] SHELLUI_RESET: Toolbox reconnected (shellui:true)", flush=True)
                set_shellui_reset_status("done", "ShellUI reset — Toolbox reconnected.")
                return
            time.sleep(0.5)
        set_shellui_reset_status(
            "failed", "ShellUI reset sent, but the Toolbox did not reconnect. Try Reload HEN.")
    except Exception as exc:
        print("[LOG] SHELLUI_RESET: failed: %s" % exc, flush=True)
        set_shellui_reset_status("failed", "ShellUI reset failed: %s" % exc)
    finally:
        with _SHELLUI_RESET_LOCK:
            _SHELLUI_RESET_STARTED = False


def start_shellui_reset():
    global _SHELLUI_RESET_STARTED
    with _SHELLUI_RESET_LOCK:
        if _SHELLUI_RESET_STARTED:
            return
        _SHELLUI_RESET_STARTED = True
    state = console_state(force=True)
    was_connected = bool(state.get("shellui"))
    print("[LOG] SHELLUI_RESET requested (shellui=%s, hen_running=%s)" %
          ("true" if was_connected else "false",
           "true" if state.get("hen_running") else "false"), flush=True)
    threading.Thread(target=shellui_reset_worker, args=(was_connected,), daemon=True).start()


def payload_catalog_instance():
    global _PAYLOAD_CATALOG
    if _PAYLOAD_CATALOG is None:
        with _PAYLOAD_CATALOG_LOCK:
            if _PAYLOAD_CATALOG is None:
                _PAYLOAD_CATALOG = PayloadCatalog(
                    ROOT, catalog_path=os.environ.get("INKJET_CATALOG_PATH") or None)
    return _PAYLOAD_CATALOG


def remote_payload_catalog(force=False):
    """Fetch and validate the repo's live catalog; returns (catalog, error)."""
    if not REMOTE_CATALOG_URL or REMOTE_CATALOG_URL.lower() == "off":
        return None, ""
    with _REMOTE_CATALOG_LOCK:
        now = time.time()
        if (not force and _REMOTE_CATALOG["catalog"] is not None and
                now - _REMOTE_CATALOG["time"] < 120):
            return _REMOTE_CATALOG["catalog"], ""
        try:
            request = urllib.request.Request(
                REMOTE_CATALOG_URL, headers={"User-Agent": "Kraken-Inkjet/payload-catalog"})
            with urllib.request.urlopen(request, timeout=REMOTE_CATALOG_TIMEOUT) as response:
                data = response.read(2 * 1024 * 1024 + 1)
            if len(data) > 2 * 1024 * 1024:
                raise ValueError("remote catalog is too large")
            json.loads(data.decode("utf-8"))
            cache_dir = os.path.join(ROOT, "cache")
            os.makedirs(cache_dir, exist_ok=True)
            path = os.path.join(cache_dir, "remote-catalog.json")
            temporary = path + ".tmp.%d" % os.getpid()
            with open(temporary, "wb") as fp:
                fp.write(data)
            os.replace(temporary, path)
            catalog = PayloadCatalog(ROOT, catalog_path=path)
            entries = catalog.load()
            _REMOTE_CATALOG.update(time=now, catalog=catalog, entries=entries, error="")
            return catalog, ""
        except Exception as exc:
            _REMOTE_CATALOG["error"] = str(exc)
            return None, str(exc)


def package_catalog_for_updates(force_remote=False):
    """Return (catalog, entries, source, remote_error), preferring the live repo catalog."""
    remote, remote_error = remote_payload_catalog(force=force_remote)
    if remote is not None:
        with _REMOTE_CATALOG_LOCK:
            return remote, list(_REMOTE_CATALOG["entries"] or []), "remote", ""
    local = payload_catalog_instance()
    return local, local.load(), "local", remote_error


def content_version_tuple(text):
    if not isinstance(text, str):
        return None
    match = re.fullmatch(r"(\d{2})\.(\d{3})\.(\d{3})", text.strip())
    if not match:
        return None
    return tuple(int(part) for part in match.groups())


def package_version_options(entry):
    versions = [{
        "version": entry["version"],
        "content_version": entry.get("content_version"),
        "filename": entry.get("filename"),
        "size": entry["size"],
        "sha256": entry["sha256"],
        "current": True,
    }]
    for previous in entry.get("previous_versions") or []:
        versions.append({
            "version": previous["version"],
            "content_version": previous.get("content_version"),
            "filename": previous.get("filename", entry.get("filename")),
            "size": previous["size"],
            "sha256": previous["sha256"],
            "previous": True,
        })
    return versions


def package_entry_for_version(entry, version):
    if version == entry["version"]:
        chosen = dict(entry)
        chosen["selected_version"] = version
        return chosen
    for previous in entry.get("previous_versions") or []:
        if previous["version"] == version:
            chosen = dict(entry)
            chosen.update({
                "version": previous["version"],
                "content_version": previous.get("content_version"),
                "url": previous["url"],
                "sha256": previous["sha256"],
                "size": previous["size"],
                "filename": previous.get("filename", entry.get("filename")),
            })
            chosen["selected_version"] = version
            return chosen
    return None


def send_payload_9021(path, entry):
    """Send one verified payload ELF raw to socksrv :9021 and collect its output."""
    with open(path, "rb") as fp:
        data = fp.read()
    listen_seconds = float(entry.get("listen_seconds", 5.0))
    markers = [m.strip() for m in entry.get("stop_marker", "").split("|") if m.strip()]
    print("[LOG] PAYLOAD: sending %s (%d bytes) to %s:9021" %
          (entry["id"], len(data), PS5_IP), flush=True)
    sock = socket.create_connection((PS5_IP, 9021), timeout=10)
    sock.settimeout(10)
    start = time.time()
    try:
        sock.sendall(data)
        # elfldr parses the ELF from the stream itself; keep the write side
        # open while reading its output, like the kstuff/bootstrapper sender.
        sock.settimeout(0.5)
        chunks = bytearray()
        text = ""
        finished = False
        stopped = False
        truncated = False
        deadline = start + listen_seconds
        while time.time() < deadline:
            try:
                chunk = sock.recv(4096)
            except socket.timeout:
                continue
            if not chunk:
                finished = True
                break
            chunks.extend(chunk)
            text += chunk.decode("utf-8", "replace")
            if any(marker in text for marker in markers):
                stopped = True
                break
            if len(chunks) >= 64 * 1024:
                truncated = True
                break
    finally:
        sock.close()
    elapsed = round(time.time() - start, 2)
    text = text.replace("\x00", "")
    if truncated:
        text += "\n… output truncated"
    error = next((line.strip() for line in text.splitlines()
                  if "[elfldr.elf] Error" in line), "")
    for line in text.splitlines()[:40]:
        if line.strip():
            print("[LOG] PAYLOAD[%s]: %s" % (entry["id"], line[:200]), flush=True)
    if error:
        return {"ok": False, "error": error, "state": "failed", "output": text,
                "bytes": len(data), "elapsed": elapsed}
    state = "finished" if finished else ("running" if (stopped or text) else "silent")
    print("[LOG] PAYLOAD: %s %s in %.2fs (%d bytes output)" %
          (entry["id"], state, elapsed, len(text)), flush=True)
    return {"ok": True, "state": state, "output": text,
            "bytes": len(data), "elapsed": elapsed}


def valid_console_name(name):
    return (isinstance(name, str) and bool(CONSOLE_FILE_NAME_RE.match(name)) and
            not name.startswith(".") and ".." not in name)


def console_payload_name(entry):
    if entry.get("filename"):
        name = entry["filename"]
        if len(name) <= 96 and valid_console_name(name):
            return name
    version = entry.get("version") or "local"
    safe_version = re.sub(r"[^A-Za-z0-9._+-]", "_", str(version))[:32] or "local"
    name = "%s@%s.elf" % (entry["id"], safe_version)
    if len(name) > 96:
        name = name[:92] + ".elf"
    if not valid_console_name(name):
        raise RuntimeError("invalid console filename for %s" % entry["id"])
    return name


def ensure_console_files_helper(timeout=8.0):
    """Start the tiny TCP 9049 storage helper on the console if it is not up."""
    if port_open(PS5_IP, CONSOLE_FILES_PORT, 0.3):
        return
    if not os.path.isfile(INKJET_FILES_HELPER):
        raise RuntimeError("console files helper missing on host: %s" %
                           os.path.basename(INKJET_FILES_HELPER))
    with open(INKJET_FILES_HELPER, "rb") as fp:
        data = fp.read()
    print("[LOG] PAYLOAD_FILES: starting helper (%d bytes) on %s:%d" %
          (len(data), PS5_IP, CONSOLE_FILES_PORT), flush=True)
    sock = socket.create_connection((PS5_IP, 9021), timeout=10)
    sock.settimeout(0.5)
    try:
        sock.sendall(data)
        deadline = time.time() + 4.0
        buf = b""
        while time.time() < deadline:
            try:
                chunk = sock.recv(4096)
            except socket.timeout:
                continue
            if not chunk:
                break
            buf += chunk
            text = buf.decode("utf-8", "replace")
            if "[inkjet-files]" in text and ("ready on port" in text or "already running" in text or "ERROR" in text):
                print("[LOG] PAYLOAD_FILES: " + text.strip().replace("\n", " | ")[:200], flush=True)
                break
            if "[elfldr.elf] Error" in text:
                print("[LOG] PAYLOAD_FILES: " + text.strip()[:200], flush=True)
                break
    finally:
        sock.close()
    if not wait_port(PS5_IP, CONSOLE_FILES_PORT, timeout):
        raise RuntimeError("console files helper did not open TCP %d" % CONSOLE_FILES_PORT)


def console_files_request(line, data=None, timeout=30.0):
    ensure_console_files_helper()
    sock = socket.create_connection((PS5_IP, CONSOLE_FILES_PORT), timeout=5)
    sock.settimeout(timeout)
    try:
        sock.sendall((line + "\n").encode("utf-8"))
        if data:
            sock.sendall(data)
        collecting_list = line == "LIST"
        chunks = bytearray()
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                chunk = sock.recv(8192)
            except socket.timeout:
                break
            if not chunk:
                break
            chunks.extend(chunk)
            if collecting_list and b"\nEND\n" in chunks:
                break
            if not collecting_list and b"\n" in chunks:
                break
        text = chunks.decode("utf-8", "replace").strip()
        if not text:
            raise RuntimeError("console files helper returned no reply for %s" % line.split(" ", 1)[0])
        return text
    finally:
        sock.close()


def console_icon_request(command, timeout=40.0):
    """Run an icon command, restarting an old helper that predates the icon protocol."""
    reply = console_files_request(command, timeout=timeout)
    if "unknown command" in reply.lower():
        try:
            sock = socket.create_connection((PS5_IP, CONSOLE_FILES_PORT), timeout=2)
            try:
                sock.settimeout(2)
                sock.sendall(b"QUIT\n")
                try:
                    sock.recv(100)
                except OSError:
                    pass
            finally:
                sock.close()
        except OSError:
            pass
        time.sleep(0.25)
        reply = console_files_request(command, timeout=timeout)
    return reply


def console_list_saved():
    text = console_files_request("LIST")
    lines = text.splitlines()
    if not lines or not lines[0].startswith("OK "):
        raise RuntimeError("console files helper list failed: %s" % (lines[0] if lines else "empty"))
    files = []
    for line in lines[1:]:
        if line == "END":
            break
        if not line.startswith("FILE "):
            continue
        parts = line.split()
        if len(parts) != 4:
            continue
        name, size, sha = parts[1], parts[2], parts[3]
        if not valid_console_name(name):
            continue
        try:
            size_int = int(size)
        except ValueError:
            continue
        entry = {"name": name, "size": size_int, "sha256": sha}
        if "@" in name:
            entry["id"], entry["version"] = name.rsplit("@", 1)
            entry["version"] = entry["version"].rsplit(".", 1)[0]
        else:
            entry["id"] = name[:-4] if name.endswith(".elf") else name
            entry["version"] = "local"
        files.append(entry)
    return files


def console_save_payload(entry, path):
    name = console_payload_name(entry)
    with open(path, "rb") as fp:
        data = fp.read()
    reply = console_files_request("SAVE %s %d %s" % (name, len(data), entry["sha256"]), data=data, timeout=60.0)
    if not reply.startswith("OK saved "):
        raise RuntimeError("console files helper save failed: %s" % reply[:200])
    return name


def console_delete_saved(name):
    reply = console_files_request("DELETE %s" % name)
    if not reply.startswith("OK deleted "):
        raise RuntimeError("console files helper delete failed: %s" % reply[:200])
    return reply.endswith(" 1")


HOMEBREW_ROOT = "/data/homebrew"


def console_homebrew_rel(path):
    if not isinstance(path, str) or not path.startswith(HOMEBREW_ROOT + "/"):
        raise RuntimeError("target must be under %s/: %r" % (HOMEBREW_ROOT, path))
    rel = path[len(HOMEBREW_ROOT) + 1:].strip("/")
    parts = rel.split("/")
    if not rel or any(not part or part == ".." for part in parts):
        raise RuntimeError("invalid target path: %r" % path)
    return rel


def quit_console_files_helper():
    try:
        sock = socket.create_connection((PS5_IP, CONSOLE_FILES_PORT), timeout=2)
        try:
            sock.settimeout(2)
            sock.sendall(b"QUIT\n")
            try:
                sock.recv(100)
            except OSError:
                pass
        finally:
            sock.close()
    except OSError:
        pass
    time.sleep(0.25)


def ensure_console_files_protocol():
    """Make sure the running TCP 9049 helper supports STAT/VERSION/HASH/UNPACK/RMTREE."""
    ensure_console_files_helper()
    reply = console_files_request("STAT PPSA99177.ffpkg", timeout=10.0).strip()
    version_reply = console_files_request("VERSION __kraken_probe__", timeout=10.0).strip()
    if "unknown command" in reply.lower() or "unknown command" in version_reply.lower():
        quit_console_files_helper()
        ensure_console_files_helper()
        reply = console_files_request("STAT PPSA99177.ffpkg", timeout=10.0).strip()
        version_reply = console_files_request("VERSION __kraken_probe__", timeout=10.0).strip()
    if not reply.startswith("OK ") or not version_reply.startswith("OK "):
        raise RuntimeError("console helper protocol check failed: %s / %s" %
                           (reply[:120], version_reply[:120]))


def console_path_exists(rel, timeout=10.0):
    reply = console_files_request("STAT " + rel, timeout=timeout).strip()
    if reply.startswith("OK 1"):
        return True
    if reply == "OK 0" or reply.startswith("OK 0 "):
        return False
    raise RuntimeError("console stat failed: %s" % reply[:160])


def console_package_installed(entry):
    rel = console_homebrew_rel(entry["target"])
    if str(entry.get("filename", "")).lower().endswith(".zip"):
        rel += "/eboot.bin"
    return console_path_exists(rel)


def console_package_statuses(entries):
    ensure_console_files_protocol()
    result = {}
    for entry in entries:
        if entry.get("type") != "package":
            continue
        result[entry["id"]] = {
            "installed": console_package_installed(entry),
            "target": entry["target"],
        }
    return result


def console_package_update_info(entry):
    """Read the installed version/hash and compare it with a catalog package entry."""
    rel = console_homebrew_rel(entry["target"])
    is_zip = str(entry.get("filename", "")).lower().endswith(".zip")
    versions = package_version_options(entry)
    info = {
        "id": entry["id"],
        "name": entry["name"],
        "target": entry["target"],
        "filename": entry.get("filename"),
        "size": entry["size"],
        "sha256": entry["sha256"],
        "latest_version": entry["version"],
        "latest_content_version": entry.get("content_version"),
        "installed": False,
        "installed_version": None,
        "installed_content_version": None,
        "installed_sha256": None,
        "update_available": False,
        "state": "not_installed",
        "available_versions": versions,
        "previous_versions": len(entry.get("previous_versions") or []),
    }
    if not console_package_installed(entry):
        return info
    info["installed"] = True
    if is_zip:
        reply = console_files_request(
            "VERSION " + rel + "/sce_sys/param.json", timeout=20.0).strip()
        content_version = None
        if reply.startswith("OK "):
            candidate = reply[3:].strip()
            if content_version_tuple(candidate):
                content_version = candidate
        info["installed_content_version"] = content_version
        matched = None
        for version in versions:
            if content_version and version.get("content_version") == content_version:
                matched = version
                break
        info["installed_version"] = (matched["version"] if matched else (content_version or "unknown"))
        installed_tuple = content_version_tuple(content_version)
        latest_tuple = content_version_tuple(entry.get("content_version"))
        if installed_tuple is not None and latest_tuple is not None:
            if installed_tuple < latest_tuple:
                info["update_available"] = True
                info["state"] = "update_available"
            elif installed_tuple == latest_tuple:
                info["state"] = "up_to_date"
            else:
                info["state"] = "newer"
        else:
            info["state"] = "unknown"
            if matched is None and content_version and content_version != entry.get("content_version"):
                info["update_available"] = True
                info["state"] = "update_available"
        for version in versions:
            version["installed"] = bool(
                content_version and version.get("content_version") == content_version)
    else:
        reply = console_files_request("HASH " + rel, timeout=120.0).strip()
        installed_sha = None
        if reply.startswith("OK 1 "):
            parts = reply.split()
            if len(parts) >= 4:
                installed_sha = parts[3].lower()
        info["installed_sha256"] = installed_sha
        matched = None
        for version in versions:
            if installed_sha and version.get("sha256") == installed_sha:
                matched = version
                break
        if installed_sha:
            info["installed_version"] = matched["version"] if matched else "unknown"
            info["installed_content_version"] = matched.get("content_version") if matched else None
            if installed_sha != entry["sha256"]:
                info["update_available"] = True
                info["state"] = "update_available"
            else:
                info["state"] = "up_to_date"
        else:
            info["installed_version"] = "unknown"
            info["state"] = "unknown"
        for version in versions:
            version["installed"] = bool(
                installed_sha and version.get("sha256") == installed_sha)
    return info


def console_packages_update_overview(entries):
    ensure_console_files_protocol()
    packages = {}
    for entry in entries:
        if entry.get("type") == "package":
            packages[entry["id"]] = console_package_update_info(entry)
    updates = [item for item in packages.values() if item.get("update_available")]
    return packages, updates


def console_rmtree_rel(rel):
    reply = console_files_request("RMTREE " + rel, timeout=60.0).strip()
    if not reply.startswith("OK "):
        raise RuntimeError("console remove tree failed: %s" % reply[:160])


def console_package_remove(entry):
    rel = console_homebrew_rel(entry["target"])
    ensure_console_files_protocol()
    console_rmtree_rel(rel)


def console_unpack_package(entry, path, progress=None):
    target = console_homebrew_rel(entry["target"])
    is_zip = str(entry.get("filename", "")).lower().endswith(".zip")
    extras = set(entry.get("install_extra") or [])
    top = target.split("/")[0]
    ensure_console_files_protocol()
    if is_zip:
        console_rmtree_rel(target)
    sock = socket.create_connection((PS5_IP, CONSOLE_FILES_PORT), timeout=10)
    sock.settimeout(300)
    files = dirs = total = 0
    sent_total = 0
    total_files = 0
    total_bytes = 0
    included = []
    if is_zip:
        with zipfile.ZipFile(path) as zf:
            for info in zf.infolist():
                name = info.filename.replace("\\", "/")
                if name.startswith("./"):
                    name = name[2:]
                if not name or name.startswith("/"):
                    continue
                parts = name.split("/")
                if ".." in parts or not parts[0]:
                    continue
                if parts[0] != top and parts[0] not in extras:
                    continue
                included.append((info, name))
                if not info.is_dir():
                    total_files += 1
                    total_bytes += info.file_size
    else:
        total_files = 1
        total_bytes = os.path.getsize(path)
    if progress:
        progress({"phase": "transfer", "files": 0, "total_files": total_files,
                  "dirs": 0, "bytes": 0, "total_bytes": total_bytes,
                  "message": "Installing files to %s…" % entry["target"]})
    last_report = [0.0]
    def report_progress():
        if not progress:
            return
        now = time.monotonic()
        if now - last_report[0] >= 0.15 or sent_total == total_bytes:
            last_report[0] = now
            progress({"phase": "transfer", "files": files, "total_files": total_files,
                      "dirs": dirs, "bytes": sent_total, "total_bytes": total_bytes,
                      "message": "Installing files to %s…" % entry["target"]})
    start = time.time()
    try:
        sock.sendall(b"UNPACK\n")
        if is_zip:
            with zipfile.ZipFile(path) as zf:
                for info, name in included:
                    if info.is_dir():
                        rel = name.rstrip("/")
                        if not rel:
                            continue
                        sock.sendall(("D %s\n" % rel).encode("utf-8"))
                        dirs += 1
                        report_progress()
                    else:
                        rel = name
                        size = info.file_size
                        sock.sendall(("F %s %d\n" % (rel, size)).encode("utf-8"))
                        sent = 0
                        with zf.open(info) as src:
                            while True:
                                chunk = src.read(65536)
                                if not chunk:
                                    break
                                sock.sendall(chunk)
                                sent += len(chunk)
                                sent_total += len(chunk)
                                report_progress()
                        if sent != size:
                            raise RuntimeError("short zip entry %s" % rel)
                        files += 1
                        total += size
                        report_progress()
        else:
            size = os.path.getsize(path)
            sock.sendall(("F %s %d\n" % (target, size)).encode("utf-8"))
            sent = 0
            with open(path, "rb") as src:
                while True:
                    chunk = src.read(65536)
                    if not chunk:
                        break
                    sock.sendall(chunk)
                    sent += len(chunk)
                    sent_total += len(chunk)
                    report_progress()
            if sent != size:
                raise RuntimeError("short read for %s" % path)
            files = 1
            total = size
            report_progress()
        sock.sendall(b"END\n")
        buf = bytearray()
        while b"\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                break
            buf.extend(chunk)
        reply = bytes(buf).decode("utf-8", "replace").strip()
        if not reply.startswith("OK unpacked"):
            raise RuntimeError("console unpack failed: %s" % reply[:200])
    finally:
        sock.close()
    elapsed = round(time.time() - start, 2)
    print("[LOG] PACKAGE_INSTALL: %s files=%d dirs=%d bytes=%d in %.2fs" %
          (entry["id"], files, dirs, total, elapsed), flush=True)
    return {"files": files, "dirs": dirs, "bytes": total, "elapsed": elapsed,
            "total_files": total_files, "total_bytes": total_bytes}


def run_elfldr_file_uri(name, listen_seconds=5.0, stop_marker=""):
    uri = "file:" + CONSOLE_PAYLOAD_DIR + "/" + name
    target = "/?uri=" + urllib.parse.quote(uri, safe="")
    markers = [m.strip() for m in stop_marker.split("|") if m.strip()]
    print("[LOG] PAYLOAD_SAVED: running file:%s on %s:9021" % (uri, PS5_IP), flush=True)
    sock = socket.create_connection((PS5_IP, 9021), timeout=10)
    sock.settimeout(10)
    start = time.time()
    try:
        request = ("GET %s HTTP/1.1\r\nHost: 127.0.0.1:9021\r\nConnection: close\r\n\r\n" % target).encode("utf-8")
        sock.sendall(request)
        sock.settimeout(0.5)
        chunks = bytearray()
        finished = False
        stopped = False
        truncated = False
        deadline = start + float(listen_seconds)
        while time.time() < deadline:
            try:
                chunk = sock.recv(4096)
            except socket.timeout:
                continue
            if not chunk:
                finished = True
                break
            chunks.extend(chunk)
            text = chunks.decode("utf-8", "replace")
            if any(marker in text for marker in markers):
                stopped = True
                break
            if len(chunks) >= 128 * 1024:
                truncated = True
                break
    finally:
        sock.close()
    elapsed = round(time.time() - start, 2)
    raw = bytes(chunks)
    status = 0
    body = raw
    if raw.startswith(b"HTTP/"):
        header_end = raw.find(b"\r\n\r\n")
        if header_end < 0:
            return {"ok": False, "error": "elfldr sent an incomplete HTTP response", "state": "failed", "output": "", "elapsed": elapsed}
        header = raw[:header_end].decode("utf-8", "replace").splitlines()
        if header:
            try:
                status = int(header[0].split()[1])
            except (IndexError, ValueError):
                status = 0
        body = raw[header_end + 4:]
        if status != 200:
            return {"ok": False, "error": "elfldr returned HTTP %s" % status, "state": "failed", "output": body.decode("utf-8", "replace"), "elapsed": elapsed}
    text = body.decode("utf-8", "replace").replace("\x00", "")
    if truncated:
        text += "\n… output truncated"
    error = next((line.strip() for line in text.splitlines() if "[elfldr.elf] Error" in line), "")
    for line in text.splitlines()[:40]:
        if line.strip():
            print("[LOG] PAYLOAD[%s]: %s" % (name, line[:200]), flush=True)
    if error:
        return {"ok": False, "error": error, "state": "failed", "output": text, "elapsed": elapsed}
    state = "finished" if finished else ("running" if (stopped or text) else "silent")
    print("[LOG] PAYLOAD_SAVED: %s %s in %.2fs (%d bytes output)" %
          (name, state, elapsed, len(text)), flush=True)
    return {"ok": True, "state": state, "output": text, "elapsed": elapsed}


def catalog_entry_for_saved(saved_entry):
    try:
        entries = payload_catalog_instance().load()
    except CatalogError:
        return None
    for entry in entries:
        if entry["id"] == saved_entry.get("id"):
            return entry
    return None


class RequestHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 30

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_request(self, code="-", size="-"):
        if not self.path.startswith(("/beacon/", "/inkjet/log")):
            print("[LOG] %s %s %s" % (self.command, self.path, code), flush=True)

    def log_error(self, fmt, *args):
        print("[LOG][ERR] " + (fmt % args), flush=True)

    def replace_locale(self):
        self.path = re.sub(r"^\/document\/(\w{2})\/ps5", "/document/en/ps5", self.path)

    def serve_inkjet_index(self):
        path = os.path.join(ROOT, "document", "en", "ps5", "index.html")
        with open(path, "r", encoding="utf-8") as fp:
            html = fp.read()
        cfg = []
        if AUTO_JAILBREAK:
            cfg.append("window.AUTO_JAILBREAK = true;")
        if EXPERIMENTAL_MODE:
            cfg.append("window.KRAKEN_ENGINE = 'galberik';")
            cfg.append("window.KRAKEN_EXPERIMENTAL = true;")
            cfg.append("window.HEN_AUTO_LOAD = false;")
        probe = ACTIVE_PROBE.strip()
        if probe and re.match(r"^[A-Za-z0-9._-]+\.js$", probe):
            cfg.append("window.POC_SCRIPT = %s;" % json.dumps(probe))
        if cfg:
            inject = "<script>\n" + "\n".join(cfg) + "\n</script>\n"
            html = html.replace("</head>", inject + "</head>", 1)
        body = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_json_response(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_payload_catalog(self):
        note_guide_seen()
        try:
            payloads = payload_catalog_instance().public_list()
            self.send_json_response(200, {
                "payloads": payloads,
                "busy": bool(_PAYLOAD_RUN["busy"]),
                "active": _PAYLOAD_RUN["id"],
                "ps5_ip": PS5_IP,
            })
        except CatalogError as exc:
            self.send_json_response(500, {"payloads": [], "error": str(exc)})
        return None

    def handle_payload_run(self):
        learn_ps5_ip(self.client_address)
        try:
            length = max(0, int(self.headers.get("Content-Length", "0")))
        except (TypeError, ValueError):
            return self.send_json_response(400, {"ok": False, "error": "Invalid Content-Length"})
        if length <= 0 or length > 4096:
            return self.send_json_response(400, {"ok": False, "error": "Send a small JSON body with a payload id"})
        raw = self.rfile.read(length)
        try:
            request = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return self.send_json_response(400, {"ok": False, "error": "Invalid JSON body"})
        payload_id = request.get("id") if isinstance(request, dict) else None
        if not isinstance(payload_id, str) or not payload_id:
            return self.send_json_response(400, {"ok": False, "error": "Missing payload id"})
        if not _PAYLOAD_RUN_LOCK.acquire(blocking=False):
            return self.send_json_response(409, {
                "ok": False, "error": "Another payload is still being sent; wait and try again.",
            })
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": payload_id, "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {
                    "ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open). Press Jailbreak first.",
                })
            try:
                path, entry = payload_catalog_instance().resolve(payload_id)
            except CatalogError as exc:
                code = 404 if str(exc).startswith("unknown payload") else 400
                return self.send_json_response(code, {"ok": False, "error": str(exc)})
            try:
                result = send_payload_9021(path, entry)
            except OSError as exc:
                return self.send_json_response(502, {
                    "ok": False, "error": "Could not send %s to PS5:9021: %s" % (entry["id"], exc),
                })
            if not result.get("ok"):
                return self.send_json_response(502, dict(result, id=entry["id"], name=entry["name"]))
            response = {"ok": True, "id": entry["id"], "name": entry["name"]}
            if "web_port" in entry:
                response["web_port"] = entry["web_port"]
            response.update(result)
            return self.send_json_response(200, response)
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def read_json_request(self, max_len=4096):
        try:
            length = max(0, int(self.headers.get("Content-Length", "0")))
        except (TypeError, ValueError):
            return None, (400, "Invalid Content-Length")
        if length <= 0 or length > max_len:
            return None, (400, "Send a small JSON body")
        raw = self.rfile.read(length)
        try:
            request = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return None, (400, "Invalid JSON body")
        if not isinstance(request, dict):
            return None, (400, "JSON body must be an object")
        return request, None

    def handle_payload_save(self):
        learn_ps5_ip(self.client_address)
        request, error = self.read_json_request()
        if error:
            return self.send_json_response(error[0], {"ok": False, "error": error[1]})
        payload_id = request.get("id")
        if not isinstance(payload_id, str) or not payload_id:
            return self.send_json_response(400, {"ok": False, "error": "Missing payload id"})
        if not _PAYLOAD_RUN_LOCK.acquire(blocking=False):
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": "save:" + payload_id, "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                path, entry = payload_catalog_instance().resolve(payload_id)
                name = console_save_payload(entry, path)
            except CatalogError as exc:
                code = 404 if str(exc).startswith("unknown payload") else 400
                return self.send_json_response(code, {"ok": False, "error": str(exc)})
            except (OSError, RuntimeError) as exc:
                return self.send_json_response(502, {"ok": False, "error": "Save failed: %s" % exc})
            return self.send_json_response(200, {
                "ok": True, "id": entry["id"], "name": name,
                "path": CONSOLE_PAYLOAD_DIR + "/" + name,
                "size": entry["size"], "sha256": entry["sha256"],
                "version": entry.get("version", "local"),
            })
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def handle_payload_saved_list(self):
        note_guide_seen()
        if not _PAYLOAD_RUN_LOCK.acquire(timeout=10):
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": "saved:list", "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                files = console_list_saved()
            except (OSError, RuntimeError) as exc:
                return self.send_json_response(502, {"ok": False, "error": "List failed: %s" % exc})
            return self.send_json_response(200, {"ok": True, "files": files, "ps5_ip": PS5_IP})
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def handle_payload_saved_delete(self):
        learn_ps5_ip(self.client_address)
        request, error = self.read_json_request()
        if error:
            return self.send_json_response(error[0], {"ok": False, "error": error[1]})
        name = request.get("name")
        if not valid_console_name(name):
            return self.send_json_response(400, {"ok": False, "error": "Invalid saved payload name"})
        if not _PAYLOAD_RUN_LOCK.acquire(blocking=False):
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": "saved:delete", "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                deleted = console_delete_saved(name)
            except (OSError, RuntimeError) as exc:
                return self.send_json_response(502, {"ok": False, "error": "Delete failed: %s" % exc})
            return self.send_json_response(200, {"ok": True, "name": name, "deleted": deleted})
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def handle_payload_saved_run(self):
        learn_ps5_ip(self.client_address)
        request, error = self.read_json_request()
        if error:
            return self.send_json_response(error[0], {"ok": False, "error": error[1]})
        name = request.get("name")
        if not valid_console_name(name):
            return self.send_json_response(400, {"ok": False, "error": "Invalid saved payload name"})
        if not _PAYLOAD_RUN_LOCK.acquire(blocking=False):
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": "saved:" + name, "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                files = console_list_saved()
            except (OSError, RuntimeError) as exc:
                return self.send_json_response(502, {"ok": False, "error": "Could not check saved payloads: %s" % exc})
            saved = next((item for item in files if item["name"] == name), None)
            if saved is None:
                return self.send_json_response(404, {"ok": False, "error": "Saved payload not found: %s" % name})
            entry = catalog_entry_for_saved(saved)
            listen_seconds = float(entry.get("listen_seconds", 5.0)) if entry else 5.0
            stop_marker = entry.get("stop_marker", "") if entry else ""
            try:
                result = run_elfldr_file_uri(name, listen_seconds=listen_seconds, stop_marker=stop_marker)
            except OSError as exc:
                return self.send_json_response(502, {"ok": False, "error": "Could not run saved payload: %s" % exc})
            if not result.get("ok"):
                return self.send_json_response(502, dict(result, ok=False, name=name))
            response = {"ok": True, "name": name, "id": saved.get("id", name)}
            if saved.get("version") and saved.get("version") != "local":
                response["version"] = saved["version"]
            if entry and "web_port" in entry:
                response["web_port"] = entry["web_port"]
            response.update(result)
            return self.send_json_response(200, response)
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def handle_icon_command(self, command, timeout, busy_name):
        acquired = _PAYLOAD_RUN_LOCK.acquire(timeout=10) if command == "ICON_STATUS" else _PAYLOAD_RUN_LOCK.acquire(blocking=False)
        if not acquired:
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": busy_name, "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                reply = console_icon_request(command, timeout=timeout).strip()
            except (OSError, RuntimeError) as exc:
                return self.send_json_response(502, {"ok": False, "error": "Icon helper failed: %s" % exc})
            if reply.startswith("OK"):
                detail = reply[2:].strip() or "ok"
                return self.send_json_response(200, {"ok": True, "state": detail})
            return self.send_json_response(502, {"ok": False, "error": reply or "Icon helper returned no result"})
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def handle_icon_status(self):
        note_guide_seen()
        return self.handle_icon_command("ICON_STATUS", 10.0, "icon:status")

    def handle_icon_install(self):
        learn_ps5_ip(self.client_address)
        return self.handle_icon_command("ICON_INSTALL", 40.0, "icon:install")

    def handle_icon_remove(self):
        learn_ps5_ip(self.client_address)
        return self.handle_icon_command("ICON_REMOVE", 40.0, "icon:remove")

    def handle_packages_status(self):
        note_guide_seen()
        if not _PAYLOAD_RUN_LOCK.acquire(timeout=10):
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": "packages:status", "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                entries = payload_catalog_instance().load()
                packages = console_package_statuses(entries)
            except (OSError, RuntimeError, CatalogError) as exc:
                return self.send_json_response(502, {"ok": False, "error": "Package status failed: %s" % exc})
            return self.send_json_response(200, {"ok": True, "packages": packages})
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def handle_packages_updates(self):
        note_guide_seen()
        query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        force_remote = (query.get("refresh", ["0"])[0].lower() in ("1", "true", "yes", "force"))
        if not _PAYLOAD_RUN_LOCK.acquire(timeout=10):
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": "packages:updates", "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                _, entries, source, remote_error = package_catalog_for_updates(force_remote=force_remote)
                packages, updates = console_packages_update_overview(entries)
            except (OSError, RuntimeError, CatalogError) as exc:
                return self.send_json_response(502, {"ok": False, "error": "Package update check failed: %s" % exc})
            return self.send_json_response(200, {
                "ok": True,
                "checked_at": int(time.time()),
                "source": source,
                "remote_error": remote_error,
                "packages": packages,
                "updates": updates,
                "update_count": len(updates),
            })
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def handle_package_progress(self):
        return self.send_json_response(200, {"ok": True, "progress": package_progress_snapshot()})

    def handle_package_remove(self):
        learn_ps5_ip(self.client_address)
        request, error = self.read_json_request()
        if error:
            return self.send_json_response(error[0], {"ok": False, "error": error[1]})
        payload_id = request.get("id")
        if not isinstance(payload_id, str) or not payload_id:
            return self.send_json_response(400, {"ok": False, "error": "Missing package id"})
        if not _PAYLOAD_RUN_LOCK.acquire(blocking=False):
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": "package-remove:" + payload_id, "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                entries = payload_catalog_instance().load()
                entry = next((e for e in entries if e["id"] == payload_id), None)
                if entry is None:
                    return self.send_json_response(404, {"ok": False, "error": "Unknown package: %s" % payload_id})
                if entry.get("type") != "package":
                    return self.send_json_response(400, {"ok": False, "error": "%s is not a folder-app package" % payload_id})
                console_package_remove(entry)
            except CatalogError as exc:
                return self.send_json_response(400, {"ok": False, "error": str(exc)})
            except (OSError, RuntimeError) as exc:
                return self.send_json_response(502, {"ok": False, "error": "Remove failed: %s" % exc})
            print("[LOG] PACKAGE_REMOVE: %s target=%s" % (entry["id"], entry["target"]), flush=True)
            return self.send_json_response(200, {
                "ok": True, "id": entry["id"], "name": entry["name"],
                "target": entry["target"], "installed": False, "removed": True,
            })
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def handle_package_install(self):
        learn_ps5_ip(self.client_address)
        request, error = self.read_json_request()
        if error:
            return self.send_json_response(error[0], {"ok": False, "error": error[1]})
        payload_id = request.get("id")
        if not isinstance(payload_id, str) or not payload_id:
            return self.send_json_response(400, {"ok": False, "error": "Missing package id"})
        requested_version = request.get("version")
        if requested_version is not None:
            if not isinstance(requested_version, str) or not VERSION_RE.match(requested_version):
                return self.send_json_response(400, {"ok": False, "error": "Invalid package version"})
        if not _PAYLOAD_RUN_LOCK.acquire(blocking=False):
            return self.send_json_response(409, {"ok": False, "error": "Another payload operation is still running; wait and try again."})
        try:
            _PAYLOAD_RUN.update({"busy": True, "id": "package:" + payload_id, "started": int(time.time())})
            state = console_state(force=True)
            if not state.get("jailbroken"):
                return self.send_json_response(503, {"ok": False, "error": "PS5 is not jailbroken yet (TCP 9021 is not open)."})
            try:
                yes, entries, _, _ = package_catalog_for_updates()
                entry = next((e for e in entries if e["id"] == payload_id), None)
                if entry is None:
                    return self.send_json_response(404, {"ok": False, "error": "Unknown package: %s" % payload_id})
                if entry.get("type") != "package":
                    return self.send_json_response(400, {"ok": False, "error": "%s is not a folder-app package" % payload_id})
                chosen = entry
                if requested_version is not None:
                    chosen = package_entry_for_version(entry, requested_version)
                    if chosen is None:
                        return self.send_json_response(404, {"ok": False, "error": "Unknown package version: %s" % requested_version})
                started = time.time()
                reset_package_progress(entry["id"], entry["name"], entry["target"])

                def on_download(done, total, cached):
                    if cached:
                        update_package_progress(phase="prepare", download=done, total_download=total,
                                                did_download=False, message="Package cached on host — preparing…")
                    else:
                        update_package_progress(phase="download", download=done, total_download=total,
                                                did_download=True, message="Downloading archive from GitHub…")

                path, chosen = yes.resolve_entry(chosen, progress=on_download)
                if request.get("uninstall") or (requested_version is not None and requested_version != entry["version"]):
                    update_package_progress(phase="prepare", message="Uninstalling current %s…" % entry["name"])
                    console_package_remove(entry)
                update_package_progress(phase="prepare", message="Verifying archive and preparing files…")
                result = console_unpack_package(chosen, path, progress=lambda fields: update_package_progress(**fields))
            except CatalogError as exc:
                update_package_progress(active=False, phase="error", error=str(exc), message=str(exc))
                return self.send_json_response(400, {"ok": False, "error": str(exc)})
            except (OSError, RuntimeError, zipfile.BadZipFile) as exc:
                update_package_progress(active=False, phase="error", error=str(exc), message=str(exc))
                return self.send_json_response(502, {"ok": False, "error": "Install failed: %s" % exc})
            update_package_progress(
                active=False, phase="done", files=result["files"],
                total_files=result.get("total_files", result["files"]),
                dirs=result["dirs"], bytes=result["bytes"],
                total_bytes=result.get("total_bytes", result["bytes"]),
                message="Installed", error="",
            )
            response = {
                "ok": True, "id": entry["id"], "name": entry["name"],
                "target": entry["target"], "installed": True,
                "version": chosen.get("version", entry["version"]),
                "content_version": chosen.get("content_version"),
                "sha256": chosen["sha256"], "size": chosen["size"],
                "total_elapsed": round(time.time() - started, 2),
            }
            response.update(result)
            return self.send_json_response(200, response)
        finally:
            _PAYLOAD_RUN.update({"busy": False, "id": None, "started": 0})
            _PAYLOAD_RUN_LOCK.release()

    def do_GET(self):
        learn_ps5_ip(self.client_address)
        if self.path.startswith("/document/en/ps5/index.html") and "frame=1" in self.path:
            self.path = "/document/en/ps5/frame_probe.html"
        self.replace_locale()
        path_only = self.path.split("?", 1)[0]
        if path_only == "/payloads/catalog":
            return self.handle_payload_catalog()
        if path_only == "/payloads/saved":
            return self.handle_payload_saved_list()
        if path_only == "/packages/status":
            return self.handle_packages_status()
        if path_only == "/packages/updates":
            return self.handle_packages_updates()
        if path_only == "/packages/progress":
            return self.handle_package_progress()
        if path_only == "/icon/status":
            return self.handle_icon_status()
        if path_only == "/hen/status":
            note_guide_seen()
            body = json.dumps(hen_status_snapshot()).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return None
        if path_only in ("/probe/tracker", "/probe/tracker.html"):
            try:
                report = probe_tracker_instance().stats()
                body = probe_tracker.render_html(report).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except Exception as exc:
                body = ("probe tracker error: %s" % exc).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            return None
        if path_only in ("/probe/current.svg", "/probe/current"):
            try:
                report = probe_tracker_instance().stats()
                body = probe_tracker.render_current_svg(report).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "image/svg+xml; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except Exception as exc:
                body = ("probe current error: %s" % exc).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            return None
        if path_only in ("/probe/progression.svg", "/probe/progression"):
            try:
                report = probe_tracker_instance().stats()
                body = probe_tracker.render_progression_svg(report).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "image/svg+xml; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except Exception as exc:
                body = ("probe progression error: %s" % exc).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            return None
        if path_only in ("/probe/stats", "/probe/stats.json"):
            try:
                report = probe_tracker_instance().stats()
                body = json.dumps(probe_tracker.report_summary(report)).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except Exception as exc:
                body = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            return None
        if path_only == "/inkjet/log":
            query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            try:
                since = int((query.get("since") or ["-1"])[0])
            except (TypeError, ValueError):
                since = -1
            try:
                limit = int((query.get("limit") or ["1500"])[0])
            except (TypeError, ValueError):
                limit = 1500
            seq, lines, more = live_log_since(since, limit)
            return self.send_json_response(200, {
                "ok": True, "seq": seq, "lines": lines, "more": more,
            })
        if path_only == "/inkjet/status":
            note_guide_seen()
            state = console_state()
            hen_snapshot = hen_status_snapshot()
            # HEN status is process memory, so a console power cycle leaves it
            # saying "live" until HEN runs again. Do not let the launcher page
            # mistake that stale state for a live jailbreak/HEN on a fresh boot.
            if (hen_snapshot.get("state") in ("live", "done") and
                    not state.get("hen_running")):
                hen_snapshot["state"] = "idle"
                hen_snapshot["message"] = "HEN not running. Press Load HEN."
                hen_snapshot["updated"] = int(time.time())
            state["hen_status"] = hen_snapshot
            state["shellui_reset"] = shellui_reset_snapshot()
            body = json.dumps(state).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return None
        if path_only in ("/document/en/ps5/index.html", "/document/en/ps5/"):
            if "frame=1" not in self.path:
                return self.serve_inkjet_index()
        if self.path.startswith("/docs/") or self.path.startswith("/tools/"):
            self.send_error(404)
            return None
        return super().do_GET()

    def do_POST(self):
        learn_ps5_ip(self.client_address)
        self.replace_locale()
        if self.path.startswith("/beacon/"):
            return self.beacon()
        path_only = self.path.split("?", 1)[0]
        if path_only == "/payloads/run":
            return self.handle_payload_run()
        if path_only == "/payloads/save":
            return self.handle_payload_save()
        if path_only == "/payloads/saved/run":
            return self.handle_payload_saved_run()
        if path_only == "/payloads/saved/delete":
            return self.handle_payload_saved_delete()
        if path_only == "/packages/install":
            return self.handle_package_install()
        if path_only == "/packages/remove":
            return self.handle_package_remove()
        if path_only in ("/icon/install", "/icon/remove"):
            try:
                body_length = max(0, int(self.headers.get("Content-Length", "0")))
            except (TypeError, ValueError):
                body_length = 0
            if 0 < body_length <= 4096:
                self.rfile.read(body_length)
            return self.handle_icon_install() if path_only == "/icon/install" else self.handle_icon_remove()

        try:
            content_length = max(0, int(self.headers.get("Content-Length", "")))
        except (TypeError, ValueError):
            self.send_error(400, "Invalid Content-Length")
            return

        _prefix = "/document/en/ps5/"
        tn = self.path[len(_prefix):] if self.path.startswith(_prefix) else self.path
        print("!POST!: tn:\n" + tn)
        fn = tn
        if not tn.startswith("T_"):
            if fn != "a.bin":
                print("!POST!: INFO: " + str(self.rfile.read(content_length)), "utf-8")
                return
            fn = time.strftime("%Y%m%d-%H%M%S") + ".bin"

        os.makedirs(DUMP_DIR, exist_ok=True)
        out_path = os.path.join(DUMP_DIR, os.path.basename(fn))
        print("!POST!: " + self.path + " -->> " + out_path)
        print("test: %d" % content_length)
        data = self.rfile.read(content_length)
        with open(out_path, "wb") as f:
            f.write(data)

        self.send_response(200)
        self.send_header("Content-type", "text/html")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def relay_beacon(self, tag, data, sid=""):
        if not RELAY_URL:
            return
        def _send():
            try:
                url = RELAY_URL + "/beacon/" + urllib.parse.quote(str(tag), safe="")
                if sid:
                    url += "?sid=" + urllib.parse.quote(str(sid), safe="")
                req = urllib.request.Request(url, data=str(data).encode("utf-8"), method="POST")
                req.add_header("Content-Type", "text/plain")
                ctx = ssl._create_unverified_context() if url.startswith("https://") else None
                with urllib.request.urlopen(req, timeout=4, context=ctx) as resp:
                    resp.read(1)
            except Exception:
                pass
        try:
            threading.Thread(target=_send, daemon=True).start()
        except Exception:
            pass

    def beacon(self):
        parsed = urllib.parse.urlsplit(self.path)
        tag = parsed.path[len("/beacon/"):]
        sid = (urllib.parse.parse_qs(parsed.query).get("sid") or [""])[0]
        try:
            cl = max(0, int(self.headers.get("Content-Length", 0)))
        except (TypeError, ValueError):
            cl = 0
        data = self.rfile.read(cl).decode("utf-8", "replace")
        print("[LOG] beacon %s %s" % (tag, data), flush=True)
        note_guide_seen()
        self.relay_beacon(tag, data, sid)
        try:
            probe_tracker_instance().on_beacon(tag, data)
        except Exception as exc:
            print("[LOG] probe_tracker error: %s" % exc, flush=True)
        if tag == "HEN_LOAD":
            note_hen_load_request()
            forced = ("force=1" in data) or ("retry=1" in data)
            start_auto_hen(force=forced)
        elif tag in ("GUIDE_CLOSED", "GUIDE_AWAY", "GUIDE_HIDDEN"):
            note_guide_away()
        elif tag == "SHELLUI_RESET":
            start_shellui_reset()
        elif AUTO_HEN_ON_SUCCESS and tag in ("P756$", "P1410$") and "verifyOk=1" in data and "rootFinal=1" in data:
            start_auto_hen()
        self.send_response(204)
        self.end_headers()


class TLSThreadingHTTPServer(http.server.ThreadingHTTPServer):
    """Threaded HTTPS server that does TLS handshakes in worker threads.

    Wrapping the listening socket makes SSLSocket.accept() perform the TLS
    handshake in the single accept loop; one speculative/half-open PS5
    connection can then block every request (white page, stalled probe).
    """

    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 128

    def __init__(self, server_address, handler, ssl_context):
        self.ssl_context = ssl_context
        super().__init__(server_address, handler)

    def finish_request(self, request, client_address):
        try:
            request.settimeout(10.0)
            tls = self.ssl_context.wrap_socket(request, server_side=True)
        except (OSError, ssl.SSLError):
            try:
                request.close()
            except OSError:
                pass
            return
        try:
            tls.settimeout(30.0)
            super().finish_request(tls, client_address)
        except (OSError, ssl.SSLError):
            pass
        finally:
            try:
                tls.close()
            except OSError:
                pass


def stop(signum, frame):
    raise KeyboardInterrupt


def local_ip():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("1.1.1.1", 80))
        return sock.getsockname()[0]
    except OSError:
        return None
    finally:
        sock.close()


def ensure_cert():
    if os.path.isfile(CERT):
        return True

    os.makedirs(os.path.dirname(CERT), exist_ok=True)
    key = os.path.join(ROOT, "certs", "key.pem")
    crt = os.path.join(ROOT, "certs", "cert.pem")
    result = subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-keyout",
            key,
            "-out",
            crt,
            "-days",
            "3650",
            "-subj",
            "/CN=manuals.playstation.net",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if result.returncode != 0:
        print("[LOG][ERR] failed to generate " + CERT, flush=True)
        return False

    with open(crt, "rb") as cert_file, open(key, "rb") as key_file:
        data = cert_file.read() + key_file.read()
    with open(CERT, "wb") as out:
        out.write(data)
    os.remove(key)
    os.remove(crt)
    print("[LOG] generated self-signed certificate: " + CERT, flush=True)
    return True


def start_dns(ip, port):
    os.makedirs(CONFIG_DIR, exist_ok=True)
    with open(DNS_CONF, "w") as f:
        f.write("A manuals.playstation.net %s\n" % ip)

    process = subprocess.Popen(
        [sys.executable, "-u", DNS_SCRIPT, "-c", DNS_CONF, "-p", str(port)],
    )
    time.sleep(1)
    if process.poll() is not None:
        return None
    return process


def main():
    global PS5_IP, AUTO_HEN_CLI, AUTO_KSTUFF_CLI, AUTO_HEN, AUTO_KSTUFF, AUTO_HEN_ON_SUCCESS, AUTO_JAILBREAK, ACTIVE_PROBE, EXPERIMENTAL_MODE, RELAY_URL
    if not isinstance(sys.stdout, _LiveLogTee):
        sys.stdout = _LiveLogTee(sys.stdout)
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", default=os.environ.get("PS5_HOST_PORT", "443"))
    parser.add_argument("--dns-port", default=os.environ.get("PS5_DNS_PORT", "53"))
    parser.add_argument("--ip", default=os.environ.get("PS5_IP", ""))
    parser.add_argument("--no-dns", action="store_true")
    parser.add_argument("--ps5", default=PS5_IP)
    parser.add_argument("--auto-hen", default=AUTO_HEN_DEFAULT,
                        help="bootstrapper.elf sent when the Inkjet Load HEN button is pressed")
    parser.add_argument("--kstuff", default=AUTO_KSTUFF_DEFAULT,
                        help="P3 kstuff ELF sent before the bootstrapper on Load HEN")
    parser.add_argument("--no-kstuff", action="store_true",
                        help="skip sending the P3 kstuff ELF on Load HEN")
    parser.add_argument("--no-auto-hen", action="store_true")
    parser.add_argument("--auto-hen-on-success", action="store_true",
                        help="host sends bootstrapper immediately on successful probe verdict")
    parser.add_argument("--auto-jailbreak", action="store_true",
                        help="Inkjet page auto-presses Jailbreak when User's Guide opens")
    parser.add_argument("--probe-script", default=os.environ.get("KRAKEN_PROBE_SCRIPT", ""),
                        help="override the payload filename loaded by Inkjet (e.g. payload.probe757.exp.js)")
    parser.add_argument("--experimental", action="store_true",
                        help="serve the experimental Galberik 2.0 chain (14.10+ calibration mode)")
    parser.add_argument("--relay-url", default=RELAY_URL,
                        help="forward all /beacon/<tag> payloads to this collector base URL")
    args = parser.parse_args()
    ACTIVE_PROBE = args.probe_script
    EXPERIMENTAL_MODE = bool(args.experimental)
    RELAY_URL = (args.relay_url or "").rstrip("/")
    PS5_IP = args.ps5
    AUTO_HEN_CLI = args.auto_hen
    AUTO_KSTUFF_CLI = args.kstuff
    AUTO_HEN = not args.no_auto_hen
    AUTO_KSTUFF = not args.no_kstuff
    AUTO_HEN_ON_SUCCESS = args.auto_hen_on_success
    AUTO_JAILBREAK = args.auto_jailbreak

    if not PS5_IP and (AUTO_HEN or AUTO_HEN_ON_SUCCESS):
        print("[LOG] --ps5 not set; will auto-detect the PS5 IP from its first request "
              "(or pass --ps5 <PS5_IP>).", flush=True)

    try:
        port = int(args.port)
        dns_port = int(args.dns_port)
    except ValueError:
        print("[LOG][ERR] invalid port", flush=True)
        return 1

    ip = args.ip or local_ip()
    if not ip:
        print("[LOG][ERR] cannot detect local IP, use --ip", flush=True)
        return 1

    if not ensure_cert():
        return 1

    dns_process = None
    if not args.no_dns:
        dns_process = start_dns(ip, dns_port)
        if dns_process is None:
            print("[LOG][ERR] dns failed on port %d" % dns_port, flush=True)
            return 1

    os.makedirs(DUMP_DIR, exist_ok=True)

    handler = functools.partial(RequestHandler, directory=ROOT)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certfile=CERT)
    try:
        httpd = TLSThreadingHTTPServer(("0.0.0.0", port), handler, context)
    except OSError as error:
        print("[LOG][ERR] cannot bind port %d: %s" % (port, error), flush=True)
        if dns_process is not None:
            dns_process.terminate()
        return 1

    signal.signal(signal.SIGTERM, stop)
    print("[LOG] serving[%s]:%d" % (ip, port), flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        if dns_process is not None:
            dns_process.terminate()
            try:
                dns_process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                dns_process.kill()
            print("[LOG] dns stopped", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
