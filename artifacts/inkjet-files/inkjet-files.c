/*
 * inkjet-files.elf — tiny console-side storage helper for Inkjet's Payloads
 * panel (save / list / delete payloads under /data/inkjet/payloads).
 *
 * Loaded raw on TCP 9021 by host.py; serves a simple line protocol on TCP 9049:
 *
 *   LIST\n                              -> OK <count>\nFILE <name> <size> <sha>\n...END\n
 *   SAVE <name> <size> <sha256>\n<data> -> OK saved <name> <size>\n | ERROR ...
 *   DELETE <name>\n                     -> OK deleted 0|1\n | ERROR ...
 *   QUIT\n                              -> OK bye\n
 *
 * Only safe base names are accepted; bytes are hashed while written to a temp
 * file and renamed only after the pinned size and SHA-256 match.
 */
#include <arpa/inet.h>
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

#include <ps5/kernel.h>

#include "sha256.h"

#ifndef PORT
#define PORT 9049
#endif

#define INKJET_ROOT "/data/inkjet"
#define PAYLOAD_DIR INKJET_ROOT "/payloads"
#define HOMEBREW_ROOT "/data/homebrew"
#define MAX_NAME 96
#define MAX_LINE 512
#define MAX_PAYLOAD_BYTES (256u * 1024 * 1024)

// Kraken Auto Loader tile (Media tab): opens Inkjet with ?auto=1 (Jailbreak + HEN).
#ifndef APP_ROOT
#define APP_ROOT "/user/app/"
#endif
#ifndef APPMETA_ROOT
#define APPMETA_ROOT "/user/appmeta/"
#endif
#define ICON_TITLE_ID "KRKN00001"
#define ICON_TITLE_NAME "Kraken Auto Loader"
#define ICON_APP_DIR APP_ROOT ICON_TITLE_ID
#define ICON_SCE_SYS ICON_APP_DIR "/sce_sys"
#define ICON_PARAM_PATH ICON_SCE_SYS "/param.json"
#define ICON_PNG_PATH ICON_SCE_SYS "/icon0.png"
#define ICON_ALREADY_INSTALLED ((int)0x80990002)

int sceAppInstUtilInitialize(void);
int sceAppInstUtilTerminate(void);
int sceAppInstUtilAppInstallAll(void *unknown);
int sceAppInstUtilAppUnInstall(const char *title_id, void *unknown1, void *unknown2);
int sceAppInstUtilAppExists(const char *title_id, uint8_t *exists);
typedef int (*install_title_dir_fn)(const char *title_id, const char *dir, void *unknown);

static const uint8_t icon_param_json[] = {
#embed "icon/param.json"
};

static const uint8_t icon_png[] = {
#embed "icon/icon0.png"
};

static int send_all(int fd, const void *data, size_t len) {
  const char *p = data;
  while (len) {
    ssize_t n = send(fd, p, len, 0);
    if (n <= 0) return -1;
    p += n;
    len -= (size_t)n;
  }
  return 0;
}

static int reply(int fd, const char *text) {
  return send_all(fd, text, strlen(text));
}

static int make_dir(const char *path) {
  if (mkdir(path, 0777) && errno != EEXIST) return -1;
  return 0;
}

static int valid_name(const char *name) {
  size_t len = strlen(name);
  if (len == 0 || len > MAX_NAME) return 0;
  if (name[0] == '.' || strstr(name, "..")) return 0;
  for (size_t i = 0; i < len; i++) {
    unsigned char c = (unsigned char)name[i];
    if (!(isalnum(c) || c == '.' || c == '_' || c == '-' || c == '@' || c == '+')) return 0;
  }
  return 1;
}

static int valid_sha256(const char *hex) {
  if (strlen(hex) != 64) return 0;
  for (int i = 0; i < 64; i++) {
    if (!isxdigit((unsigned char)hex[i])) return 0;
  }
  return 1;
}

static void path_of(char *out, size_t size, const char *name) {
  snprintf(out, size, PAYLOAD_DIR "/%s", name);
}

static int hash_file(const char *path, char hex[65], uint64_t *size) {
  FILE *f = fopen(path, "rb");
  if (!f) return -1;
  sha256_ctx ctx;
  sha256_init(&ctx);
  uint8_t buf[65536];
  uint64_t total = 0;
  for (;;) {
    size_t got = fread(buf, 1, sizeof(buf), f);
    if (got) {
      sha256_update(&ctx, buf, got);
      total += got;
    }
    if (got < sizeof(buf)) {
      if (ferror(f)) {
        fclose(f);
        return -1;
      }
      break;
    }
  }
  fclose(f);
  uint8_t digest[32];
  sha256_final(&ctx, digest);
  sha256_hex(digest, hex);
  if (size) *size = total;
  return 0;
}

