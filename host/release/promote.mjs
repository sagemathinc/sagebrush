// The release dev has, made ready for stable: the same files, byte for byte, with an UNSIGNED stable manifest that names
// them. The release workflow's promote job, in place of a build (plain Node, nothing installed, no secret):
//   node host/release/promote.mjs --version 0.1.N --base URL [--valid-days 45] --out DIR
// URL is the folder holding the channels (https://get.sagebrush.space/host). VERSION must be the one URL/dev publishes
// now: only a version that people on dev have, and that they were told is the current one, goes on.
// - From URL/dev, checked as a host checks it: the key statement, if there is one (by the recovery key), the manifest's
//   signature, its channel and its date; then every executable's size and sha256 against that manifest, and install.sh's
//   signature.
// - VERSION must be newer than the one stable has (manifest.ts checkNewer: only a 404 counts as none).
// - DIR gets the four executables, install.sh as dev has it, and manifest.json: channel stable, a new validity, dev's
//   version, names, sizes and sha256s. The signing and publishing jobs then go on as for a build; publish.mjs compares
//   it all with dev's folder once more before its first write.
import { createHash, verify } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { PRODUCTION } from "../src/release/key.ts";
import { MANIFEST_MAX, SIG_MAX, VERSION_RE, publicKeyOf, readCapped, verifyKeyStatement, verifyManifest } from "../src/release/upgrade.ts";
import { checkNewer, unsignedManifest } from "./manifest.ts";
import { PLATFORMS, exeName, notForStable } from "./publish.mjs";

const SCRIPT_MAX = 256 << 10;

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
  const need = async (name, max) => (await get(name, max)) ?? (() => { throw new Error(`${dev} has no ${name}`); })();

  // the keys dev's hosts accept now, and the manifest they read
  let accepted = [keys.active];
  const ks = await get("keys.json", MANIFEST_MAX);
  if (ks) {
    const v = verifyKeyStatement(ks, (await need("keys.sig", SIG_MAX)).toString("utf8"), keys.recovery);
    if (!v.ok) throw new Error(`${dev}: ${v.why}`);
    accepted = v.statement.active;
  }
  const bytes = await need("manifest.json", MANIFEST_MAX), sig = (await need("manifest.sig", SIG_MAX)).toString("utf8");
  const v = verifyManifest(bytes, sig, accepted, "0.0.0", { channel: "dev", now });
  if (!v.ok) throw new Error(`${dev}: ${v.why}`);
  const m = v.manifest;
  if (m.version !== version) throw new Error(`${dev} publishes ${m.version}, not ${version}: only the version dev has now can go to stable`);
  if (!isDeepStrictEqual(Object.keys(m.files).sort(), PLATFORMS)) throw new Error(`dev's manifest's platforms aren't ${PLATFORMS.join(", ")}`);
  for (const p of PLATFORMS) if (m.files[p].name !== exeName(version, p)) throw new Error(`dev's manifest's ${p} is ${m.files[p].name}, not ${exeName(version, p)}`);
  const have = await checkNewer(version, stable, "stable", fetcher);

  const script = await need("install.sh", SCRIPT_MAX), no = notForStable(script, keys);
  if (no) throw new Error(`${dev}: ${no}`);
  const ssig = Buffer.from((await need("install.sh.sig", SIG_MAX)).toString("utf8").trim(), "base64");
  if (!accepted.some((k) => verify(null, script, publicKeyOf(k), ssig))) throw new Error(`${dev}: install.sh's signature doesn't match an accepted release key`);

  // the files (into a folder with nothing else in it: all of it goes on to be signed)
  mkdirSync(out, { recursive: true });
  if (readdirSync(out).length) throw new Error(`${out} isn't empty`);
  const files = {};
  for (const p of PLATFORMS) {
    const e = m.files[p], b = await need(e.name, e.size);
    if (b.length !== e.size || createHash("sha256").update(b).digest("hex") !== e.sha256) throw new Error(`${dev}/${e.name} isn't the one dev's manifest names (sha256 or size)`);
    writeFileSync(files[p] = join(out, e.name), b, { mode: 0o755 });
    log(`${e.name}: ${e.sha256}`);
  }
  writeFileSync(join(out, "install.sh"), script);
  const made = unsignedManifest({ version, channel: "stable", validDays, files, now });
  if (!isDeepStrictEqual(made.files, m.files)) throw new Error("what was written isn't what dev's manifest names");
  writeFileSync(join(out, "manifest.json"), JSON.stringify(made, null, 1) + "\n");
  log(`${version}, as dev has it since ${m.created}, for stable (which has ${have ?? "nothing yet"}), valid until ${made.valid_until}, unsigned`);
  return made;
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
