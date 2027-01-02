// The system's lock around a calculation of an open model that may not run commands: what a process may still do once it's on.
// Linux on x86-64 only, for now. Nothing is done here: this makes what start.ts hands to the system.
//   - Landlock: which files. Its own temporary folder, the program and the C library's files to read, and nothing else: no list of
//     names, no write, no start of another program. Of /proc its own few files by name: the folder would give the computer's
//     connections too (net/).
//   - seccomp: which calls. A LIST OF WHAT IS ALLOWED; everything else is refused. No sockets but a pair of its own, no process but
//     threads, no signal but to itself, no new limits, one start only: from descriptor FD, which closes itself with that start.
//     `readlink` is asked of the process outside (start.ts), as Landlock doesn't hold it. `chdir` is refused: with `getcwd` it says
//     where a link leads.

/** the descriptor the program is started from; above the limit that holds from then on, so nothing can be there again */
export const FD = 1000, FILES = 512;
/** Landlock from this version on: before it, a file outside could be cut short by its path */
export const LANDLOCK_MIN = 3;
const X = 1, W = 2, R = 4, LIST = 8, TRUNCATE = 1 << 14, IOCTL = 1 << 15;
/** what this version of Landlock knows of files */
export const handled = (abi: number) => (1 << (abi >= 5 ? 16 : 15)) - 1;
const MAKES = handled(5) & ~(X | (1 << 6) | (1 << 9) | (1 << 10) | (1 << 11) | (1 << 12) | IOCTL); // (no start, no device, no socket, no pipe; a link neither: nothing of it could be followed out, but it isn't needed)
export type Rule = { path: string; may: number; /** it has to be there */ must?: true };
/** what a program reads of itself */
const PROC = ["maps", "stat", "statm", "status", "cgroup", "cmdline"];
const LIBS = ["libc.so.6", "libm.so.6", "libdl.so.2", "librt.so.1", "libpthread.so.0", "libgcc_s.so.1"];
/** What may be opened. `maps`: /proc/self/maps of a program that runs here, for where this system keeps its C library and loader. `reads`: folders with fetched packages. */
export function rules(o: { work: string; program: string; maps: string; pid: number; reads?: string[]; real: (p: string) => string | null }): Rule[] {
  const loaded = new Set(o.maps.split("\n").map((l) => /\s(\/\S.*\.so(?:\.[\w.]+)?)$/.exec(l)?.[1]).filter((p): p is string => !!p));
  const loader = [...loaded].filter((p) => /\/ld-[^/]*\.so[\w.]*$|\/ld-linux[^/]*$/.test(p)), libc = [...loaded].find((p) => /\/libc(\.so\.6|-[\d.]+\.so)$/.test(p));
  const dir = libc?.slice(0, libc.lastIndexOf("/")) ?? null, libs = dir ? LIBS.map((n) => o.real(`${dir}/${n}`)).filter((p): p is string => p !== null) : [];
  return [
    { path: o.program, may: X | R, must: true }, ...loader.map((path): Rule => ({ path, may: X | R, must: true })), ...libs.map((path): Rule => ({ path, may: X | R })),
    ...["/etc/ld.so.cache", "/dev/urandom", "/dev/random", "/proc/meminfo", "/proc/cpuinfo", "/proc/stat"].map((path): Rule => ({ path, may: R })),
    { path: "/dev/null", may: R | W | TRUNCATE }, ...PROC.map((n): Rule => ({ path: `/proc/${o.pid}/${n}`, may: R })),
    ...(o.reads ?? []).map((path): Rule => ({ path, may: R | LIST, must: true })), { path: o.work, may: MAKES, must: true },
  ];
}
/** …of those, what goes for a file alone */
export const FILE_ONLY = X | W | R | TRUNCATE | IOCTL;

const CALLS: Record<string, number> = { read: 0, write: 1, close: 3, stat: 4, fstat: 5, lstat: 6, poll: 7, lseek: 8, mmap: 9, mprotect: 10, munmap: 11, brk: 12, rt_sigaction: 13, rt_sigprocmask: 14, rt_sigreturn: 15, pread64: 17, pwrite64: 18, readv: 19,
  writev: 20, access: 21, pipe: 22, sched_yield: 24, mremap: 25, msync: 26, mincore: 27, madvise: 28, dup: 32, dup2: 33, nanosleep: 35, getpid: 39, sendto: 44, recvfrom: 45, sendmsg: 46, recvmsg: 47, shutdown: 48, getsockname: 51, setsockopt: 54, getsockopt: 55,
  exit: 60, uname: 63, flock: 73, fsync: 74, fdatasync: 75, truncate: 76, ftruncate: 77, getcwd: 79, rename: 82, mkdir: 83, rmdir: 84, unlink: 87, umask: 95, gettimeofday: 96, getrlimit: 97, getrusage: 98, sysinfo: 99, times: 100, getuid: 102, getgid: 104,
  geteuid: 107, getegid: 108, getppid: 110, sigaltstack: 131, sched_getparam: 143, sched_getscheduler: 145, arch_prctl: 158, gettid: 186, futex: 202, sched_getaffinity: 204, epoll_create: 213, getdents64: 217, set_tid_address: 218, clock_gettime: 228, clock_getres: 229,
  clock_nanosleep: 230, exit_group: 231, epoll_wait: 232, epoll_ctl: 233, openat: 257, mkdirat: 258, newfstatat: 262, unlinkat: 263, renameat: 264, faccessat: 269, ppoll: 271, set_robust_list: 273, epoll_pwait: 281, eventfd2: 290, epoll_create1: 291, dup3: 292, pipe2: 293,
  renameat2: 316, getrandom: 318, membarrier: 324, pkey_mprotect: 329, pkey_alloc: 330, pkey_free: 331, statx: 332, rseq: 334, faccessat2: 439 };
