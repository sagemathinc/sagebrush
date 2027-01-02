// A program under the system's lock (lock.ts), as the host starts it: sagebrush-host calc-run WORK PROGRAM ARGS...
// Two processes. The outer one (calc-run) starts the inner one and stays: it answers each `readlink` of the program, with the program's
// own path for /proc/self/exe and "not a link" for everything else, and never lets the call itself through. The inner one (calc-in)
// closes what it has open, puts the lock on itself and becomes the program. The program ends with the outer one, and that one with the
// host, whatever ends them. Nothing is started where a step fails: then it ends with 125 and says which in one line.
import { closeSync, constants, openSync, readFileSync, readSync, realpathSync, statSync, writeSync } from "node:fs";
import { FD, FILE_ONLY, FILES, filter, handled, LANDLOCK_MIN, rules } from "./lock.ts";

/** it ended so: the lock couldn't be put on, and nothing ran */
export const NOT_STARTED = 125;
const SYS = { execveat: 322n, pidfd_open: 434n, pidfd_getfd: 438n, close_range: 436n, landlock_create: 444n, landlock_add: 445n, landlock_on: 446n, seccomp: 317n, prlimit: 302n, prctl: 157n, dup3: 292n, ioctl: 16n, poll: 7n, pread: 17n, pwrite: 18n } as const;
const PR_DEATH = 1n, PR_NO_NEW = 38n, KILL = 9n;

function system() {
  const ffi = require("bun:ffi"), { dlopen, FFIType: T, ptr, read } = ffi;
  const c = dlopen("libc.so.6", { syscall: { args: [T.i64, T.i64, T.i64, T.i64, T.i64, T.i64, T.i64], returns: T.i64 }, __errno_location: { args: [], returns: T.ptr }, getppid: { args: [], returns: T.i32 } }).symbols;
  const at = (b: Uint8Array | null) => (b ? BigInt(ptr(b)) : 0n);
  const raw = (n: bigint, ...a: (bigint | number)[]): number => Number(c.syscall(n, ...[...a, 0, 0, 0, 0, 0, 0].slice(0, 6).map(BigInt)));
  const errno = () => read.i32(c.__errno_location(), 0);
  const sys = (what: string, n: bigint, ...a: (bigint | number)[]): number => { const r = raw(n, ...a); if (r < 0) throw new Error(`${what}: error ${errno()}`); return r; };
  return { at, raw, sys, errno, ppid: () => c.getppid() as number };
}
type Sys = ReturnType<typeof system>;
/** Landlock's version here; 0: none */
export const landlockHere = (s: Sys = system()) => Math.max(0, s.raw(SYS.landlock_create, 0, 0, 1));
/** Why no program can be locked here, in plain words; null: it can, as far as that's known before one is. */
export function noLockHere(): string | null {
  if (process.platform !== "linux" || process.arch !== "x64") return "this kind of computer has no lock that Sagebrush can use yet";
  try { return landlockHere() >= LANDLOCK_MIN ? null : "this computer's Linux is too old for the lock, or has it switched off"; } catch { return "this computer's Linux can't be asked for the lock"; }
}
const fail = (why: string): never => { try { writeSync(2, `The lock couldn't be put on, so nothing was run: ${why}\n`); } catch {} process.exit(NOT_STARTED); };
const cstr = (s: string) => Buffer.from(`${s}\0`);
/** pointers to those, and a null at the end */
const list = (s: Sys, l: Buffer[]) => { const b = Buffer.alloc(8 * (l.length + 1)); l.forEach((x, i) => b.writeBigUInt64LE(s.at(x), 8 * i)); return b; };

