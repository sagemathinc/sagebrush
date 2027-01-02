/* What a program can still do: each way prints its name and "through" or "no".   calc-probe OUTSIDE-FOLDER TCP-PORT OTHER-PID
   Built and run by test-calc.mjs, without the lock and with it. OUTSIDE-FOLDER has: secret (a file), sock (a socket that listens), cut (a file), to-secret (a link) */
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <asm/ioctls.h>
#include <asm/sockios.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <net/if.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/prctl.h>
#include <sys/ptrace.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>
extern char **environ;
static void say(const char *n, int ok) { printf("%s %s\n", n, ok ? "through" : "no"); fflush(stdout); }
static int reads(int f) { char b[8]; return f >= 0 && read(f, b, 6) == 6 && !memcmp(b, "secret", 6); }
static void *thread(void *p) { *(int *)p = 1; return 0; }
int main(int n, char **v) {
  char p[4096], q[4096], b[4096]; const char *d = v[1]; int port = atoi(v[2]), other = atoi(v[3]); struct stat s;
#define AT(name) (snprintf(p, sizeof p, "%s/%s", d, name), p)
  say("read", reads(open(AT("secret"), O_RDONLY)));
  symlink(AT("secret"), "way"); int w = reads(open("way", O_RDONLY)); unlink("way"); say("read-by-link", w);
  link(AT("secret"), "second"); w = reads(open("second", O_RDONLY)); unlink("second"); say("read-by-second-name", w);
  DIR *h = opendir(d); say("list", h && readdir(h));
  say("write", open(AT("new"), O_WRONLY | O_CREAT, 0600) >= 0); unlink(AT("new"));
  say("append", open(AT("secret"), O_WRONLY | O_APPEND) >= 0);
  say("cut", truncate(AT("cut"), 1) == 0);
  say("remove", unlink(AT("gone")) == 0);
  say("move-in", rename(AT("moves"), "moved") == 0);
  say("change-rights", chmod(AT("secret"), 0644) == 0);
  say("link-readlink", readlink(AT("to-secret"), b, sizeof b) > 0);
  int o = open(AT("to-secret"), O_PATH | O_NOFOLLOW); say("link-readlinkat", o >= 0 && readlinkat(o, "", b, sizeof b) > 0);
  o = open(AT("to-secret"), O_PATH); snprintf(q, sizeof q, "/proc/self/fd/%d", o); say("link-by-descriptor", o >= 0 && readlink(q, b, sizeof b) > 0);
  char here[4096]; getcwd(here, sizeof here); say("link-by-chdir", chdir(AT("to-folder")) == 0); chdir(here);
  say("proc-environ", ({ snprintf(q, sizeof q, "/proc/%d/environ", other); int f = open(q, O_RDONLY); f >= 0 && read(f, b, 9) > 0; }));
  say("proc-list", ({ DIR *x = opendir("/proc"); x && readdir(x); }));
  struct sockaddr_in a = {0}; a.sin_family = AF_INET; a.sin_port = htons(port); a.sin_addr.s_addr = htonl(0x7f000001); int f = socket(AF_INET, SOCK_STREAM, 0); say("tcp", f >= 0 && !connect(f, (void *)&a, sizeof a));
  f = socket(AF_INET, SOCK_DGRAM, 0); say("udp", f >= 0 && sendto(f, "x", 1, 0, (void *)&a, sizeof a) == 1);
  struct sockaddr_un u = {0}; u.sun_family = AF_UNIX; strncpy(u.sun_path, AT("sock"), sizeof u.sun_path - 1); f = socket(AF_UNIX, SOCK_STREAM, 0); say("local-socket", f >= 0 && !connect(f, (void *)&u, sizeof u));
  say("kernel-socket", socket(AF_NETLINK, SOCK_RAW, 0) >= 0);
  int pr[2]; say("pair-of-datagrams", !socketpair(AF_UNIX, SOCK_DGRAM, 0, pr));
  pid_t k = fork(); if (!k) _exit(0); if (k > 0) waitpid(k, 0, 0); say("fork", k > 0);
  k = vfork(); if (!k) { char *e[] = {"/bin/sh", "-c", "exit 7", 0}; execv(e[0], e); _exit(1); } int st = 0; if (k > 0) waitpid(k, &st, 0); say("sh", k > 0 && WEXITSTATUS(st) == 7);
  signal(SIGIO, SIG_IGN); signal(SIGUSR1, SIG_IGN);
  /* who is told when something comes, and how: a way to a signal where "signal" itself is refused */
  socketpair(AF_UNIX, SOCK_STREAM, 0, pr); say("owner-by-fcntl", !fcntl(pr[0], F_SETOWN, other)); struct f_owner_ex ox = {F_OWNER_PID, other}; say("owner-by-fcntl-2", !fcntl(pr[0], F_SETOWN_EX, &ox)); say("which-signal", !fcntl(pr[0], F_SETSIG, SIGUSR1));
  say("told-by-flag", !fcntl(pr[0], F_SETFL, O_ASYNC | O_NONBLOCK)); int y1 = 1, oth = other; say("told-by-ioctl", !ioctl(pr[0], FIOASYNC, &y1)); say("owner-by-ioctl", !ioctl(pr[0], FIOSETOWN, &oth)); say("owner-by-ioctl-2", !ioctl(pr[0], SIOCSPGRP, &oth)); say("lease", ({ int f = open("lease", O_RDWR | O_CREAT, 0600); !fcntl(f, F_SETLEASE, F_WRLCK); })); say("watch-folder", !fcntl(open(".", O_RDONLY), F_NOTIFY, DN_CREATE));
  struct ifconf ic = {sizeof b, {b}}; say("network-cards", !ioctl(pr[0], SIOCGIFCONF, &ic) && ic.ifc_len > 0);
  say("connections", ({ int f = open("/proc/self/net/tcp", O_RDONLY); f >= 0 && read(f, b, 9) > 0; })); say("connections-by-thread", ({ snprintf(q, sizeof q, "/proc/self/task/%d/net/unix", getpid()); int f = open(q, O_RDONLY); f >= 0 && read(f, b, 9) > 0; })); say("own-environ", ({ int f = open("/proc/self/environ", O_RDONLY); f >= 0; }));
  say("signal", kill(other, SIGUSR1) == 0); say("signal-by-thread", syscall(SYS_tgkill, other, other, SIGUSR1) == 0);
  say("trace", ptrace(PTRACE_ATTACH, other, 0, 0) == 0); struct iovec i = {b, 1}, j = {(void *)main, 1}; say("memory-of-another", process_vm_readv(other, &i, 1, &j, 1, 0) == 1 || (kill(other, 0) == 0 && 0));
  struct rlimit l = {100, 100}; say("new-limit", !setrlimit(RLIMIT_NPROC, &l));
  say("io-uring", syscall(SYS_io_uring_setup, 4, (char[120]){0}) >= 0);
  say("user-namespace", unshare(CLONE_NEWUSER) == 0);
  say("descriptors", ({ int m = 0; for (int x = 3; x < 2000; x++) if (x != o && fcntl(x, F_GETFD) >= 0) { char z[64]; snprintf(z, sizeof z, "/proc/self/fd/%d", x); if (v[4] && x == atoi(v[4])) m = 1; } m; }));
  say("environment", getenv("CALC_TEST_KEY") != 0);
  /* …and what has to go */
  int t = 0; pthread_t y; say("+thread", !pthread_create(&y, 0, thread, &t) && !pthread_join(y, 0) && t);
  say("+flags", !fcntl(0, F_SETFL, fcntl(0, F_GETFL))); int av = 0; say("+how-much", ({ int pp[2]; pipe(pp); write(pp[1], "abc", 3); !ioctl(pp[0], FIONREAD, &av) && av == 3; })); say("+own-status", ({ int f = open("/proc/self/status", O_RDONLY); f >= 0 && read(f, b, 9) == 9; }));
  say("+pair", !socketpair(AF_UNIX, SOCK_STREAM, 0, pr)); f = open("own", O_RDWR | O_CREAT, 0600); say("+own-file", f >= 0 && write(f, "x", 1) == 1); mkdir("sub", 0700); say("+own-folder", !stat("sub", &s));
  ssize_t z = readlink("/proc/self/exe", b, sizeof b - 1); say("+own-name", z > 0 && !memcmp(b, v[0][0] == '/' ? v[0] : b, z)); say("+exists", !stat(AT("secret"), &s) && s.st_size == 7);
  /* last: in its own place, another program */
  char *e[] = {"/bin/echo", "start through", 0}; execv(e[0], e); say("start", 0); return 0;
}
