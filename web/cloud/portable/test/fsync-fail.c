// Tests only: fsync and fdatasync fail with EIO, for files whose path contains
// $SB_FSYNC_FAIL_MATCH, while the file $SB_FSYNC_FAIL_FILE exists.  Loaded
// with LD_PRELOAD into a test server process; never part of a build.
// Every call is counted in $SB_FSYNC_COUNT_FILE when set (one byte appended), and
// traced in order in $SB_FSYNC_TRACE_FILE when set ("F <path>" per fsync, "U <path>"
// per unlink).  unlink and mkdir fail with EROFS where the path contains
// $SB_ROFS_MATCH, as on a disk that has turned read-only (Bun opens files past libc).
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static int should_fail(int fd) {
  const char *trigger = getenv("SB_FSYNC_FAIL_FILE");
  const char *match = getenv("SB_FSYNC_FAIL_MATCH");
  if (!trigger || !match || access(trigger, F_OK) != 0) return 0;
  char link[64], target[4096];
  snprintf(link, sizeof link, "/proc/self/fd/%d", fd);
  ssize_t n = readlink(link, target, sizeof target - 1);
  if (n < 0) return 0;
  target[n] = 0;
  return strstr(target, match) != NULL;
}

static void count(void) {
  const char *path = getenv("SB_FSYNC_COUNT_FILE");
  if (!path) return;
  int fd = open(path, O_WRONLY | O_APPEND | O_CREAT, 0600);
  if (fd < 0) return;
  (void)!write(fd, "s", 1);
  close(fd);
}

static void trace(char kind, const char *path) {
  const char *t = getenv("SB_FSYNC_TRACE_FILE");
  if (!t || !path) return;
  int fd = open(t, O_WRONLY | O_APPEND | O_CREAT, 0600);
  if (fd < 0) return;
  char line[4200];
  int n = snprintf(line, sizeof line, "%c %s\n", kind, path);
  if (n > 0) (void)!write(fd, line, n < (int)sizeof line ? n : (int)sizeof line - 1);
  close(fd);
}

static void trace_fd(int fd) {
  if (!getenv("SB_FSYNC_TRACE_FILE")) return;
  char link[64], target[4096];
  snprintf(link, sizeof link, "/proc/self/fd/%d", fd);
  ssize_t n = readlink(link, target, sizeof target - 1);
  if (n < 0) return;
  target[n] = 0;
  trace('F', target);
}

static int read_only(const char *path) {
  const char *match = getenv("SB_ROFS_MATCH");
  if (!match || !path || !strstr(path, match)) return 0;
  errno = EROFS;
  return 1;
}

int mkdir(const char *path, mode_t mode) {
  static int (*real)(const char *, mode_t);
  if (!real) real = (int (*)(const char *, mode_t))dlsym(RTLD_NEXT, "mkdir");
  return read_only(path) ? -1 : real(path, mode);
}

int mkdirat(int dirfd, const char *path, mode_t mode) {
  static int (*real)(int, const char *, mode_t);
  if (!real) real = (int (*)(int, const char *, mode_t))dlsym(RTLD_NEXT, "mkdirat");
  return read_only(path) ? -1 : real(dirfd, path, mode);
}

int unlink(const char *path) {
  static int (*real)(const char *);
  if (!real) real = (int (*)(const char *))dlsym(RTLD_NEXT, "unlink");
  int r = read_only(path) ? -1 : real(path);
  if (r == 0) trace('U', path);
  return r;
}

int unlinkat(int dirfd, const char *path, int flags) {
  static int (*real)(int, const char *, int);
  if (!real) real = (int (*)(int, const char *, int))dlsym(RTLD_NEXT, "unlinkat");
  int r = read_only(path) ? -1 : real(dirfd, path, flags);
  if (r == 0) trace('U', path);
  return r;
}

int fsync(int fd) {
  static int (*real)(int);
  if (!real) real = (int (*)(int))dlsym(RTLD_NEXT, "fsync");
  count();
  trace_fd(fd);
  if (should_fail(fd)) { errno = EIO; return -1; }
  return real(fd);
}

int fdatasync(int fd) {
  static int (*real)(int);
  if (!real) real = (int (*)(int))dlsym(RTLD_NEXT, "fdatasync");
  count();
  trace_fd(fd);
  if (should_fail(fd)) { errno = EIO; return -1; }
  return real(fd);
}
