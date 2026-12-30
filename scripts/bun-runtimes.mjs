#!/usr/bin/env node
// The Bun that makes our one-file programs, and the Bun that each program carries, by the sha256 of their files.
// `bun build --compile --target=...` fetches another platform's Bun by itself and checks it against nothing of ours, so
// scripts/build-cli.mjs --bun fetches it here instead: its sum is checked before any byte of it is used.
//   node scripts/bun-runtimes.mjs           checks the `bun` on the PATH (without starting it)
// The sums: npm's files @oven/bun-<target> of this version, and the executable in each. For a new Bun, change VERSION
// and take them from its own release (SHASUMS256.txt beside it on GitHub names the .zip files; the same executables).
import { createHash } from "node:crypto";
import { accessSync, constants, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

export const VERSION = "1.4.4";
/** target: [npm's file, its executable] */
export const RUNTIMES = {
  "bun-linux-x64-baseline": ["2ce69fadd00b741513c52adb8aad3fbee93170d0abaa3b6d04df47ca8659bd40", "10702245766b225e70bbf6235fd6b47214fd94b4760d00ffaed8ab0df57ac235"],
  "bun-linux-aarch64": ["ab95e7e692a53d25a1baa98ee395a17f5f264aedfb3cb15811432d54142f70eb", "354c2b049c716aca07b2e5cddb887928ac58950675d1258bb6312083917793b6"],
  "bun-darwin-x64-baseline": ["1f4b4d1fa9e3b1dcb7890e4594703c7d5fac54c950964d89a2770760bc2cacbd", "c35307c7d45d65c5a385a58c4a6cb0bb9499e4e626abdee207c177a77ba666ab"],
  "bun-darwin-aarch64": ["be5f17d636d699b2eaa2c1a8ac802c87f0815ccb5fe26cbe63d2395354ae5d0d", "0a2237cdcfa0d16ef501d9acca9f0026309ef348bea7393a64e8d1e3609565cc"],
  "bun-windows-x64-baseline": ["ad1576a7c9a524b1dc377608c0bc16529c3f121f59c21aba981c019a528ff4fc", "cb1d8e6564e655e49d30cead359750a1cbbd12f42651caa4b62244d7bd93c244"],
};
const sum = (b) => createHash("sha256").update(b).digest("hex");

/** The `bun` that a command here would start, if it is one of the executables above; else an error. */
export function checkBun(path = process.env.PATH ?? "") {
  for (const d of path.split(delimiter)) {
    const f = join(d || ".", process.platform === "win32" ? "bun.exe" : "bun");
    try { accessSync(f, constants.X_OK); } catch { continue; }
    const at = realpathSync(f), got = sum(readFileSync(at));
    if (Object.values(RUNTIMES).some(([, exe]) => exe === got)) return at;
    throw new Error(`${at} isn't Bun ${VERSION} as released (its sha256 is ${got}; scripts/bun-runtimes.mjs has the sums)`);
  }
  throw new Error("there is no bun on the PATH");
}

/** The one regular file of a .tgz whose name ends in /bin/bun or /bin/bun.exe. */
export function executableIn(tgz) {
  const tar = gunzipSync(tgz), text = (at, n) => tar.toString("latin1", at, at + n).replace(/\0.*$/s, "");
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0; ) {
    const size = parseInt(text(at + 124, 12), 8), kind = text(at + 156, 1);
    if (/^package\/bin\/bun(\.exe)?$/.test(text(at, 100)) && (kind === "0" || kind === "")) return tar.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error("no bun in it");
}

/** `target`'s Bun, fetched and checked, as a file in a new folder of ours: { file, remove }. */
export async function runtime(target, get = fetchFile) {
  target = target.replace(/-arm64$/, "-aarch64"); // (bun's word for a target, and npm's name of its file)
  if (!Object.hasOwn(RUNTIMES, target)) throw new Error(`no sums for ${target} (scripts/bun-runtimes.mjs)`);
  const [packed, exe] = RUNTIMES[target], url = `https://registry.npmjs.org/@oven/${target}/-/${target}-${VERSION}.tgz`;
  const tgz = await get(url);
  if (sum(tgz) !== packed) throw new Error(`${url} isn't the file whose sha256 is ${packed}: its is ${sum(tgz)}`);
  const bun = executableIn(tgz);
  if (sum(bun) !== exe) throw new Error(`the Bun in ${url} isn't the one whose sha256 is ${exe}: its is ${sum(bun)}`);
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-bun-runtime-")), file = join(dir, "bun");
  writeFileSync(file, bun, { mode: 0o700, flag: "wx" });
  return { file, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

async function fetchFile(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    console.log(`Bun ${VERSION}, as released: ${checkBun()}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
