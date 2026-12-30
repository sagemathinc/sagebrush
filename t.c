// what the system can tell of a file that others use, and a rename that never replaces
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/mount.h>
#include <libproc.h>
#ifndef F_SETLEASE
#define F_SETLEASE 106
#endif
static void say(const char *w, int r) { printf("%s: %d%s%s\n", w, r, r < 0 ? " " : "", r < 0 ? strerror(errno) : ""); }
int main(int c, char **v) {
  if (!strcmp(v[1], "rename")) { int r = renamex_np(v[2], v[3], RENAME_EXCL); say("rename", r); return r < 0; }
  if (!strcmp(v[1], "open")) { pid_t p[64]; int n = proc_listpidspath(PROC_ALL_PIDS, 0, v[2], c > 3 ? PROC_LISTPIDSPATH_PATH_IS_VOLUME : 0, p, sizeof p); printf("proc_listpidspath: %d processes:", n < 0 ? n : (int)(n / sizeof(pid_t))); for (int i = 0; i < n / (int)sizeof(pid_t) && i < 64; i++) printf(" %d", p[i]); printf(" (me %d)\n", getpid()); return 0; }
  if (!strcmp(v[1], "dirfd")) { // a folder held open before it's moved: may its files still be opened through it afterwards
    int d = open(v[2], O_RDONLY | O_DIRECTORY); say("folder held", d); fflush(stdout); for (int i = 0; i < 300 && access(v[3], F_OK); i++) usleep(100000);
    int f = openat(d, "a.txt", O_RDONLY); say("a file opened through it", f); fflush(stdout); return 0; }
  if (!strcmp(v[1], "lease")) { int f = open(v[2], O_RDONLY); int r = fcntl(f, F_SETLEASE, F_RDLCK); say("read lease", r); return 0; }
  // hold a file open for writing, or only mapped, and write into it when told by a file named go
  if (!strcmp(v[1], "hold")) {
    int f = open(v[2], O_RDWR); struct stat s; fstat(f, &s);
    char *m = !strcmp(v[3], "map") ? mmap(0, s.st_size, PROT_READ | PROT_WRITE, MAP_SHARED, f, 0) : 0;
    if (m) close(f);
    puts("holding"); fflush(stdout);
    for (int i = 0; i < 300 && access(v[4], F_OK); i++) usleep(100000);
    if (m) { m[0] = 'X'; puts("wrote through the map"); } else say("wrote by the handle", (int)pwrite(f, "X", 1, 0));
    fflush(stdout); usleep(500000); return 0; }
  if (!strcmp(v[1], "over")) { // write over bytes that are there already, and flush to the disk
    int f = open(v[2], O_RDWR); char b[4096]; memset(b, 'j', sizeof b); int r = 0; for (int i = 0; i < atoi(v[3]) && r >= 0; i++) r = (int)pwrite(f, b, sizeof b, (off_t)i * 4096); say("written over", r); say("F_FULLFSYNC", fcntl(f, F_FULLFSYNC)); return 0; }
  return 2; }