static int read_line(int fd, char *line, size_t size) {
  size_t used = 0;
  while (used + 1 < size) {
    char c;
    ssize_t n = recv(fd, &c, 1, 0);
    if (n <= 0) return -1;
    if (c == '\n') {
      line[used] = 0;
      return 0;
    }
    if (c != '\r') line[used++] = c;
  }
  line[used] = 0;
  return -1;
}

static void do_list(int fd) {
  DIR *dir = opendir(PAYLOAD_DIR);
  if (!dir) {
    reply(fd, "ERROR cannot open payload directory\n");
    return;
  }
  struct dirent *entry;
  char names[256][MAX_NAME + 1];
  size_t count = 0;
  while (count < 256 && (entry = readdir(dir))) {
    if (entry->d_name[0] == '.' || !valid_name(entry->d_name)) continue;
    size_t len = strlen(entry->d_name);
    if (len < 5 || strcmp(entry->d_name + len - 4, ".elf")) continue;
    strncpy(names[count], entry->d_name, MAX_NAME);
    names[count][MAX_NAME] = 0;
    count++;
  }
  closedir(dir);
  char header[64];
  snprintf(header, sizeof(header), "OK %zu\n", count);
  reply(fd, header);
  for (size_t i = 0; i < count; i++) {
    char path[512], hex[65];
    uint64_t size = 0;
    path_of(path, sizeof(path), names[i]);
    if (hash_file(path, hex, &size)) continue;
    char line[256];
    snprintf(line, sizeof(line), "FILE %s %llu %s\n", names[i], (unsigned long long)size, hex);
    if (reply(fd, line)) break;
  }
  reply(fd, "END\n");
}

static void do_save(int fd, const char *name, uint64_t size, const char *expected) {
  if (!valid_name(name)) {
    reply(fd, "ERROR invalid name\n");
    return;
  }
  if (size == 0 || size > MAX_PAYLOAD_BYTES) {
    reply(fd, "ERROR invalid size\n");
    return;
  }
  char expected_lower[65];
  for (int i = 0; i < 64; i++) expected_lower[i] = (char)tolower((unsigned char)expected[i]);
  expected_lower[64] = 0;
  if (!valid_sha256(expected_lower)) {
    reply(fd, "ERROR invalid sha256\n");
    return;
  }
  char final_path[512], part_path[540];
  path_of(final_path, sizeof(final_path), name);
  snprintf(part_path, sizeof(part_path), "%s.part.%d", final_path, (int)getpid());
  FILE *out = fopen(part_path, "wb");
  if (!out) {
    reply(fd, "ERROR cannot create temp file\n");
    return;
  }
  sha256_ctx ctx;
  sha256_init(&ctx);
  uint64_t got = 0;
  uint8_t buf[16384];
  int failed = 0;
  while (got < size) {
    uint64_t want = size - got;
    if (want > sizeof(buf)) want = sizeof(buf);
    ssize_t n = recv(fd, buf, (size_t)want, 0);
    if (n <= 0) {
      failed = 1;
      break;
    }
    if (fwrite(buf, 1, (size_t)n, out) != (size_t)n) {
      failed = 1;
      break;
    }
    sha256_update(&ctx, buf, (size_t)n);
    got += (uint64_t)n;
  }
  int close_error = fflush(out) || fsync(fileno(out));
  close_error |= fclose(out) != 0;
  if (failed || got != size) {
    unlink(part_path);
    reply(fd, "ERROR transfer incomplete\n");
    return;
  }
  if (close_error) {
    unlink(part_path);
    reply(fd, "ERROR write failed\n");
    return;
  }
  uint8_t digest[32];
  char actual[65];
  sha256_final(&ctx, digest);
  sha256_hex(digest, actual);
  if (strcmp(actual, expected_lower)) {
    unlink(part_path);
    reply(fd, "ERROR hash mismatch\n");
    return;
  }
  if (rename(part_path, final_path)) {
    unlink(part_path);
    reply(fd, "ERROR rename failed\n");
    return;
  }
  char line[256];
  snprintf(line, sizeof(line), "OK saved %s %llu\n", name, (unsigned long long)size);
  reply(fd, line);
}

