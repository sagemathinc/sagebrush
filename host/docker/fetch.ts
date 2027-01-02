// The release's two Linux programs, for the image (Dockerfile): into programs/, each the one the signed manifest names.
//   bun host/docker/fetch.ts https://get.sagebrush.space/host/stable
// Checked as a host checks an update (release/upgrade.ts): the key statement if there is one, the manifest's signature,
// channel and date, then each program's sha256 and size. programs/release has the folder and the channel, a line each: what
// the container's host updates from.
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PRODUCTION, isChannel } from "../src/release/key.ts";
import { downloadVerified, verifyKeyStatement, verifyManifest } from "../src/release/upgrade.ts";

const B = (process.argv[2] ?? "").replace(/\/$/, ""), channel = B.split("/").at(-1);
if (!/^https:\/\/[^?#]+$/.test(B) || !isChannel(channel)) throw new Error("fetch.ts: the release folder, https://.../dev or .../stable");
const get = async (n: string) => { const r = await fetch(`${B}/${n}`, { redirect: "error" }); if (r.status === 404) return null; if (!r.ok) throw new Error(`${B}/${n}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
const must = async (n: string) => { const b = await get(n); if (!b) throw new Error(`${B}/${n} isn't there`); return b; };
const text = (b: Uint8Array) => new TextDecoder().decode(b).trim();

let keys: string[] = [PRODUCTION.active];
const statement = await get("keys.json");
if (statement) {
  const v = verifyKeyStatement(statement, text(await must("keys.sig")), PRODUCTION.recovery);
  if (!v.ok) throw new Error(`keys.json: ${v.why}`);
  keys = v.statement.active.filter((k) => !v.statement.revoked.includes(k));
}
const v = verifyManifest(await must("manifest.json"), text(await must("manifest.sig")), keys, "0.0.0", { channel });
if (!v.ok) throw new Error(`manifest.json: ${v.why}`);
const out = join(import.meta.dir, "programs");
rmSync(out, { recursive: true, force: true });
for (const [docker, ours] of [["amd64", "linux-x64"], ["arm64", "linux-arm64"]]) {
  const e = v.manifest.files[ours], d = join(out, docker);
  if (!e) throw new Error(`the manifest has no program for ${ours}`);
  mkdirSync(d, { recursive: true });
  await downloadVerified(`${B}/${e.name}`, e, join(d, "part"));
  renameSync(join(d, "part"), join(d, "sagebrush-host")); chmodSync(join(d, "sagebrush-host"), 0o755);
  console.log(`${e.name}: sha256 ${e.sha256}`);
}
writeFileSync(join(out, "release"), `${B}\n${channel}\n`);
console.log(`sagebrush-host ${v.manifest.version} (${channel}) in ${out}`);
