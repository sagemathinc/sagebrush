// The release's manifest, UNSIGNED: written by the release workflow's build job, beside the executables it lists, and
// signed by its separate signing job (sign.sh, with OpenSSL; no Bun or npm code runs next to the key):
//   bun host/release/manifest.ts --version 0.1.N --channel dev|stable [--valid-days 45] --out DIR PLATFORM=FILE...
// {format, channel, version, created, valid_until, files: {platform: {name, sha256, size}}}; each FILE is published
// under its own name. A manifest is valid for --valid-days (default 45, at most 400): releases are re-signed before
// then (sign.sh --renew), so a host notices a replayed or frozen one when it expires.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { CHANNELS } from "../src/release/key.ts";
import { FORMAT, VERSION_RE, type Manifest } from "../src/release/upgrade.ts";

export const isoSeconds = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
export function unsignedManifest(o: { version: string; channel: string; validDays: number; files: Record<string, string>; now?: number }): Manifest {
  if (!VERSION_RE.test(o.version) || o.version.includes("-")) throw new Error(`not a release version: ${o.version}`);
  if (!(CHANNELS as readonly string[]).includes(o.channel)) throw new Error(`--channel: ${CHANNELS.join(" or ")}`);
  if (!Number.isInteger(o.validDays) || o.validDays < 1 || o.validDays > 400) throw new Error("--valid-days: 1 to 400");
  const now = o.now ?? Date.now(), files: Manifest["files"] = {};
  for (const [plat, file] of Object.entries(o.files)) {
    if (!/^[a-z0-9]{1,20}-[a-z0-9]{1,20}$/.test(plat)) throw new Error(`not a platform: ${plat}`);
    if (!existsSync(file)) throw new Error(`no ${file}`);
    const bytes = readFileSync(file);
    files[plat] = { name: basename(file), sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
  }
  if (!Object.keys(files).length) throw new Error("no PLATFORM=FILE given");
  return { format: FORMAT, channel: o.channel as Manifest["channel"], version: o.version, created: isoSeconds(now), valid_until: isoSeconds(now + o.validDays * 86_400_000), files };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const die = (s: string): never => { console.error(`release manifest: ${s}`); process.exit(1); };
  const out = arg("--out") ?? die("--out DIR");
  const files = Object.fromEntries(argv.filter((a, i) => a.includes("=") && !a.startsWith("--") && !["--version", "--out", "--channel", "--valid-days"].includes(argv[i - 1])).map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]));
  let m: Manifest;
  try { m = unsignedManifest({ version: arg("--version") ?? die("--version 0.1.N"), channel: arg("--channel") ?? die("--channel dev|stable"), validDays: Number(arg("--valid-days") ?? 45), files }); }
  catch (e: any) { die(e.message); throw e; }
  writeFileSync(join(out, "manifest.json.tmp"), JSON.stringify(m, null, 1) + "\n");
  renameSync(join(out, "manifest.json.tmp"), join(out, "manifest.json"));
  console.log(`manifest ${m.version} (${m.channel}, valid until ${m.valid_until}), unsigned: ${Object.keys(m.files).join(", ")}`);
}