static int icon_write_file(const char *path, const uint8_t *data, size_t size) {
  FILE *f = fopen(path, "wb");
  if (!f) return -1;
  int failed = fwrite(data, 1, size, f) != size;
  failed |= fclose(f) != 0;
  return failed ? -1 : 0;
}

static int icon_read_param(char *text, size_t size) {
  FILE *f = fopen(ICON_PARAM_PATH, "rb");
  if (!f) return -1;
  size_t length = fread(text, 1, size - 1, f);
  fclose(f);
  text[length] = 0;
  return (int)length;
}

static int icon_owned_by_other_app(void) {
  char text[4096];
  return icon_read_param(text, sizeof(text)) >= 0 && strstr(text, "\"" ICON_TITLE_NAME "\"") == NULL;
}

static int icon_matches_file(const char *path, const uint8_t *data, size_t size) {
  FILE *f = fopen(path, "rb");
  if (!f) return 0;
  uint8_t buf[16384];
  size_t total = 0;
  int match = 1;
  while (match) {
    size_t got = fread(buf, 1, sizeof(buf), f);
    if (got) {
      if (total + got > size || memcmp(buf, data + total, got) != 0) match = 0;
      total += got;
    }
    if (got < sizeof(buf)) break;
  }
  fclose(f);
  return match && total == size;
}

static int icon_is_outdated(void) {
  return !icon_matches_file(ICON_PARAM_PATH, icon_param_json, sizeof(icon_param_json)) ||
         !icon_matches_file(ICON_PNG_PATH, icon_png, sizeof(icon_png));
}

static int icon_is_registered(int *error) {
  uint8_t exists[8] = {0xFF};
  *error = sceAppInstUtilAppExists(ICON_TITLE_ID, exists);
  return *error || exists[0] > 1 ? -1 : exists[0];
}

static int icon_uninstall(void) {
  int err = sceAppInstUtilAppUnInstall(ICON_TITLE_ID, NULL, NULL);
  for (int i = 0; !err && i < 2; i++) {
    sleep(1);
    if (sceAppInstUtilAppUnInstall(ICON_TITLE_ID, NULL, NULL)) break;
  }
  if (err) return -1;
  unlink(ICON_PARAM_PATH);
  unlink(ICON_PNG_PATH);
  rmdir(ICON_SCE_SYS);
  rmdir(ICON_APP_DIR);
  return 0;
}

static int icon_install(void) {
  if (icon_owned_by_other_app()) return -2;
  int error = 0;
  if (icon_is_outdated() && icon_is_registered(&error) == 1) {
    if (icon_uninstall()) return -3;
  }
  if (make_dir(ICON_APP_DIR) || make_dir(ICON_SCE_SYS) ||
      icon_write_file(ICON_PARAM_PATH, icon_param_json, sizeof(icon_param_json)) ||
      icon_write_file(ICON_PNG_PATH, icon_png, sizeof(icon_png))) {
    return -4;
  }
  uint32_t handle = 0;
  install_title_dir_fn install_title_dir = NULL;
  if (!kernel_dynlib_handle(-1, "libSceAppInstUtil.sprx", &handle)) {
    install_title_dir = (install_title_dir_fn)kernel_dynlib_resolve(-1, handle, "Wudg3Xe3heE");
  }
  int err = install_title_dir ? install_title_dir(ICON_TITLE_ID, APP_ROOT, NULL)
                              : sceAppInstUtilAppInstallAll(NULL);
  if (err && err != ICON_ALREADY_INSTALLED) return -5;
  sleep(3);
  return 0;
}

static const char *icon_state(void) {
  int error = 0;
  int registered = icon_is_registered(&error);
  if (registered < 0) return "unknown";
  if (!registered) return "not installed";
  if (icon_owned_by_other_app()) return "used by another app";
  if (icon_is_outdated()) return "outdated";
  return "installed";
}

static void do_icon_status(int fd) {
  char line[128];
  snprintf(line, sizeof(line), "OK %s\n", icon_state());
  reply(fd, line);
}

