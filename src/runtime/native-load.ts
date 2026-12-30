// Loading the native engine addon (#7, design N1 r3 S1): never through Node's module resolution, always from the
// exact absolute path the host gives (SAGEBRUSH_ADDON), and only after its bytes match the sha256 the host took
// from the verified manifest (SAGEBRUSH_ADDON_SHA256). Nothing switches the check off: development and CI pass the
// real hash of the addon they just built.
//
// - Linux: the file is opened once (no-follow), checked (a regular file of this user, not group- or
//   world-writable), hashed from that descriptor, and loaded through /proc/self/fd/<n>: the same inode, so a path
//   renamed or replaced after the check can't change what loads.
// - macOS (no /proc/self/fd): the verified bytes are copied into a fresh 0700 directory of this run, re-hashed,
//   made read-only (0500) and loaded from there.
// The remaining window is an in-place write to the file by a process of the same user between the hash and the
// mapping; that user can as well rewrite the bundle, Node or this process, so it is outside this check's threat
// model (stated in the design, as for r3.4's hook).

export type NativeLoad = { ok: true; addon: any } | { ok: false; why: string; forbidden?: boolean };

//
// A program that carries the engine inside (built as one file: __SAGEBRUSH_ADDON_PIN__ and __SAGEBRUSH_ADDON_BYTES__,
// scripts/build-cli.mjs) loads that one only (loadCarriedAddon): its sha256 stands in the program, and nothing in the
// environment names another file or another sum.

const g = globalThis as any;

/** A descriptor as a path to load, spelt as no other was: the system's loader knows what it has loaded by its path
 * first, and would answer the same path with the file that had this descriptor's number before. */
function fdPath(fd: number, crypto: any): string {
  const spelt = Array.from(crypto.randomBytes(8) as Uint8Array, (b: number) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => ((b >> i) & 1 ? "./" : "/")).join("")).join("");
  return `/proc/self/${spelt}fd/${fd}`;
}

/** Load the addon at `path` (absolute) whose sha256 must be `sha256` (64 hex digits), or say why not. */
export function loadNativeAddon(path: string, sha256: string, p: any = g.process): NativeLoad {
  const fs = p?.getBuiltinModule?.("node:fs"), crypto = p?.getBuiltinModule?.("node:crypto");
  const os = p?.getBuiltinModule?.("node:os"), pathMod = p?.getBuiltinModule?.("node:path");
  if (!fs || !crypto || typeof p?.dlopen !== "function") return { ok: false, why: "native engines need Node" };
  if (typeof path !== "string" || !pathMod.isAbsolute(path)) return { ok: false, why: "the native engine's path is not absolute" };
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return { ok: false, why: "the native engine's expected sha256 is missing or malformed" };
  let fd = -1;
  let dir: string | null = null;
  try {
    fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return { ok: false, why: "the native engine is not a regular file" };
    // (this user's, or root's: an app installed by an administrator or MDM is root's; either way no one
    // else can write it, which the mode check below completes)
    if (typeof p.getuid === "function" && st.uid !== p.getuid() && st.uid !== 0) return { ok: false, why: "the native engine is owned by neither this user nor root" };
    // (Windows has no such bits)
    if (p.platform !== "win32" && (st.mode & 0o022) !== 0) return { ok: false, why: "the native engine is writable by others" };
    const bytes = fs.readFileSync(fd);
    if (crypto.createHash("sha256").update(bytes).digest("hex") !== sha256) return { ok: false, why: "the native engine's sha256 does not match the manifest" };
    const module = { exports: {} as any };
    if (p.platform === "linux") {
      p.dlopen(module, fdPath(fd, crypto));
    } else if (p.platform === "win32") {
      p.dlopen(module, keptEngine(() => bytes, sha256, p));
    } else {
      dir = fs.mkdtempSync(pathMod.join(os.tmpdir(), "sagebrush-native-"));
      fs.chmodSync(dir, 0o700);
      const copy = pathMod.join(dir, "sagebrush-engine.node");
      fs.writeFileSync(copy, bytes, { mode: 0o600, flag: "wx" });
      if (crypto.createHash("sha256").update(fs.readFileSync(copy)).digest("hex") !== sha256) {
        return { ok: false, why: "the native engine's private copy does not match the manifest" };
      }
      fs.chmodSync(copy, 0o500);
      p.dlopen(module, copy);
    }
    return { ok: true, addon: module.exports };
  } catch (e: any) {
    return refused(e, fd);
  } finally {
    if (fd >= 0) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    // (macOS: the private copy is mapped once dlopen returns, so it and its folder go now, loaded or not: nothing of
    //  a session is left behind in the temporary folder)
    if (dir) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
  }
}