/** The inner one. Descriptors 3 and 4: what it tells the outer one, and what it waits for. */
export function inner(argv: string[], /** not more of Landlock than this version has (tests) */ most = Infinity): never {
  try {
    const [outer, work, program, ...args] = argv, s = system(), abi = Math.min(landlockHere(s), most);
    if (abi < LANDLOCK_MIN) fail("this Linux has no lock that is enough");
    process.chdir(work);
    // (made before the lock, and held till the start)
    const strings = [program, ...args].map(cstr), env = Object.entries({ HOME: work, TMPDIR: work, LANG: "C.UTF-8", DENO_NO_UPDATE_CHECK: "1" }).map(([k, v]) => cstr(`${k}=${v}`)), a = list(s, strings), e = list(s, env), empty = cstr("");
    const limit = (soft: number, hard: number) => { const b = Buffer.alloc(16); b.writeBigUInt64LE(BigInt(soft), 0); b.writeBigUInt64LE(BigInt(hard), 8); return b; }, got = Buffer.alloc(16);
    s.sys("limits", SYS.prlimit, 0, 7, 0, s.at(got));
    const hard = got.readBigUInt64LE(8); if (hard <= BigInt(FD)) fail("too few files may be open here");
    got.writeBigUInt64LE(hard < 4096n ? hard : 4096n, 0); s.sys("limits", SYS.prlimit, 0, 7, s.at(got), 0);
    const fd = openSync(program, constants.O_RDONLY); s.sys("the program", SYS.dup3, fd, FD, 0o2000000); closeSync(fd);
    // (everything else closes at the start: nothing but 0, 1 and 2 goes in)
    s.sys("closing", SYS.close_range, 3, 0xffffffff, 4);
    s.sys("no core", SYS.prlimit, 0, 4, s.at(limit(0, 0)), 0); s.sys("no more files", SYS.prlimit, 0, 7, s.at(limit(FILES, FILES)), 0);
    s.sys("no new rights", SYS.prctl, PR_NO_NEW, 1);
    s.sys("ending", SYS.prctl, PR_DEATH, KILL); if (s.ppid() !== Number(outer)) process.exit(NOT_STARTED);
    const real = (p: string) => { try { return realpathSync(p); } catch { return null; } };
    const attr = Buffer.alloc(24); attr.writeBigUInt64LE(BigInt(handled(abi)), 0); if (abi >= 4) attr.writeBigUInt64LE(3n, 8); if (abi >= 6) attr.writeBigUInt64LE(3n, 16);
    const set = s.sys("Landlock", SYS.landlock_create, s.at(attr), abi >= 6 ? 24 : abi >= 4 ? 16 : 8, 0);
    for (const r of rules({ work, program, maps: readFileSync("/proc/self/maps", "utf8"), pid: process.pid, reads: JSON.parse(process.env.SB_CALC_READS ?? "[]"), real })) {
      let p: number; try { p = openSync(r.path, 0o10000000); } catch (x) { if (r.must) throw x; continue; } // (O_PATH)
      const b = Buffer.alloc(12); b.writeBigUInt64LE(BigInt(r.may & handled(abi) & (statSync(r.path).isDirectory() ? -1 : FILE_ONLY)), 0); b.writeInt32LE(p, 8);
      s.sys(`Landlock, ${r.path}`, SYS.landlock_add, set, 1, s.at(b), 0); closeSync(p);
    }
    const code = filter(process.pid), prog = Buffer.alloc(16); prog.writeUInt16LE(code.length / 8, 0); prog.writeBigUInt64LE(s.at(code), 8);
    const go = Buffer.alloc(1);
    s.sys("Landlock", SYS.landlock_on, set, 0);
    const ask = s.sys("seccomp", SYS.seccomp, 1, 8, s.at(prog));
    writeSync(3, `${ask}\n`);
    if (readSync(4, go, 0, 1, null) !== 1 || go[0] !== 0x31) process.exit(NOT_STARTED);
    s.raw(SYS.execveat, FD, s.at(empty), s.at(a), s.at(e), 0x1000);
    fail(`the program didn't start (error ${s.errno()})`);
  } catch (e) { fail((e as Error).message); }
  process.exit(NOT_STARTED);
}

