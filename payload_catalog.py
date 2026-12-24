"""Host-side payload catalog for the Inkjet Payloads panel.

The catalog lives in payloads/catalog.json.  Every entry is either:

* ``file``: a path relative to the repository root (pinned by size + sha256), or
* ``url``: an HTTPS release URL downloaded into cache/payloads and verified
  against its pinned size + sha256 before anything is sent to the PS5.

Only the host process reads the catalog; the browser talks to host.py over the
existing HTTPS origin.  No path or URL from the browser reaches the filesystem
or network.
"""

import hashlib
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request

CATEGORIES = ("files", "games", "networking", "system", "utilities")
ITEM_TYPES = ("payload", "package")
FILENAME_RE = re.compile(r"^[A-Za-z0-9._+-]{1,160}$")
ID_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
VERSION_RE = re.compile(r"^[A-Za-z0-9._+-]{1,64}$")
CONTENT_VERSION_RE = re.compile(r"^\d{2}\.\d{3}\.\d{3}$")
MAX_PREVIOUS_VERSIONS = 16
MAX_PAYLOAD_BYTES = 2 * 1024 * 1024 * 1024  # RetroArch package is ~1.55 GB
DOWNLOAD_TIMEOUT = 30


class CatalogError(Exception):
    """A catalog entry is invalid or could not be resolved safely."""


def _sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fp:
        while True:
            chunk = fp.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def verify_file(path, size, sha256):
    """Return True when *path* has exactly the pinned size and SHA-256."""
    try:
        if not os.path.isfile(path) or os.path.getsize(path) != size:
            return False
        return _sha256_file(path) == sha256
    except OSError:
        return False