const DAY = 86400e3;

/** Windows: the file to load the engine from. It loads a library by its path only, and deletes none that is loaded, so a
 * file made for each start would stay behind each time. One is kept for each engine, in this user's own profile (where
 * Windows lets no other user write), in a folder named by its sha256: %LOCALAPPDATA%\sagebrush\native\SHA256\sagebrush.node.
 * What is there is read and must have that sha256 at each start; anything else is replaced by this program's own bytes.
 * Those of other versions go once nobody has started them for a day. */
function keptEngine(bytesOf: () => Uint8Array, sha256: string, p: any): string {
  const fs = p.getBuiltinModule("node:fs"), crypto = p.getBuiltinModule("node:crypto");
  const os = p.getBuiltinModule("node:os"), pathMod = p.getBuiltinModule("node:path");
  const sum = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");
  const local = p.env?.LOCALAPPDATA;
  const own = pathMod.join(typeof local === "string" && pathMod.isAbsolute(local) ? local : pathMod.join(os.homedir(), "AppData", "Local"), "sagebrush");
  const all = pathMod.join(own, "native"), dir = pathMod.join(all, sha256), file = pathMod.join(dir, "sagebrush.node");
  fs.mkdirSync(dir, { recursive: true });
  // (a link or a junction would lead out of this user's profile)
  for (const d of [own, all, dir]) if (!fs.lstatSync(d).isDirectory()) throw new Error(`${d} is not a folder`);
  const whole = (f: string, h: string): boolean => {
    try {
      return fs.lstatSync(f).isFile() && sum(fs.readFileSync(f)) === h;
    } catch {
      return false;
    }
  };
  if (!whole(file, sha256)) {
    const bytes = bytesOf();
    if (sum(bytes) !== sha256) throw new Error("it isn't the one this program was built with: install Sagebrush again");
    const part = pathMod.join(dir, `${crypto.randomBytes(8).toString("hex")}.part`);
    let failed: any = null;
    try {
      fs.writeFileSync(part, bytes, { flag: "wx" });
      fs.renameSync(part, file);
    } catch (e: any) {
      // (another start may have put it there meanwhile, and loaded it)
      failed = e;
      fs.rmSync(part, { force: true });
    }
    if (!whole(file, sha256)) throw failed ?? new Error(`${file} was changed by another program`);
  }
  // (a loaded library can't be deleted; one written or started within a day may be about to be loaded)
  const now = Date.now(), old = (f: string) => { const st = fs.lstatSync(f); return st.isFile() && now - st.mtimeMs > DAY; };
  try {
    fs.utimesSync(file, now / 1000, now / 1000);
  } catch {}
  for (const name of fs.readdirSync(all)) {
    const d = pathMod.join(all, name);
    try {
      if (!/^[0-9a-f]{64}$/.test(name) || !fs.lstatSync(d).isDirectory()) continue;
      for (const f of fs.readdirSync(d)) {
        const at = pathMod.join(d, f);
        if (/^[0-9a-f]{16}\.part$/.test(f) ? old(at) : name !== sha256 && f === "sagebrush.node" && old(at) && whole(at, name)) fs.unlinkSync(at);
      }
      if (name !== sha256) fs.rmdirSync(d);
    } catch {}
  }
  return file;
}

