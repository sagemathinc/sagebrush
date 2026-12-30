// UNREVIEWED (tech debt, tracked in #3404) until its SEC lane: the npm launcher's choice of the native engine (#7,
// design N1; #2312 is the engine side). `npx sagebrush` runs native wherever its platform's addon is installed and
// the system qualifies, and is an error that says what is needed otherwise; it never loads anything itself, it only tells the runtime's
// verified loader (src/runtime/native-load.ts) which file and which sha256:
//
//   - the platform's addon is an optional dependency, @sagemathinc/sagebrush-native-<platform> (linux-x64-gnu, linux-arm64-gnu,
//     darwin-arm64, darwin-x64, win32-x64), holding sagebrush.node; npm installs only the one whose os, cpu and libc match;
//   - its sha256 comes from native-pins.json, written into the sagebrush package when it is built for release, never
//     from the platform package: the pin travels with the code that trusts it;
//   - Linux needs glibc at or above the pin's floor (2.17 for the zigbuild addons): read from process.report, so a
//     musl or too-old system is told what it needs, in words, not by a dlopen error;
//   - an addon npm installed group-writable (a umask of 0002 gives 0664), which the loader refuses, is made
//     0644 first when it is this user's file: permissions are only ever removed, and the loader checks it again;
//   - set: SAGEBRUSH_ADDON (the absolute path) and SAGEBRUSH_ADDON_SHA256; or SAGEBRUSH_NATIVE_WHY (what the
//     runtime's error says, and sagebrush.engine_info(), with the backend "none");
//   - nothing is decided when SAGEBRUSH_ENGINE=wasm, or when the host already set SAGEBRUSH_ADDON (an app or an
//     agent host that ships its own addon).
"use strict";

const PLATFORMS = Object.freeze({
  "linux-x64": "linux-x64-gnu",
  "linux-arm64": "linux-arm64-gnu",
  "darwin-arm64": "darwin-arm64",
  "darwin-x64": "darwin-x64",
  "win32-x64": "win32-x64",
});

/** "2.17" -> [2, 17]; anything else -> null. */
function version(s) {
  const m = /^(\d+)\.(\d+)/.exec(String(s ?? ""));
  return m ? [Number(m[1]), Number(m[2])] : null;
}
const atLeast = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]);

/**
 * What the launcher should set: {env: {...}} with either SAGEBRUSH_ADDON + SAGEBRUSH_ADDON_SHA256 or
 * SAGEBRUSH_NATIVE_WHY, or {env: {}} when nothing is to be decided. `io` is for tests: { platform, arch, env,
 * glibc() -> string|null (null: not glibc), pins() -> object|null, resolve(name) -> absolute dir|null,
 * tighten(file) -> null, or why the loader would refuse its mode }.
 */
function nativeChoice(io) {
  const env = io.env;
  if (env.SAGEBRUSH_ENGINE === "wasm" || env.SAGEBRUSH_ADDON) return { env: {} };
  const why = (s) => ({ env: { SAGEBRUSH_NATIVE_WHY: s.slice(0, 120) } });
  const plat = PLATFORMS[`${io.platform}-${io.arch}`];
  if (!plat) return why(`there is none for ${io.platform}-${io.arch} yet`);
  const pins = io.pins();
  const pin = pins && typeof pins === "object" ? pins[plat] : null;
  if (!pin || !/^[0-9a-f]{64}$/.test(String(pin.sha256 ?? ""))) return why(`this sagebrush has no native pin for ${plat}`);
  if (io.platform === "linux") {
    const have = io.glibc();
    if (have === null) return why("it needs a Linux with glibc 2.17 or newer, and this one has another C library (musl?)");
    const need = version(pin.glibc) ?? [2, 17];
    const got = version(have);
    if (!got || !atLeast(got, need)) return why(`it needs glibc ${need.join(".")} or newer, and this system has ${have}`);
  }
  const dir = io.resolve(`@sagemathinc/sagebrush-native-${plat}`);
  if (!dir) return why(`@sagemathinc/sagebrush-native-${plat} is not installed`);
  const file = require("node:path").join(dir, "sagebrush.node");
  const bad = io.tighten(file);
  if (bad) return why(bad);
  return { env: { SAGEBRUSH_ADDON: file, SAGEBRUSH_ADDON_SHA256: pin.sha256 } };
}

/** The real io: this process, process.report's glibc, native-pins.json beside the launcher's package, and the
 * platform package's directory as Node would resolve it from here. `fs` is for tests (a seam between check and
 * change). */
function realIo(fs = require("node:fs")) {
  const path = require("node:path");
  return {
    platform: process.platform,
    arch: process.arch,
    env: process.env,
    glibc() {
      try { return process.report?.getReport?.()?.header?.glibcVersionRuntime ?? null; } catch { return null; }
    },
    pins() {
      try { return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "native-pins.json"), "utf8")); } catch { return null; }
    },
    tighten(file) {
      // (Windows has no such bits)
      if (process.platform === "win32") return null;
      // (one no-follow, non-blocking fd: the inode checked is the inode changed, so a symlink swapped in can't be;
      //  group- or other-writable, as the loader refuses it: this user's file loses only those two bits, anyone
      //  else's is left alone and said)
      let fd = -1;
      try {
        fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
        const st = fs.fstatSync(fd);
        if (!st.isFile() || (st.mode & 0o022) === 0) return null;
        if (typeof process.getuid !== "function" || st.uid !== process.getuid()) return "the native engine is writable by others (not this user's file)";
        fs.fchmodSync(fd, st.mode & ~0o022 & 0o7777);
        return null;
      } catch (e) {
        return `the native engine's mode could not be checked (${e?.code ?? e})`;
      } finally {
        if (fd >= 0) try { fs.closeSync(fd); } catch {}
      }
    },
    resolve(name) {
      try { return path.dirname(require.resolve(`${name}/package.json`, { paths: [path.join(__dirname, "..")] })); } catch { return null; }
    },
  };
}

module.exports = { nativeChoice, realIo, PLATFORMS };
