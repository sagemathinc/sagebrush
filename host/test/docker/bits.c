// Each system call that can give a file the bits 04000 or 02000, by its number, in the folder it's started in: what it answered, and
// the mode there is then. Ends with 0 if no file got one. (run.mjs: on the computer itself, and as root inside with SB_SUDO=on)
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>
#include <linux/openat2.h>
#ifndef SYS_fchmodat2
#define SYS_fchmodat2 452
#endif
static char *F; static int D, got;
static void fresh(const char *n) { F = (char *)n; unlink(n); int f = syscall(SYS_openat, AT_FDCWD, n, O_CREAT | O_WRONLY, 0755); close(f); }
static void say(const char *what, long r) { int e = errno; struct stat s; memset(&s, 0, sizeof s); int there = !lstat(F, &s); got |= S_ISREG(s.st_mode) && (s.st_mode & 06000);
  printf("%-34s %-28s %s%o\n", what, r < 0 ? strerror(e) : "done", there ? "mode " : "no file ", s.st_mode & 07777); fflush(stdout); }
#define MADE(n, what, call) do { F = n; unlink(n); errno = 0; long r = call; if (r > 2) close(r); say(what, r); } while (0)
#define CHANGED(n, what, call) do { fresh(n); errno = 0; say(what, call); } while (0)
int main(void) {
  umask(0); D = AT_FDCWD; struct open_how h = { .flags = O_CREAT | O_WRONLY, .mode = 04755 };
  for (int i = 0; i < 2; i++) { int m = i ? 02755 : 04755; printf("-- %o\n", m);
#ifdef __x86_64__
    CHANGED("a", "chmod", syscall(SYS_chmod, "a", m));
#endif
    CHANGED("b", "fchmod", ({ int f = open("b", O_RDONLY); long r = syscall(SYS_fchmod, f, m); int e = errno; close(f); errno = e; r; }));
    CHANGED("c", "fchmodat", syscall(SYS_fchmodat, D, "c", m));
    CHANGED("d", "fchmodat2", syscall(SYS_fchmodat2, D, "d", m, 0));
#ifdef __x86_64__
    MADE("e", "open", syscall(SYS_open, "e", O_CREAT | O_WRONLY, m));
#endif
    MADE("f", "openat", syscall(SYS_openat, D, "f", O_CREAT | O_WRONLY, m));
#ifdef __x86_64__
    MADE("g", "creat", syscall(SYS_creat, "g", m));
    MADE("h", "mknod", syscall(SYS_mknod, "h", S_IFREG | m, 0));
#endif
    MADE("i", "mknodat", syscall(SYS_mknodat, D, "i", S_IFREG | m, 0));
    MADE("j", "openat, a mode with high bits", syscall(SYS_openat, D, "j", O_CREAT | O_WRONLY, 0xffffffff00000000UL | m));
    h.mode = m; MADE("k", "openat2", syscall(SYS_openat2, D, "k", &h, sizeof h));
    MADE("l", "open O_TMPFILE, then linked", ({ int f = syscall(SYS_openat, D, ".", O_TMPFILE | O_RDWR, m); char p[64]; sprintf(p, "/proc/self/fd/%d", f); int e = errno; long r = f < 0 ? -1 : linkat(D, p, D, "l", AT_SYMLINK_FOLLOW); if (f < 0) errno = e; r; }));
    rmdir("dir"); F = "dir"; errno = 0; say("mkdir", syscall(SYS_mkdirat, D, "dir", m)); rmdir("dir");
  }
  F = "a"; errno = 0; say("io_uring_setup", syscall(425, 1, NULL));
  puts("-- what has to work"); fresh("x"); say("chmod 1755", fchmodat(D, "x", 01755, 0)); say("chmod 644", fchmodat(D, "x", 0644, 0));
  errno = 0; int f = syscall(SYS_openat, D, "x", O_RDONLY, 06755); say("open to read, a stray mode", f); close(f); f = syscall(SYS_openat, D, "x", O_RDWR, 06755); say("open to write, a stray mode", f); close(f);
#ifdef __x86_64__
  for (int i = 0; i < 2; i++) { fresh("y"); fflush(stdout); int st; pid_t p = fork(); if (!p) { long r;
      if (i) asm volatile("syscall" : "=a"(r) : "0"(0x40000000L + SYS_chmod), "D"("y"), "S"(04755L) : "rcx", "r11", "memory");
      else { static char y32[] = "y"; char *q = y32; asm volatile("int $0x80" : "=a"(r) : "0"(15L), "b"(q), "c"(04755L) : "memory"); }
      _exit(r == 0 ? 0 : 1); }
    waitpid(p, &st, 0); struct stat s; stat("y", &s); got |= !!(s.st_mode & 06000); printf("%-34s %-28s mode %o\n", i ? "chmod as x32 has it" : "chmod as 32 bit has it", WIFSIGNALED(st) ? strsignal(WTERMSIG(st)) : WEXITSTATUS(st) ? "refused" : "done", s.st_mode & 07777); }
#endif
  return got;
}
