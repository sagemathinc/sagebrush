// The release dev has, made ready for stable: the same files, byte for byte, with an UNSIGNED stable manifest that names
// them. The release workflow's promote job, in place of a build (plain Node, nothing installed, no secret):
//   node host/release/promote.mjs --version 0.1.N --base URL [--valid-days 45] --out DIR
// URL is the folder holding the channels (https://get.sagebrush.space/host). VERSION must be the one URL/dev publishes
// now: only a version that people on dev have, and that they were told is the current one, goes on.
// - From URL/dev, checked as a host checks it (publish.mjs devRelease, which the publisher runs again): the key statement,
//   if there is one (by the recovery key), the manifest's signature, its channel and its date, that its programs follow the
//   channel their install names, and that install.sh is signed and the one this manifest names; then every executable's
//   size and sha256 against that manifest.
// - VERSION must be newer than the one stable has (manifest.ts checkNewer: only a 404 counts as none).
// - DIR gets the four executables, install.sh as dev has it, and manifest.json: channel stable, a new validity, dev's
//   version, commit, names, sizes and sha256s. The signing and publishing jobs then go on as for a build; publish.mjs compares
//   it all with dev's folder once more before its first write. Refused, DIR isn't made (or stays empty).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { PRODUCTION } from "../src/release/key.ts";
import { VERSION_RE, readCapped } from "../src/release/upgrade.ts";
import { checkNewer, unsignedManifest } from "./manifest.ts";
import { PLATFORMS, devRelease, keysIn } from "./publish.mjs";

export async function promote({ version, base, validDays = 45, out, keys = PRODUCTION, now = Date.now(), fetcher = fetch, log = console.log }) {
  if (!VERSION_RE.test(version) || version.includes("-")) throw new Error(`not a release version: ${version}`);
  if (!Number.isInteger(validDays) || validDays < 1 || validDays > 400) throw new Error("--valid-days: 1 to 400");
  const root = base.replace(/\/+$/, ""), dev = `${root}/dev`, stable = `${root}/stable`;
  /** An object of dev's folder: its bytes, at most `max` of them, or null for a 404. */
  const get = async (name, max) => {
    let res;
    try { res = await fetcher(`${dev}/${name}`, { signal: AbortSignal.timeout(600_000), redirect: "error" }); }
    catch (e) { throw new Error(`couldn't download ${dev}/${name}: ${e?.message ?? e}`); }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`couldn't download ${dev}/${name}: HTTP ${res.status}`);
    return Buffer.from(await readCapped(res, max));
  };

  // (into a folder with nothing else in it: all of it goes on to be signed)
  if (existsSync(out) && readdirSync(out).length) throw new Error(`${out} isn't empty`);
  const { manifest: m, script, commit } = await devRelease(get, { version, keys, now });
  const k = keysIn(script);
  if (k?.active !== keys.active || k?.recovery !== keys.recovery) throw new Error("dev's install.sh doesn't have this commit's release keys");
  const have = await checkNewer(version, stable, "stable", fetcher);

  // the files, in a folder beside `out` that takes its name once everything in it is right
  mkdirSync(dirname(resolve(out)), { recursive: true });
  const part = mkdtempSync(`${resolve(out)}.part-`);
  try {
    const files = {};
    for (const p of PLATFORMS) {
      const e = m.files[p], b = await get(e.name, e.size);
      if (!b) throw new Error(`${dev} has no ${e.name}`);
      if (b.length !== e.size || createHash("sha256").update(b).digest("hex") !== e.sha256) throw new Error(`${dev}/${e.name} isn't the one dev's manifest names (sha256 or size)`);
      writeFileSync(files[p] = join(part, e.name), b, { mode: 0o755 });
      log(`${e.name}: ${e.sha256}`);
    }
    writeFileSync(join(part, "install.sh"), script);
    const made = unsignedManifest({ version, channel: "stable", validDays, files, script, commit, now });
    if (!isDeepStrictEqual(made.files, m.files)) throw new Error("what was written isn't what dev's manifest names");
    writeFileSync(join(part, "manifest.json"), JSON.stringify(made, null, 1) + "\n");
    if (existsSync(out)) rmdirSync(out);
    renameSync(part, out);
    log(`${version}, as dev has it since ${m.created}, for stable (which has ${have ?? "nothing yet"}), valid until ${made.valid_until}, unsigned`);
    return made;
  } catch (e) {
    rmSync(part, { recursive: true, force: true });
    throw e;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { values: o } = parseArgs({ options: { version: { type: "string" }, base: { type: "string" }, "valid-days": { type: "string", default: "45" }, out: { type: "string" } } });
    if (!o.version || o.base === undefined || !o.out) throw new Error("usage: node host/release/promote.mjs --version 0.1.N --base URL [--valid-days 45] --out DIR");
    if (!/^https:\/\/\S+$/.test(o.base)) throw new Error(`--base: an https:// folder, the one with the channels (the repository variable HOST_RELEASE_BASE), not ${JSON.stringify(o.base)}`);
    await promote({ version: o.version, base: o.base, validDays: Number(o["valid-days"]), out: o.out });
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