static void do_icon_install(int fd) {
  if (sceAppInstUtilInitialize()) {
    reply(fd, "ERROR app installer init failed\n");
    return;
  }
  int result = icon_install();
  sceAppInstUtilTerminate();
  if (result == 0) reply(fd, "OK installed\n");
  else if (result == -2) reply(fd, "ERROR " ICON_TITLE_ID " belongs to another app\n");
  else if (result == -4) reply(fd, "ERROR cannot write app files\n");
  else if (result == -5) reply(fd, "ERROR app install failed\n");
  else reply(fd, "ERROR icon uninstall failed\n");
}

static void do_icon_remove(int fd) {
  if (sceAppInstUtilInitialize()) {
    reply(fd, "ERROR app installer init failed\n");
    return;
  }
  int error = 0;
  int registered = icon_is_registered(&error);
  int failed = 0;
  if (registered == 1) failed = icon_uninstall();
  sceAppInstUtilTerminate();
  if (registered < 0) reply(fd, "ERROR app exists check failed\n");
  else if (failed) reply(fd, "ERROR icon uninstall failed\n");
  else reply(fd, "OK removed\n");
}

// --- /data/homebrew package install / inspect helpers ---------------------

static int valid_rel_path(const char *rel) {
  size_t len = strlen(rel);
  if (len == 0 || len > 480 || rel[0] == '/') return 0;
  if (strchr(rel, '\n') || strchr(rel, '\r')) return 0;
  const char *p = rel;
  while (*p) {
    const char *slash = strchr(p, '/');
    size_t seg = slash ? (size_t)(slash - p) : strlen(p);
    if (seg == 0) return 0;
    if (seg == 2 && p[0] == '.' && p[1] == '.') return 0;
    if (!slash) break;
    p = slash + 1;
  }
  return len > 0 && rel[len - 1] != '/';
}

static int homebrew_path(char *out, size_t size, const char *rel) {
  int n = snprintf(out, size, "%s/%s", HOMEBREW_ROOT, rel);
  return n > 0 && (size_t)n < size ? 0 : -1;
}

static int mkdir_777(const char *path) {
  if (mkdir(path, 0777) && errno != EEXIST) return -1;
  chmod(path, 0777);
  return 0;
}

static int ensure_homebrew_dirs(const char *rel, int include_last) {
  char dir[512];
  snprintf(dir, sizeof(dir), "%s", rel);
  if (!include_last) {
    char *slash = strrchr(dir, '/');
    if (slash) *slash = 0;
    else dir[0] = 0;
  }
  mkdir_777(HOMEBREW_ROOT);
  if (!dir[0]) return 0;
  char full[640];
  snprintf(full, sizeof(full), "%s", HOMEBREW_ROOT);
  char *save = NULL;
  for (char *part = strtok_r(dir, "/", &save); part; part = strtok_r(NULL, "/", &save)) {
    size_t used = strlen(full);
    if (used + 1 + strlen(part) + 1 > sizeof(full)) return -1;
    full[used] = '/';
    strcpy(full + used + 1, part);
    if (mkdir_777(full)) return -1;
  }
  return 0;
}

static int remove_tree_path(const char *path, int depth) {
  if (depth > 64) return -1;
  struct stat st;
  if (lstat(path, &st)) return errno == ENOENT ? 0 : -1;
  if (S_ISDIR(st.st_mode)) {
    DIR *dir = opendir(path);
    if (!dir) return -1;
    struct dirent *entry;
    int failed = 0;
    while (!failed && (entry = readdir(dir))) {
      if (!strcmp(entry->d_name, ".") || !strcmp(entry->d_name, "..")) continue;
      char child[1024];
      int n = snprintf(child, sizeof(child), "%s/%s", path, entry->d_name);
      if (n <= 0 || (size_t)n >= sizeof(child)) failed = 1;
      else failed = remove_tree_path(child, depth + 1);
    }
    closedir(dir);
    if (failed) return -1;
    return rmdir(path);
  }
  return unlink(path);
}

static void do_stat(int fd, const char *rel) {
  if (!valid_rel_path(rel)) { reply(fd, "ERROR invalid path\n"); return; }
  char full[640];
  struct stat st;
  if (!homebrew_path(full, sizeof(full), rel) && !stat(full, &st)) {
    char line[128];
    snprintf(line, sizeof(line), "OK 1 %llu\n", (unsigned long long)st.st_size);
    reply(fd, line);
  } else {
    reply(fd, "OK 0\n");
  }
}