/** The outer one. */
export async function outer(argv: string[], self: string[]): Promise<never> {
  const s = system(), [host, work, program] = argv, name = Buffer.from(realpathSync(program)), SELF = Buffer.from("/proc/self/exe\0");
  s.sys("ending", SYS.prctl, PR_DEATH, KILL); if (s.ppid() !== Number(host)) process.exit(NOT_STARTED);
  const pipe = () => { const b = Buffer.alloc(8); s.sys("a pipe", 293n, s.at(b), 0o2000000); return [b.readInt32LE(0), b.readInt32LE(4)]; };
  const [says, tell] = pipe(), [hears, go] = pipe();
  const p = Bun.spawn([...self, String(process.pid), work, name.toString(), ...argv.slice(3)], { stdio: ["ignore", 1, 2, tell, hears], env: { PATH: "/usr/bin:/bin", ...(process.env.SB_CALC_READS ? { SB_CALC_READS: process.env.SB_CALC_READS } : {}) } });
  closeSync(tell); closeSync(hears);
  const word = Buffer.alloc(16), n = readSync(says, word, 0, 16, null);
  if (n > 0) try {
    const it = s.sys("the process", SYS.pidfd_open, p.pid, 0), ask = s.sys("its questions", SYS.pidfd_getfd, it, Number(word.toString("latin1", 0, n)), 0);
    // (seen from outside too, before it may start: the filter is on, and no new rights)
    if (!/^NoNewPrivs:\t1$/m.test(readFileSync(`/proc/${p.pid}/status`, "utf8")) || !/^Seccomp:\t2$/m.test(readFileSync(`/proc/${p.pid}/status`, "utf8"))) throw new Error("it isn't on");
    writeSync(go, "1");
    const q = Buffer.alloc(80), a = Buffer.alloc(24), id = Buffer.alloc(8), text = Buffer.alloc(SELF.length), fds = Buffer.alloc(16); fds.writeInt32LE(ask, 0); fds.writeInt16LE(1, 4); fds.writeInt32LE(it, 8); fds.writeInt16LE(1, 12);
    const stands = () => s.raw(SYS.ioctl, ask, 0x40082102, s.at(id)) === 0;
    for (;;) {
      if (s.raw(SYS.poll, s.at(fds), 2, -1) < 0) { if (s.errno() === 4) continue; throw new Error("waiting"); }
      if (fds.readInt16LE(14)) break; // (it has ended)
      if (!(fds.readInt16LE(6) & 1)) { fds.writeInt32LE(-1, 0); continue; } // (nobody asks any more)
      q.fill(0); if (s.raw(SYS.ioctl, ask, 0xc0502100, s.at(q)) < 0) continue;
      q.copy(id, 0, 0, 8);
      const thread = q.readUInt32LE(8), from = q.readBigUInt64LE(32), to = q.readBigUInt64LE(40), room = q.readBigUInt64LE(48);
      let length = 0, mem = -1;
      // (the memory is opened first, and then the system is asked whether the question still stands: only then is it surely that
      //  thread's, whoever has its number by now. And once more right before something is written)
      try {
        mem = openSync(`/proc/${thread}/mem`, "r+"); text.fill(0);
        if (stands() && s.raw(SYS.pread, mem, s.at(text), text.length, from) === text.length && text.equals(SELF)) {
          const k = Number(room < BigInt(name.length) ? room : BigInt(name.length));
          if (k > 0 && stands() && s.raw(SYS.pwrite, mem, s.at(name), k, to) === k) length = k;
        }
      } catch {} finally { if (mem >= 0) closeSync(mem); }
      a.fill(0); id.copy(a); a.writeBigInt64LE(BigInt(length), 8); a.writeInt32LE(length ? 0 : -22, 16);
      s.raw(SYS.ioctl, ask, 0xc0182101, s.at(a));
    }
  } catch (e) { p.kill(9); await p.exited; fail((e as Error).message); }
  await p.exited;
  process.exit(p.signalCode ? 128 + ({ SIGKILL: 9, SIGSEGV: 11, SIGABRT: 6, SIGILL: 4, SIGBUS: 7, SIGFPE: 8, SIGSYS: 31, SIGTERM: 15, SIGTRAP: 5 } as Record<string, number>)[p.signalCode]! || 255 : p.exitCode ?? 255);
}

// (as a file of its own in a checkout; the packaged program has the two words of cli.ts)
if (import.meta.main) { const [what, ...rest] = process.argv.slice(2); if (what === "calc-in") inner(rest); else await outer(rest, [process.execPath, import.meta.path, "calc-in"]); }
