// Two system calls place.ts needs that Node's API lacks, called through Bun's FFI:
// - a rename that never replaces anything, in one step: Linux's renameat2 with RENAME_NOREPLACE, macOS's renameatx_np
//   with RENAME_EXCL. Where neither can be had (another runtime, an older system, a disk that doesn't support it),
//   `renameNoReplace` says so and the caller does without (place.ts reserves the name first);
// - a read lease (Linux's fcntl F_SETLEASE, F_RDLCK): granted only while no one has the file open for writing, and
//   while it's held anyone opening it for writing waits until it's let go. So a file can be proven unchanged and
//   removed with no writer able to write to it in between. Its break is told with SIGURG (ignored by default), never
//   SIGIO (which would end the host). Where it can't be had (another system, a file this user doesn't own, a disk
//   without leases), `readLease` says so.
type Native = { call: (from: Buffer, to: Buffer) => number; errno: () => number; fcntl?: (fd: number, cmd: number, arg: number) => number };
let native: Native | null | undefined;
/** tests only: as if the system couldn't */
let off = false;
const AT_FDCWD_LINUX = -100, AT_FDCWD_DARWIN = -2, RENAME_NOREPLACE = 1, RENAME_EXCL = 4;
const CODES: Record<number, string> = { 1: "EPERM", 2: "ENOENT", 5: "EIO", 13: "EACCES", 16: "EBUSY", 17: "EEXIST", 18: "EXDEV", 20: "ENOTDIR", 21: "EISDIR", 22: "EINVAL", 28: "ENOSPC", 30: "EROFS", 36: "ENAMETOOLONG", 38: "ENOSYS", 39: "ENOTEMPTY", 40: "ELOOP", 95: "EOPNOTSUPP", 122: "EDQUOT" };
const CODES_DARWIN: Record<number, string> = { 1: "EPERM", 2: "ENOENT", 5: "EIO", 13: "EACCES", 16: "EBUSY", 17: "EEXIST", 18: "EXDEV", 20: "ENOTDIR", 21: "EISDIR", 22: "EINVAL", 28: "ENOSPC", 30: "EROFS", 45: "ENOTSUP", 62: "ELOOP", 63: "ENAMETOOLONG", 66: "ENOTEMPTY", 69: "EDQUOT", 78: "ENOSYS" };

function load(): Native | null {
  if (native !== undefined) return native;
  native = null;
  try {
    if (typeof (globalThis as any).Bun === "undefined") return null;
    const ffi = require("bun:ffi");
    const { dlopen, FFIType, ptr, read } = ffi;
    if (process.platform === "linux") {
      let lib: any = null;
      for (const name of ["libc.so.6", "libc.so", "libc.musl-x86_64.so.1", "libc.musl-aarch64.so.1"]) { try { lib = dlopen(name, { renameat2: { args: [FFIType.i32, FFIType.ptr, FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 }, fcntl: { args: [FFIType.i32, FFIType.i32, FFIType.i32], returns: FFIType.i32 }, __errno_location: { args: [], returns: FFIType.ptr } }); break; } catch {} }
      if (!lib) return null;
      const s = lib.symbols;
      native = { call: (f, t) => s.renameat2(AT_FDCWD_LINUX, ptr(f), AT_FDCWD_LINUX, ptr(t), RENAME_NOREPLACE), errno: () => read.i32(s.__errno_location(), 0), fcntl: (fd, cmd, arg) => s.fcntl(fd, cmd, arg) };
    } else if (process.platform === "darwin") {
      const lib = dlopen("libSystem.B.dylib", { renameatx_np: { args: [FFIType.i32, FFIType.ptr, FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 }, __error: { args: [], returns: FFIType.ptr } });
      const s = lib.symbols;
      native = { call: (f, t) => s.renameatx_np(AT_FDCWD_DARWIN, ptr(f), AT_FDCWD_DARWIN, ptr(t), RENAME_EXCL), errno: () => read.i32(s.__error(), 0) };
    }
  } catch { native = null; }
  return native;
}

const cstr = (p: string) => Buffer.concat([Buffer.from(p), Buffer.from([0])]);

/** `from` renamed to `to` in one step, failing with EEXIST if `to` is taken (a folder, even an empty one, too). False
 *  if this system can't (then nothing was done). Other failures throw an error with the OS's code. */
export function renameNoReplace(from: string, to: string): boolean {
  const n = off ? null : load();
  if (!n) return false;
  const f = cstr(from), t = cstr(to);
  if (n.call(f, t) === 0) return true;
  const errno = n.errno();
  const code = (process.platform === "darwin" ? CODES_DARWIN : CODES)[errno] ?? `E${errno}`;
  // (not supported here (the call, or this disk): nothing was done; the caller does without)
  if (code === "ENOSYS" || code === "EINVAL" || code === "EOPNOTSUPP" || code === "ENOTSUP") return false;
  throw Object.assign(new Error(code), { code, errno });
}

const F_SETSIG = 10, F_SETLEASE = 1024, F_RDLCK = 0, F_UNLCK = 2, SIGURG = 23, EAGAIN = 11;
/** tests only: as if leases couldn't be had */
let noLeases = false;
/** A read lease on `fd` (open read-only): "granted" (no one has the file open for writing, and no one can open it for
 *  writing until `letGo`), "busy" (someone has it open for writing), or "unsupported" (it can't be known here). */
export function readLease(fd: number): "granted" | "busy" | "unsupported" {
  const n = noLeases || process.platform !== "linux" ? null : load();
  if (!n?.fcntl) return "unsupported";
  if (n.fcntl(fd, F_SETSIG, SIGURG) !== 0) return "unsupported";
  if (n.fcntl(fd, F_SETLEASE, F_RDLCK) === 0) return "granted";
  return n.errno() === EAGAIN ? "busy" : "unsupported";
}
/** The lease on `fd` let go (closing it does too). */
export function letGo(fd: number) { const n = load(); try { n?.fcntl?.(fd, F_SETLEASE, F_UNLCK); } catch {} }
/** Tests only: do without leases (place.ts's best-effort way). */
export function withoutLeases(on: boolean) { noLeases = on; }

/** Tests only: whether this system renames without replacing in one step. */
export const hasRenameNoReplace = () => !!load();
/** Tests only: do without it (the reservation and the hard links place.ts uses where the system can't). */
export function withoutRenameNoReplace(on: boolean) { off = on; }