static void do_rmtree(int fd, const char *rel) {
  if (!valid_rel_path(rel)) { reply(fd, "ERROR invalid path\n"); return; }
  char full[640];
  if (homebrew_path(full, sizeof(full), rel) || remove_tree_path(full, 0)) {
    reply(fd, "ERROR remove tree failed\n");
  } else {
    reply(fd, "OK removed\n");
  }
}

static void do_version(int fd, const char *rel) {
  if (!valid_rel_path(rel)) { reply(fd, "ERROR invalid path\n"); return; }
  char full[640];
  if (homebrew_path(full, sizeof(full), rel)) { reply(fd, "ERROR path too long\n"); return; }
  FILE *f = fopen(full, "rb");
  if (!f) { reply(fd, "OK 0\n"); return; }
  char text[16385];
  size_t got = fread(text, 1, sizeof(text) - 1, f);
  fclose(f);
  text[got] = 0;
  const char *key = strstr(text, "\"contentVersion\"");
  if (!key) { reply(fd, "OK 0\n"); return; }
  const char *colon = strchr(key + 16, ':');
  if (!colon) { reply(fd, "OK 0\n"); return; }
  const char *p = colon + 1;
  while (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r') p++;
  if (*p != '"') { reply(fd, "OK 0\n"); return; }
  p++;
  int ok = p[2] == '.' && p[6] == '.' && p[10] == '"';
  for (int i = 0; ok && i < 10; i++) {
    if (i == 2 || i == 6) continue;
    if (p[i] < '0' || p[i] > '9') ok = 0;
  }
  if (!ok) { reply(fd, "OK 0\n"); return; }
  char line[32];
  snprintf(line, sizeof(line), "OK %.10s\n", p);
  reply(fd, line);
}

static void do_hash(int fd, const char *rel) {
  if (!valid_rel_path(rel)) { reply(fd, "ERROR invalid path\n"); return; }
  char full[640];
  if (homebrew_path(full, sizeof(full), rel)) { reply(fd, "ERROR path too long\n"); return; }
  struct stat st;
  if (stat(full, &st) || !S_ISREG(st.st_mode)) { reply(fd, "OK 0\n"); return; }
  char hex[65];
  uint64_t size = 0;
  if (hash_file(full, hex, &size)) { reply(fd, "ERROR hash failed\n"); return; }
  char line[128];
  snprintf(line, sizeof(line), "OK 1 %llu %s\n", (unsigned long long)size, hex);
  reply(fd, line);
}

static void do_unpack(int fd) {
  struct timeval tv = {.tv_sec = 300};
  setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
  char line[1024];
  unsigned files = 0, dirs = 0;
  unsigned long long total = 0;
  for (;;) {
    if (read_line(fd, line, sizeof(line))) { reply(fd, "ERROR unpack read failed\n"); return; }
    if (!strcmp(line, "END")) break;
    if (!strncmp(line, "D ", 2)) {
      const char *rel = line + 2;
      if (!valid_rel_path(rel) || ensure_homebrew_dirs(rel, 1)) {
        reply(fd, "ERROR mkdir failed\n");
        return;
      }
      dirs++;
    } else if (!strncmp(line, "F ", 2)) {
      char *spec = line + 2;
      char *sp = strrchr(spec, ' ');
      if (!sp) { reply(fd, "ERROR bad file frame\n"); return; }
      *sp = 0;
      const char *rel = spec;
      char *end = NULL;
      unsigned long long size = strtoull(sp + 1, &end, 10);
      if (!end || *end || !valid_rel_path(rel) || ensure_homebrew_dirs(rel, 0)) {
        reply(fd, "ERROR bad file path\n");
        return;
      }
      char full[640], part[700];
      if (homebrew_path(full, sizeof(full), rel)) { reply(fd, "ERROR path too long\n"); return; }
      snprintf(part, sizeof(part), "%s.part.%d", full, (int)getpid());
      FILE *out = fopen(part, "wb");
      if (!out) { reply(fd, "ERROR open temp failed\n"); return; }
      unsigned long long got = 0;
      uint8_t buf[32768];
      int failed = 0;
      while (got < size) {
        size_t want = (size - got > sizeof(buf)) ? sizeof(buf) : (size_t)(size - got);
        ssize_t n = recv(fd, buf, want, 0);
        if (n <= 0) { failed = 1; break; }
        if (fwrite(buf, 1, (size_t)n, out) != (size_t)n) { failed = 1; break; }
        got += (unsigned long long)n;
      }
      if (fflush(out)) failed = 1;
      if (fclose(out)) failed = 1;
      if (failed || got != size) {
        unlink(part);
        reply(fd, "ERROR file transfer failed\n");
        return;
      }
      chmod(part, 0777);
      if (rename(part, full)) {
        unlink(part);
        reply(fd, "ERROR rename failed\n");
        return;
      }
      files++;
      total += size;
    } else {
      reply(fd, "ERROR unknown unpack frame\n");
      return;
    }
  }
  char result[160];
  snprintf(result, sizeof(result), "OK unpacked %u %u %llu\n", files, dirs, total);
  reply(fd, result);
}

static void do_delete(int fd, const char *name) {
  if (!valid_name(name)) {
    reply(fd, "ERROR invalid name\n");
    return;
  }
  char path[512];
  path_of(path, sizeof(path), name);
  if (unlink(path) == 0) {
    reply(fd, "OK deleted 1\n");
  } else if (errno == ENOENT) {
    reply(fd, "OK deleted 0\n");
  } else {
    reply(fd, "ERROR delete failed\n");
  }
}

static int handle(int fd) {
  char line[MAX_LINE];
  if (read_line(fd, line, sizeof(line))) return -1;
  if (!strcmp(line, "LIST")) {
    do_list(fd);
  } else if (!strcmp(line, "UNPACK")) {
    do_unpack(fd);
  } else if (!strncmp(line, "STAT ", 5)) {
    do_stat(fd, line + 5);
  } else if (!strncmp(line, "RMTREE ", 7)) {
    do_rmtree(fd, line + 7);
  } else if (!strncmp(line, "VERSION ", 8)) {
    do_version(fd, line + 8);
  } else if (!strncmp(line, "HASH ", 5)) {
    do_hash(fd, line + 5);
  } else if (!strcmp(line, "ICON_STATUS")) {
    do_icon_status(fd);
  } else if (!strcmp(line, "ICON_INSTALL")) {
    do_icon_install(fd);
  } else if (!strcmp(line, "ICON_REMOVE")) {
    do_icon_remove(fd);
  } else if (!strcmp(line, "QUIT")) {
    reply(fd, "OK bye\n");
    return 1;
  } else if (!strncmp(line, "SAVE ", 5)) {
    char name[MAX_NAME + 1], sha[80];
    unsigned long long size = 0;
    char extra = 0;
    if (sscanf(line + 5, "%96s %llu %79s %c", name, &size, sha, &extra) != 3) {
      reply(fd, "ERROR expected SAVE <name> <size> <sha256>\n");
    } else {
      do_save(fd, name, (uint64_t)size, sha);
    }
  } else if (!strncmp(line, "DELETE ", 7)) {
    char name[MAX_NAME + 1], extra = 0;
    if (sscanf(line + 7, "%96s %c", name, &extra) != 1) {
      reply(fd, "ERROR expected DELETE <name>\n");
    } else {
      do_delete(fd, name);
    }
  } else {
    reply(fd, "ERROR unknown command\n");
  }
  return 0;
}

int main(void) {
  setvbuf(stdout, NULL, _IONBF, 0);
  signal(SIGPIPE, SIG_IGN);
  if (make_dir(INKJET_ROOT) || make_dir(PAYLOAD_DIR)) {
    printf("[inkjet-files] ERROR cannot create %s\n", PAYLOAD_DIR);
    return 1;
  }
  int server = socket(AF_INET, SOCK_STREAM, 0);
  if (server < 0) {
    printf("[inkjet-files] ERROR socket failed\n");
    return 1;
  }
  int on = 1;
  setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on));
  struct sockaddr_in addr;
  memset(&addr, 0, sizeof(addr));
  addr.sin_family = AF_INET;
  addr.sin_addr.s_addr = htonl(INADDR_ANY);
  addr.sin_port = htons(PORT);
  if (bind(server, (struct sockaddr *)&addr, sizeof(addr)) || listen(server, 8)) {
    printf("[inkjet-files] OK: already running\n");
    close(server);
    return 0;
  }
  printf("[inkjet-files] OK: ready on port %d\n", PORT);
  for (;;) {
    int fd = accept(server, NULL, NULL);
    if (fd < 0) {
      if (errno == EINTR || errno == ECONNABORTED) continue;
      break;
    }
    struct timeval tv = {.tv_sec = 30};
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
    int quit = handle(fd);
    close(fd);
    if (quit == 1) break;
  }
  close(server);
  return 0;
}