class PayloadCatalog:
    def __init__(self, root, catalog_path=None, cache_dir=None):
        self.root = os.path.realpath(root)
        self.catalog_path = catalog_path or os.path.join(self.root, "payloads", "catalog.json")
        self.cache_dir = cache_dir or os.path.join(self.root, "cache", "payloads")
        self._resolve_lock = threading.Lock()

    def _load_raw(self):
        try:
            with open(self.catalog_path, "r", encoding="utf-8") as fp:
                data = json.load(fp)
        except (OSError, ValueError) as exc:
            raise CatalogError("cannot read payload catalog: %s" % exc)
        if isinstance(data, dict):
            data = data.get("payloads")
        if not isinstance(data, list):
            raise CatalogError("payload catalog must be a list of payloads")
        return data

    def _validate_entry(self, raw):
        if not isinstance(raw, dict):
            raise CatalogError("payload entry must be an object")
        entry = {}
        for key in ("id", "name", "description", "category"):
            value = raw.get(key)
            if not isinstance(value, str) or not value.strip():
                raise CatalogError("payload entry missing %s" % key)
            entry[key] = value.strip()
        if not ID_RE.match(entry["id"]):
            raise CatalogError("invalid payload id: %r" % entry["id"])
        if entry["category"] not in CATEGORIES:
            raise CatalogError("invalid category for %s: %r" % (entry["id"], entry["category"]))
        item_type = raw.get("type", "payload")
        if item_type not in ITEM_TYPES:
            raise CatalogError("invalid type for %s: %r" % (entry["id"], item_type))
        entry["type"] = item_type
        for key in ("name", "description"):
            if len(entry[key]) > 500:
                raise CatalogError("%s too long for %s" % (key, entry["id"]))

        for key in ("source", "license", "notes", "stop_marker"):
            value = raw.get(key)
            if value is None:
                continue
            if not isinstance(value, str):
                raise CatalogError("%s must be a string for %s" % (key, entry["id"]))
            entry[key] = value.strip()
        if entry.get("source") and not entry["source"].startswith("https://"):
            raise CatalogError("source must be https for %s" % entry["id"])
        if len(entry.get("notes", "")) > 600:
            raise CatalogError("notes too long for %s" % entry["id"])
        if len(entry.get("stop_marker", "")) > 160:
            raise CatalogError("stop_marker too long for %s" % entry["id"])
        if "filename" in raw:
            filename = raw.get("filename")
            if not isinstance(filename, str) or not FILENAME_RE.match(filename) or filename.startswith("."):
                raise CatalogError("invalid filename for %s" % entry["id"])
            entry["filename"] = filename
        if "target" in raw:
            target = raw.get("target")
            if not isinstance(target, str) or not target.startswith("/") or len(target) > 200:
                raise CatalogError("invalid target for %s" % entry["id"])
            entry["target"] = target
        if item_type == "package" and "filename" not in entry:
            raise CatalogError("package %s needs filename" % entry["id"])
        install_extra = raw.get("install_extra")
        if install_extra is not None:
            if not isinstance(install_extra, list) or len(install_extra) > 16:
                raise CatalogError("invalid install_extra for %s" % entry["id"])
            clean_extra = []
            for extra in install_extra:
                if not isinstance(extra, str) or not FILENAME_RE.match(extra) or extra.startswith("."):
                    raise CatalogError("invalid install_extra for %s" % entry["id"])
                clean_extra.append(extra)
            entry["install_extra"] = clean_extra

        sha256 = raw.get("sha256")
        if not isinstance(sha256, str) or not SHA256_RE.match(sha256):
            raise CatalogError("missing or invalid sha256 for %s" % entry["id"])
        entry["sha256"] = sha256
        size = raw.get("size")
        if isinstance(size, bool) or not isinstance(size, int) or not (0 < size <= MAX_PAYLOAD_BYTES):
            raise CatalogError("invalid size for %s" % entry["id"])
        entry["size"] = size

        web_port = raw.get("web_port")
        if web_port is not None:
            if isinstance(web_port, bool) or not isinstance(web_port, int) or not (1 <= web_port <= 65535):
                raise CatalogError("invalid web_port for %s" % entry["id"])
            entry["web_port"] = web_port

        listen_seconds = raw.get("listen_seconds", 5)
        if isinstance(listen_seconds, bool) or not isinstance(listen_seconds, (int, float)) or not (1 <= listen_seconds <= 60):
            raise CatalogError("invalid listen_seconds for %s" % entry["id"])
        entry["listen_seconds"] = float(listen_seconds)

        firmware = raw.get("firmware")
        if firmware is None:
            firmware = []
        if not isinstance(firmware, list):
            raise CatalogError("firmware must be a list for %s" % entry["id"])
        clean_firmware = []
        for item in firmware:
            if not isinstance(item, dict):
                raise CatalogError("firmware item must be an object for %s" % entry["id"])
            version = item.get("version")
            status = item.get("status")
            note = item.get("note", "")
            if not isinstance(version, str) or not re.match(r"^\d+\.\d+$", version):
                raise CatalogError("invalid firmware version for %s" % entry["id"])
            if status not in ("works", "partial", "broken"):
                raise CatalogError("invalid firmware status for %s" % entry["id"])
            if not isinstance(note, str) or len(note) > 200:
                raise CatalogError("invalid firmware note for %s" % entry["id"])
            clean_firmware.append({"version": version, "status": status, "note": note.strip()})
        entry["firmware"] = clean_firmware

        has_file = "file" in raw
        has_url = "url" in raw
        if has_file == has_url:
            raise CatalogError("%s needs exactly one of file or url" % entry["id"])
        if has_file:
            rel = raw.get("file")
            if not isinstance(rel, str) or not rel or os.path.isabs(rel):
                raise CatalogError("invalid local file for %s" % entry["id"])
            norm = os.path.normpath(rel)
            if norm == ".." or norm.startswith(".." + os.sep):
                raise CatalogError("local file escapes repository for %s" % entry["id"])
            full = os.path.realpath(os.path.join(self.root, norm))
            if full != self.root and not full.startswith(self.root + os.sep):
                raise CatalogError("local file escapes repository for %s" % entry["id"])
            entry["file"] = norm
            entry["kind"] = "bundled"
        else:
            url = raw.get("url")
            version = raw.get("version")
            if not isinstance(url, str) or not url.startswith("https://") or any(c.isspace() for c in url) or len(url) > 1024:
                raise CatalogError("url must be https for %s" % entry["id"])
            if not isinstance(version, str) or not VERSION_RE.match(version):
                raise CatalogError("invalid version for %s" % entry["id"])
            entry["url"] = url
            entry["version"] = version
            entry["kind"] = "download"
        content_version = raw.get("content_version")
        if content_version is not None:
            if not isinstance(content_version, str) or not CONTENT_VERSION_RE.match(content_version):
                raise CatalogError("invalid content_version for %s" % entry["id"])
            entry["content_version"] = content_version
        if item_type == "package":
            previous = raw.get("previous_versions", [])
            if not isinstance(previous, list) or len(previous) > MAX_PREVIOUS_VERSIONS:
                raise CatalogError("invalid previous_versions for %s" % entry["id"])
            clean_previous = []
            seen_versions = {entry["version"]} if entry["kind"] == "download" else set()
            for item in previous:
                if not isinstance(item, dict):
                    raise CatalogError("previous_versions item must be an object for %s" % entry["id"])
                p_url = item.get("url")
                if (not isinstance(p_url, str) or not p_url.startswith("https://") or
                        any(c.isspace() for c in p_url) or len(p_url) > 1024):
                    raise CatalogError("previous_versions url must be https for %s" % entry["id"])
                p_version = item.get("version")
                if not isinstance(p_version, str) or not VERSION_RE.match(p_version):
                    raise CatalogError("invalid previous_versions version for %s" % entry["id"])
                if p_version in seen_versions:
                    raise CatalogError("duplicate previous_versions version for %s" % entry["id"])
                seen_versions.add(p_version)
                p_sha = item.get("sha256")
                if not isinstance(p_sha, str) or not SHA256_RE.match(p_sha):
                    raise CatalogError("invalid previous_versions sha256 for %s" % entry["id"])
                p_size = item.get("size")
                if isinstance(p_size, bool) or not isinstance(p_size, int) or not (0 < p_size <= MAX_PAYLOAD_BYTES):
                    raise CatalogError("invalid previous_versions size for %s" % entry["id"])
                p = {"version": p_version, "url": p_url, "size": p_size, "sha256": p_sha}
                if "content_version" in item:
                    p_cv = item.get("content_version")
                    if not isinstance(p_cv, str) or not CONTENT_VERSION_RE.match(p_cv):
                        raise CatalogError("invalid previous_versions content_version for %s" % entry["id"])
                    p["content_version"] = p_cv
                if "filename" in item:
                    p_filename = item.get("filename")
                    if (not isinstance(p_filename, str) or not FILENAME_RE.match(p_filename) or
                            p_filename.startswith(".")):
                        raise CatalogError("invalid previous_versions filename for %s" % entry["id"])
                    p["filename"] = p_filename
                if "label" in item:
                    p_label = item.get("label")
                    if not isinstance(p_label, str) or len(p_label) > 80:
                        raise CatalogError("invalid previous_versions label for %s" % entry["id"])
                    p["label"] = p_label.strip()
                if "released" in item:
                    p_released = item.get("released")
                    if not isinstance(p_released, str) or len(p_released) > 40:
                        raise CatalogError("invalid previous_versions released for %s" % entry["id"])
                    p["released"] = p_released.strip()
                clean_previous.append(p)
            entry["previous_versions"] = clean_previous
        return entry

    def load(self):
        seen = set()
        entries = []
        for raw in self._load_raw():
            entry = self._validate_entry(raw)
            if entry["id"] in seen:
                raise CatalogError("duplicate payload id: %s" % entry["id"])
            seen.add(entry["id"])
            entries.append(entry)
        return entries

    def _local_path(self, entry):
        return os.path.join(self.root, entry["file"])

    def _cache_path(self, entry):
        safe_version = re.sub(r"[^A-Za-z0-9._-]", "_", entry["version"])
        return os.path.join(self.cache_dir, "%s-%s-%s.elf" % (entry["id"], safe_version, entry["sha256"][:16]))

    def public_list(self):
        items = []
        for entry in self.load():
            local = self._local_path(entry) if entry["kind"] == "bundled" else self._cache_path(entry)
            available = os.path.isfile(local)
            item = {
                "id": entry["id"],
                "name": entry["name"],
                "description": entry["description"],
                "category": entry["category"],
                "type": entry["type"],
                "kind": entry["kind"],
                "source": entry.get("source", ""),
                "license": entry.get("license", ""),
                "notes": entry.get("notes", ""),
                "sha256": entry["sha256"],
                "size": entry["size"],
                "firmware": entry["firmware"],
                "available": available,
            }
            if "web_port" in entry:
                item["web_port"] = entry["web_port"]
            if "version" in entry:
                item["version"] = entry["version"]
            if "content_version" in entry:
                item["content_version"] = entry["content_version"]
            if "filename" in entry:
                item["filename"] = entry["filename"]
            if "target" in entry:
                item["target"] = entry["target"]
            if entry.get("previous_versions"):
                item["previous_versions"] = [
                    {k: v for k, v in prev.items() if k != "url"}
                    for prev in entry["previous_versions"]
                ]
            items.append(item)
        return items

    def resolve(self, payload_id, progress=None):
        """Return ``(path, entry)`` for *payload_id* after verifying its hash."""
        if not isinstance(payload_id, str) or not ID_RE.match(payload_id):
            raise CatalogError("invalid payload id")
        entries = {entry["id"]: entry for entry in self.load()}
        entry = entries.get(payload_id)
        if entry is None:
            raise CatalogError("unknown payload: %s" % payload_id)
        with self._resolve_lock:
            if entry["kind"] == "bundled":
                path = self._local_path(entry)
                if not os.path.isfile(path):
                    archive = path + ".lzma"
                    if os.path.isfile(archive):
                        self._unpack_lzma(archive, path)
                if not os.path.isfile(path):
                    raise CatalogError("bundled payload file is missing: %s" % entry["file"])
                if not verify_file(path, entry["size"], entry["sha256"]):
                    raise CatalogError("bundled payload failed SHA-256 verification: %s" % entry["id"])
                return path, entry
            return self._resolve_download(entry, progress)

    def resolve_entry(self, entry, progress=None):
        """Resolve a validated download entry (including a previous package version)."""
        if not isinstance(entry, dict) or entry.get("kind") != "download":
            raise CatalogError("resolve_entry needs a validated download entry")
        if not entry.get("id") or not entry.get("url") or not entry.get("version"):
            raise CatalogError("invalid download entry")
        with self._resolve_lock:
            return self._resolve_download(entry, progress)

    def _resolve_download(self, entry, progress=None):
        os.makedirs(self.cache_dir, exist_ok=True)
        path = self._cache_path(entry)
        if verify_file(path, entry["size"], entry["sha256"]):
            if progress:
                try:
                    progress(entry["size"], entry["size"], True)
                except Exception:
                    pass
            return path, entry
        self._download(entry, path, progress=progress)
        if not verify_file(path, entry["size"], entry["sha256"]):
            try:
                os.unlink(path)
            except OSError:
                pass
            raise CatalogError("downloaded payload failed SHA-256 verification: %s" % entry["id"])
        return path, entry

    def _unpack_lzma(self, archive, path):
        import lzma

        tmp = "%s.tmp.%d" % (path, os.getpid())
        try:
            with lzma.open(archive, "rb") as src, open(tmp, "wb") as dst:
                while True:
                    chunk = src.read(1024 * 1024)
                    if not chunk:
                        break
                    dst.write(chunk)
            os.replace(tmp, path)
            try:
                os.chmod(path, 0o755)
            except OSError:
                pass
        except OSError as exc:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise CatalogError("cannot unpack %s: %s" % (archive, exc))

    def _download(self, entry, path, progress=None):
        part = "%s.part.%d.%d" % (path, os.getpid(), threading.get_ident())
        request = urllib.request.Request(entry["url"], headers={"User-Agent": "Kraken-Inkjet/payload-catalog"})
        last_report = 0.0
        try:
            with urllib.request.urlopen(request, timeout=DOWNLOAD_TIMEOUT) as response:
                total = 0
                digest = hashlib.sha256()
                with open(part, "wb") as out:
                    while True:
                        chunk = response.read(64 * 1024)
                        if not chunk:
                            break
                        total += len(chunk)
                        if total > entry["size"]:
                            raise CatalogError("download exceeded pinned size for %s" % entry["id"])
                        digest.update(chunk)
                        out.write(chunk)
                        if progress:
                            now = time.monotonic()
                            if now - last_report >= 0.15 or total == entry["size"]:
                                last_report = now
                                try:
                                    progress(total, entry["size"], False)
                                except Exception:
                                    pass
                if total != entry["size"]:
                    raise CatalogError("download size mismatch for %s (%d != %d)" %
                                       (entry["id"], total, entry["size"]))
                if digest.hexdigest() != entry["sha256"]:
                    raise CatalogError("download SHA-256 mismatch for %s" % entry["id"])
            os.replace(part, path)
        except urllib.error.HTTPError as exc:
            try:
                os.unlink(part)
            except OSError:
                pass
            raise CatalogError("download failed for %s: HTTP %s" % (entry["id"], exc.code))
        except (urllib.error.URLError, OSError) as exc:
            try:
                os.unlink(part)
            except OSError:
                pass
            raise CatalogError("download failed for %s: %s" % (entry["id"], exc))
        except CatalogError:
            try:
                os.unlink(part)
            except OSError:
                pass
            raise