// (not among them: who is sent a signal when something comes, and which one (F_SETOWN, F_SETSIG, FIOSETOWN, FIOASYNC): below version 6
//  of Landlock that reaches any process of this user. Nor anything that asks the network)
const FCNTL = { DUPFD: 0, GETFD: 1, SETFD: 2, GETFL: 3, GETLK: 5, SETLK: 6, SETLKW: 7, DUPFD_CLOEXEC: 1030, GETPIPE_SZ: 1032 }, SETFL = 4, O_ASYNC = 0x2000;
const IOCTLS = { TCGETS: 0x5401, TCGETS2: 0x802c542a, TIOCGWINSZ: 0x5413, FIONREAD: 0x541b, FIONBIO: 0x5421, FIONCLEX: 0x5450, FIOCLEX: 0x5451 };
type Step = [code: number, yes: number, no: number, k: number];
/** The filter, as the system takes it: 8 bytes a step. `pid`: the process it's for (it keeps its number through the start). */
export function filter(pid: number): Buffer {
  const NO = 0x50001, GO = 0x7fff0000, ASK = 0x7fc00000, no = (errno: number) => 0x50000 | errno;
  const out: Step[] = [], ret = (v: number): Step => [0x06, 0, 0, v], is = (k: number, yes: number, other: number): Step => [0x15, yes, other, k], low = (i: number): Step => [0x20, 0, 0, 16 + 8 * i], high = (i: number): Step => [0x20, 0, 0, 20 + 8 * i];
  const call = (n: number, body: Step[]) => { out.push(is(n, 0, body.length), ...body); };
  // (another kind of program than x86-64's own ends at once; x32's calls have numbers that aren't in the list)
  out.push([0x20, 0, 0, 4], is(0xc000003e, 1, 0), ret(0x80000000), [0x20, 0, 0, 0]);
  call(435, [ret(no(38))]); // clone3: "isn't there", and the C library takes clone
  call(56, [low(0), [0x45, 0, 1, 0x10000], ret(GO), ret(NO)]); // clone: a thread
  call(322, [low(0), is(FD, 0, 4), low(4), is(0x1000, 0, 2), high(4), is(0, 1, 0), ret(NO), ret(GO)]); // execveat: from FD, by no path
  call(234, [low(0), is(pid, 0, 1), ret(GO), ret(NO)]); // tgkill: itself
  call(302, [low(2), is(0, 0, 2), high(2), is(0, 1, 0), ret(NO), ret(GO)]); // prlimit64: asked, never set
  call(157, [low(0), is(15, 3, 0), is(16, 2, 0), is(0x53564d41, 1, 0), ret(NO), ret(GO)]); // prctl: names of threads and memory
  call(53, [low(0), is(1, 0, 3), low(1), [0x54, 0, 0, 15], is(1, 1, 0), ret(NO), ret(GO)]); // socketpair: a local stream
  const oneOf = (l: number[]): Step[] => l.flatMap((k) => [is(k, 0, 1), ret(GO)]);
  call(72, [low(1), ...oneOf(Object.values(FCNTL)), is(SETFL, 0, 3), low(2), [0x45, 1, 0, O_ASYNC], ret(GO), ret(NO)]); // fcntl (the system looks at the low half of its command alone, too)
  call(16, [low(1), ...oneOf(Object.values(IOCTLS)), ret(NO)]); // ioctl
  call(89, [ret(ASK)]); call(267, [ret(no(22))]); // readlink: start.ts answers; readlinkat: "not a link"
  for (const n of Object.values(CALLS).sort((a, b) => a - b)) out.push(is(n, 0, 1), ret(GO));
  out.push(ret(NO));
  const b = Buffer.alloc(8 * out.length);
  out.forEach(([c, y, n, k], i) => { b.writeUInt16LE(c, 8 * i); b[8 * i + 2] = y; b[8 * i + 3] = n; b.writeUInt32LE(k >>> 0, 8 * i + 4); });
  return b;
}
