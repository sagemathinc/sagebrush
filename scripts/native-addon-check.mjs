#!/usr/bin/env node
// Checks one built native addon on the kind of machine it's for (.github/workflows/native-addons.yml):
//
//   node scripts/native-addon-check.mjs PLATFORM DIR
//
// DIR/PLATFORM/sagebrush.node has the sha256 that DIR/SHA256SUMS.PLATFORM names; it asks for no newer system than FLOOR
// and for no library that such a system doesn't have (on Windows: only Windows' own); on a Mac its signature is whole; and it loads, through the
// runtime's own loader (src/runtime/native-load.ts), and factors a number.  The file is only read.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The oldest system each platform's addon runs on: engine/node/build.sh builds for it. */
export const FLOOR = Object.freeze({ linux: "2.17", darwin: "13.0" });
export const PLATFORMS = Object.freeze({
  "linux-x64-gnu": ["linux", "x64"],
  "linux-arm64-gnu": ["linux", "arm64"],
  "darwin-arm64": ["darwin", "arm64"],
  "darwin-x64": ["darwin", "x64"],
  "win32-x64": ["win32", "x64"],
});
// (what every glibc system has beside glibc's own parts: nothing)
const GLIBC_PARTS = /^(lib(c|m|dl|rt|pthread|util)\.so\.\d+|ld-linux-(x86-64|aarch64)\.so\.\d+)$/;
const N = "147573952589676412927"; // 2^67 - 1
const FACTORS = [["193707721", 1], ["761838257287", 1]];

/** Whether the version `a` is newer than `b`, number by number: 2.9 is older than 2.17. */
export function newer(a, b) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** What's wrong with an ELF addon's needs, from `objdump -p`: a list, empty when nothing is. */
export function elfProblems(text, floor = FLOOR.linux) {
  const bad = [];
  const libs = [...text.matchAll(/^\s*NEEDED\s+(\S+)/gm)].map((m) => m[1]);
  // (the version references: "    0x09691a75 0x00 02 GLIBC_2.2.5")
  const versions = [...text.matchAll(/^\s*0x[0-9a-f]+\s+0x[0-9a-f]+\s+\d+\s+(\S+)/gm)].map((m) => m[1]);
  if (!libs.length || !versions.some((v) => v.startsWith("GLIBC_"))) return ["objdump -p names no library or no glibc version"];
  for (const l of libs) if (!GLIBC_PARTS.test(l)) bad.push(`it needs the library ${l}`);
  for (const v of new Set(versions)) {
    const m = /^GLIBC_(\d+(?:\.\d+)+)$/.exec(v);
    if (!m) bad.push(`it needs the symbol version ${v}`);
    else if (newer(m[1], floor)) bad.push(`it needs glibc ${m[1]}, newer than ${floor}`);
  }
  return bad;
}