/** Why an addon wasn't loaded, from what was thrown (its own path said as "it"). */
function refused(e: any, fd: number): { ok: false; why: string; forbidden?: boolean } {
  // (native code forbidden here: Node's --permission without --allow-addons, Deno's without --allow-ffi)
  if (e?.code === "ERR_DLOPEN_DISABLED" || e?.name === "NotCapable" || e?.name === "PermissionDenied") return { ok: false, why: "native code may not be loaded here", forbidden: true };
  // (dlopen's own words, one line of them: a library or a symbol version this system hasn't)
  const said = e?.code === "ERR_DLOPEN_FAILED" ? String(e.message).split("\n")[0].replace(/\/proc\/self\/[.\/]*fd\/\d+/g, "it").slice(0, 200) : (e?.code ?? e?.message ?? e);
  return { ok: false, why: `the native engine could not be loaded (${said})` };
}

/** The platform's name of this process's addon: linux-x64-gnu, linux-arm64-gnu, darwin-arm64, darwin-x64, win32-x64. */
export const addonPlatform = (p: any = g.process): string => `${p?.platform}-${p?.arch}${p?.platform === "linux" ? "-gnu" : ""}`;

/** Load the addon this program carries, or say why not. Its bytes go into a new file, in a new folder only this user can
 * use; they are read back, checked against the program's own sha256 and loaded through the one descriptor that wrote them
 * (macOS: by that file's path, no one else's folder), and the file is gone once it is loaded. A folder whose file system
 * runs no code (a /tmp mounted noexec) is passed over for the next. */
export function loadCarriedAddon(pin: any, bytesOf: () => Uint8Array, p: any = g.process): NativeLoad {
  const fs = p?.getBuiltinModule?.("node:fs"), crypto = p?.getBuiltinModule?.("node:crypto");
  const os = p?.getBuiltinModule?.("node:os"), pathMod = p?.getBuiltinModule?.("node:path");
  if (!fs || !crypto || typeof p?.dlopen !== "function") return { ok: false, why: "this program can't load native code" };
  const here = addonPlatform(p), want = pin && typeof pin === "object" && Object.hasOwn(pin, here) ? pin[here] : null;
  if (!want || !/^[0-9a-f]{64}$/.test(String(want.sha256))) return { ok: false, why: `this program has no native engine for ${here}` };
  const sum = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");
  if (p.platform === "win32") {
    try {
      const module = { exports: {} as any };
      p.dlopen(module, keptEngine(bytesOf, want.sha256, p));
      return { ok: true, addon: module.exports };
    } catch (e: any) {
      return refused(e, -1);
    }
  }
  let last: NativeLoad = { ok: false, why: "there is no folder to load it from" };
  for (const base of [() => os.tmpdir(), () => pathMod.join(os.homedir(), ".cache", "sagebrush")]) {
    let fd = -1, dir: string | null = null;
    try {
      const at = base();
      fs.mkdirSync(at, { recursive: true, mode: 0o700 });
      dir = fs.mkdtempSync(pathMod.join(at, "sagebrush-native-"));
      fs.chmodSync(dir, 0o700);
      const file = pathMod.join(dir, "sagebrush.node");
      fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o500);
      const bytes = bytesOf();
      for (let n = 0; n < bytes.length; ) n += fs.writeSync(fd, bytes, n, bytes.length - n, n);
      const back = new Uint8Array(fs.fstatSync(fd).size);
      for (let n = 0; n < back.length; ) {
        const got = fs.readSync(fd, back, n, back.length - n, n);
        if (got === 0) break;
        n += got;
      }
      if (sum(back) !== want.sha256) return { ok: false, why: "the native engine in this program isn't the one it was built with: install Sagebrush again" };
      const module = { exports: {} as any };
      // (Windows loads no file that is open for writing)
      if (p.platform === "win32") {
        fs.closeSync(fd);
        fd = -1;
      }
      p.dlopen(module, p.platform === "linux" ? fdPath(fd, crypto) : file);
      return { ok: true, addon: module.exports };
    } catch (e: any) {
      last = refused(e, fd);
      if (last.forbidden) return last;
    } finally {
      if (fd >= 0) {
        try {
          fs.closeSync(fd);
        } catch {}
      }
      if (dir) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {}
      }
    }
  }
  return last;
}
