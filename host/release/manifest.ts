// The release's manifest, UNSIGNED: written by the release workflow's build job, beside the executables it lists, and
// signed by its separate signing job (sign.sh, with OpenSSL; no Bun or npm code runs next to the key):
//   bun host/release/manifest.ts --version 0.1.N --channel dev|stable [--valid-days 45] --published URL --out DIR
//        [--commit SHA] PLATFORM=FILE...
// (The workflow builds for dev alone; stable's manifest is made by promote.mjs, from the release dev has.)
// --published is the channel's release folder: the version published there must be older than this one. Only "nothing
// published yet" (404) counts as none: any other answer that doesn't say which version is published (an HTTP error,
// a manifest that isn't one, another channel's) refuses, so a release is never made over one it can't see.
// {format, channel, version, created, valid_until, channel_by_install, install_sh, commit, files: {platform: {name, sha256,
// size}}}; each FILE is published under its own name. channel_by_install: these programs follow the channel their install
// names (a release without it can't go to stable: its programs know dev alone). install_sh: the sha256 of the release's
// install.sh, DIR/install.sh, so that which install.sh belongs to a release is signed too. commit: the commit of master
// it was built from, so that a later release from an older one is noticed (commit.mjs). A manifest is valid for
// --valid-days (default 45, at most 400): releases are re-signed before then (sign.sh --renew), so a host notices a
// replayed or frozen one when it expires.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { CHANNELS } from "../src/release/key.ts";
import { FORMAT, VERSION_RE, compareVersions, type Manifest } from "../src/release/upgrade.ts";
import { releaseProgram } from "./own-bun.ts";

/** The version published in the channel's release folder `url`: null if nothing is (a 404); throws if that can't be
 *  established. Its signature isn't checked here (the build has no key): this is only about ordering. */
export async function publishedVersion(url: string, channel: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  let res: Response;
  try { res = await fetcher(`${url.replace(/\/+$/, "")}/manifest.json`, { signal: AbortSignal.timeout(30_000), redirect: "follow" }); }
  catch (e: any) { throw new Error(`can't tell which version is published in ${url}: ${e?.message ?? e}`); }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`can't tell which version is published in ${url}: HTTP ${res.status}`);
  let m: any;
  try { m = JSON.parse(await res.text()); } catch { throw new Error(`can't tell which version is published in ${url}: its manifest.json isn't JSON`); }
  if (!m || m.format !== FORMAT || typeof m.version !== "string" || !VERSION_RE.test(m.version)) throw new Error(`can't tell which version is published in ${url}: its manifest.json isn't a release manifest`);
  if (m.channel !== channel) throw new Error(`${url} publishes the ${m.channel} channel, not ${channel}`);
  return m.version;
}
/** Refuses unless `version` is newer than what's published (or nothing is). */
export async function checkNewer(version: string, url: string, channel: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const have = await publishedVersion(url, channel, fetcher);
  if (have && !(compareVersions(version, have) > 0)) throw new Error(`${version} isn't newer than ${have}, published in ${url}`);
  return have;
}

export const isoSeconds = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
export function unsignedManifest(o: { version: string; channel: string; validDays: number; files: Record<string, string>; script?: Uint8Array; commit?: string; now?: number }): Manifest {
  if (!VERSION_RE.test(o.version) || o.version.includes("-")) throw new Error(`not a release version: ${o.version}`);
  if (!(CHANNELS as readonly string[]).includes(o.channel)) throw new Error(`--channel: ${CHANNELS.join(" or ")}`);
  if (!Number.isInteger(o.validDays) || o.validDays < 1 || o.validDays > 400) throw new Error("--valid-days: 1 to 400");
  if (o.commit !== undefined && !/^[0-9a-f]{40}$/.test(o.commit)) throw new Error(`--commit: 40 characters of 0-9 and a-f, not ${JSON.stringify(o.commit)}`);
  const now = o.now ?? Date.now(), files: Manifest["files"] = {};
  for (const [plat, file] of Object.entries(o.files)) {
    if (!/^[a-z0-9]{1,20}-[a-z0-9]{1,20}$/.test(plat)) throw new Error(`not a platform: ${plat}`);
    if (!existsSync(file)) throw new Error(`no ${file}`);
    const bytes = readFileSync(file);
    files[plat] = { name: basename(file), sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
  }
  if (!Object.keys(files).length) throw new Error("no PLATFORM=FILE given");
  return { format: FORMAT, channel: o.channel as Manifest["channel"], version: o.version, created: isoSeconds(now), valid_until: isoSeconds(now + o.validDays * 86_400_000), channel_by_install: true, ...(o.script ? { install_sh: createHash("sha256").update(o.script).digest("hex") } : {}), ...(o.commit ? { commit: o.commit } : {}), files };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const die = (s: string): never => { console.error(`release manifest: ${s}`); process.exit(1); };
  const joined = argv.find((a) => /^--[\w-]+=/.test(a));
  if (joined) die(`${joined}: the value goes after a space`);
  const out = arg("--out") ?? die("--out DIR");
  const published = arg("--published") ?? die("--published URL (the channel's release folder: this version must be newer than what's there)");
  const files = Object.fromEntries(argv.filter((a, i) => a.includes("=") && !a.startsWith("--") && !["--version", "--out", "--channel", "--valid-days", "--published", "--commit"].includes(argv[i - 1])).map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]));
  try { const have = await checkNewer(arg("--version") ?? "", published, arg("--channel") ?? ""); console.log(have ? `published: ${have}` : "nothing published yet in this channel"); }
  catch (e: any) { die(e.message); }
  if (!existsSync(join(out, "install.sh"))) die(`no ${join(out, "install.sh")} (release/install-sh.ts makes it)`);
  // (none made with somebody's own Bun)
  try { for (const f of Object.values(files)) if (existsSync(f)) releaseProgram(basename(f), readFileSync(f)); } catch (e: any) { die(e.message); }
  let m: Manifest;
  try { m = unsignedManifest({ version: arg("--version") ?? die("--version 0.1.N"), channel: arg("--channel") ?? die("--channel dev|stable"), validDays: Number(arg("--valid-days") ?? 45), files, commit: argv.includes("--commit") ? arg("--commit") ?? "" : undefined, script: readFileSync(join(out, "install.sh")) }); }
  catch (e: any) { die(e.message); throw e; }
  writeFileSync(join(out, "manifest.json.tmp"), JSON.stringify(m, null, 1) + "\n");
  renameSync(join(out, "manifest.json.tmp"), join(out, "manifest.json"));
  console.log(`manifest ${m.version} (${m.channel}, valid until ${m.valid_until}), unsigned: ${Object.keys(m.files).join(", ")}`);
}