/** The same for a Mach-O addon, from `otool -l`. */
export function machoProblems(text, floor = FLOOR.darwin) {
  const bad = [];
  let oldest = null, libs = 0;
  for (const c of text.split(/^Load command \d+$/m).slice(1)) {
    const cmd = /^\s*cmd (\S+)/m.exec(c)?.[1];
    if (cmd === "LC_BUILD_VERSION") oldest = /^\s*minos (\S+)/m.exec(c)?.[1] ?? null;
    else if (cmd === "LC_VERSION_MIN_MACOSX") oldest = /^\s*version (\S+)/m.exec(c)?.[1] ?? null;
    else if (/^LC_(LOAD|LOAD_WEAK|REEXPORT|LAZY_LOAD|LOAD_UPWARD)_DYLIB$/.test(cmd ?? "")) {
      const lib = /^\s*name (.+) \(offset \d+\)$/m.exec(c)?.[1] ?? "(no name)";
      libs++;
      if (!/^\/(usr\/lib|System\/Library)\//.test(lib)) bad.push(`it needs the library ${lib}`);
    }
  }
  if (!oldest || !/^\d+(\.\d+)*$/.test(oldest) || !libs) return ["otool -l names no library or no oldest macOS"];
  if (newer(oldest, floor)) bad.push(`it needs macOS ${oldest}, newer than ${floor}`);
  return bad;
}

// (part of every Windows 10 and later; not the C runtime, vcruntime140.dll, which comes with other programs)
const WINDOWS_PARTS = /^(kernel32|ntdll|advapi32|bcrypt|bcryptprimitives|userenv|ws2_32|psapi|ole32|shell32|ucrtbase|api-ms-win-(core|crt)-[a-z0-9-]+)\.dll$/i;

/** The libraries a 64-bit Windows library asks for, also the ones it loads late, from its own tables. */
export function peLibraries(b) {
  const pe = b.length > 0x40 && b.readUInt16LE(0) === 0x5a4d ? b.readUInt32LE(0x3c) : -1;
  if (pe < 0 || b.readUInt32LE(pe) !== 0x4550 || b.readUInt16LE(pe + 4) !== 0x8664 || b.readUInt16LE(pe + 24) !== 0x20b) throw new Error("it isn't a 64-bit Windows library");
  const opt = pe + 24, count = b.readUInt32LE(opt + 108), sections = opt + b.readUInt16LE(pe + 20);
  const at = (rva) => {
    for (let i = 0, s = sections; i < b.readUInt16LE(pe + 6); i++, s += 40) {
      const start = b.readUInt32LE(s + 12), size = b.readUInt32LE(s + 16);
      if (rva >= start && rva < start + size) return rva - start + b.readUInt32LE(s + 20);
    }
    throw new Error(`its tables point outside it (${rva})`);
  };
  const names = [];
  // (the import table, entries of 20 bytes with the name at 12; the late one, of 32 with the name at 4)
  for (const [table, size, name] of [[1, 20, 12], [13, 32, 4]]) {
    const rva = table < count ? b.readUInt32LE(opt + 112 + 8 * table) : 0;
    if (!rva) continue;
    for (let e = at(rva); b.readUInt32LE(e + name); e += size) {
      const n = at(b.readUInt32LE(e + name));
      names.push(b.toString("latin1", n, b.indexOf(0, n)));
    }
  }
  return names;
}

/** What's wrong with a Windows addon's needs: a list, empty when nothing is. */
export function peProblems(bytes) {
  const libs = peLibraries(bytes);
  if (!libs.length) return ["it names no library"];
  return libs.filter((l) => !WINDOWS_PARTS.test(l)).map((l) => `it needs the library ${l}`);
}

/** The sha256 a SHA256SUMS text has for `file`: exactly one line names it. */
export function sumOf(text, file) {
  const lines = text.split("\n").filter(Boolean).map((l) => /^([0-9a-f]{64}) [ *](.+)$/.exec(l));
  const mine = lines.filter((m) => m?.[2] === file);
  if (lines.includes(null) || mine.length !== 1) throw new Error(`the sums don't name ${file} exactly once`);
  return mine[0][1];
}

/** src/runtime/native-load.ts itself, its types taken out: it imports nothing, and Node reads a .ts file here as CommonJS. */
export function loader() {
  const js = nodeModule.stripTypeScriptTypes(readFileSync(new URL("../src/runtime/native-load.ts", import.meta.url), "utf8"));
  return import(`data:text/javascript,${encodeURIComponent(js)}`);
}

async function main(platform, dir) {
  const [os, cpu] = PLATFORMS[platform] ?? [];
  if (!os || !dir) throw new Error(`native-addon-check.mjs PLATFORM DIR, PLATFORM one of ${Object.keys(PLATFORMS).join(", ")}`);
  if (process.platform !== os || process.arch !== cpu) throw new Error(`the ${platform} addon can't start here, on ${process.platform} ${process.arch}`);
  const name = `${platform}/sagebrush.node`, file = resolve(dir, name);
  const sha256 = sumOf(readFileSync(join(dir, `SHA256SUMS.${platform}`), "utf8"), name);
  const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  const bad = os === "win32" ? peProblems(readFileSync(file)) : os === "linux" ? elfProblems(run("objdump", "-p", file)) : machoProblems(run("otool", "-l", file));
  if (bad.length) throw new Error(`the ${platform} addon: ${bad.join("; ")}`);
  if (os === "darwin") run("codesign", "--verify", "--strict", file);
  const { loadNativeAddon } = await loader();
  const got = loadNativeAddon(file, sha256);
  if (!got.ok) throw new Error(`the ${platform} addon: ${got.why}`);
  // (the control words of engine/node/test/abi.test.mjs: the version, then no Stop asked for)
  const words = new Uint32Array(new SharedArrayBuffer(16), 0, 4);
  words[0] = 1;
  words[1] = words[2] = 0xffffffff;
  got.addon.init(words, 1);
  const answer = got.addon.engineCall(JSON.stringify({ fn: "factor_integer", n: N }));
  if (JSON.stringify(JSON.parse(answer).ok) !== JSON.stringify(FACTORS)) throw new Error(`the ${platform} addon: the factors of ${N} came out as ${answer}`);
  console.log(`${platform}: ${sha256}, needs ${os === "win32" ? "nothing but Windows" : `${os === "linux" ? "glibc" : "macOS"} ${FLOOR[os]} at most`}, loads, and ${N} = ${FACTORS.map(([p]) => p).join(" * ")}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main(...process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
