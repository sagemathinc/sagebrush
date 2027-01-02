// The PROD promotion's checks (cloud-prod.yml): William's own deploy of a commit DEV has deployed, the very artifact
// DEV's deploy built and verified (dev-evidence.mjs), never a new build.  Each step fails closed.
//   order(records, release, commit) -> { ok, reason }: the release n is above PROD's last deployed n (equal only for
//     the same commit, a retry): PROD never goes back; a rollback is a revert on master, deployed forward
//   floor(buildFloor, prodCompat) -> { ok, reason }: the artifact's registry was pruned at DEV's compat floor C when it
//     was built (FLOOR.json); PROD would refuse its own clients between PROD's C and that one, so it must not be above
//     PROD's served C (raising PROD's floor is its own reviewed transition, never a side effect of a promotion)
//   node web/cloud/deploy/prod.mjs order <artifact-dir>          (env GITHUB_TOKEN, REPO; reads prod-site's records and
//     PROD's floors)
//   node web/cloud/deploy/prod.mjs verify <artifact-dir>         (PROD serves the artifact's n and exactly its stamp,
//     asked again for up to 2 minutes: a new version takes a while to answer everywhere)
//   node web/cloud/deploy/prod.mjs payload <artifact-dir> <dev-run-id> <run-id>   (the prod-site success record; its
//     database_read says whether this run read every list of pending migrations, in $RUNNER_TEMP/d1, and found it right; its
//     versions, like the failure record's, which version of each Worker this run put live: prod-versions.mjs)
//   node web/cloud/deploy/prod.mjs failure <commit> <step> <reason>             (its failure record: PROD runs the new
//     version when only the record failed after verify passed (true), unknown after a deploy step began, else not)
// PROD has no automatic rollback: a failed check is recorded and reported, and William decides.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
import { artifactRelease, readFloors } from "./gates.mjs";
import { listsRead } from "./d1-migrate.mjs";
import { readRecords } from "./records.mjs";
import { artifactRules, wrongRules } from "./page-rules.mjs";
import { versionsOf } from "./prod-versions.mjs";
import { artifactStamp, parseStamp, sameStamp, settle, within } from "./dev-state.mjs";

export const PROD = "https://sagebrush.space";
const SHA = /^[0-9a-f]{40}$/;

export function order(records, release, commit) {
  if (!release || !Number.isSafeInteger(release.n) || release.n < 1 || !SHA.test(release.core ?? "")) return { ok: false, reason: `not a release: ${JSON.stringify(release)}` };
  if (release.core !== commit) return { ok: false, reason: `the artifact's release is ${release.core.slice(0, 8)}'s, not ${String(commit).slice(0, 8)}'s` };
  const last = (records ?? []).find((r) => r.state === "success" && Number.isSafeInteger(r.n));
  if (!last) return { ok: true, reason: `n${release.n}: PROD's first recorded deploy` };
  if (release.n > last.n) return { ok: true, reason: `n${release.n} above PROD's n${last.n}` };
  if (release.n === last.n && last.cloud === commit) return { ok: true, reason: `n${release.n}: a retry of ${commit.slice(0, 8)}` };
  return { ok: false, reason: `n${release.n} isn't above PROD's n${last.n} (${String(last.cloud).slice(0, 8)}): PROD never goes back; revert on master and promote the new head` };
}

export function floor(buildFloor, prodCompat) {
  if (!Number.isSafeInteger(buildFloor) || buildFloor < 0) return { ok: false, reason: `the artifact's FLOOR.json isn't {compat: n}: ${JSON.stringify(buildFloor)}` };
  if (!Number.isSafeInteger(prodCompat) || prodCompat < 0) return { ok: false, reason: `PROD's compat floor isn't a natural number: ${JSON.stringify(prodCompat)}` };
  if (buildFloor > prodCompat) return { ok: false, reason: `the artifact's registry was pruned at C ${buildFloor}, above PROD's C ${prodCompat}: PROD would refuse its own clients from n${prodCompat} to n${buildFloor - 1}` };
  return { ok: true, reason: `the registry's floor C ${buildFloor} is at or below PROD's C ${prodCompat}` };
}

// the artifact's FLOOR.json, as its MANIFEST lists it
export function artifactFloor(dir) {
  let m, bytes;
  try { m = JSON.parse(readFileSync(join(dir, "MANIFEST.json"), "utf8")); bytes = readFileSync(join(dir, "FLOOR.json")); } catch { return null; }
  const e = m?.files?.["FLOOR.json"];
  if (!e || e.size !== bytes.length || e.sha256 !== createHash("sha256").update(bytes).digest("hex")) return null;
  try { const f = JSON.parse(bytes.toString("utf8")); return JSON.stringify(Object.keys(f)) === '["compat"]' ? f.compat : null; } catch { return null; }
}

// (read again until two reads in a row are right, as DEV's checks: run 52263239444, Dec 28 2026, looked once, 10 s after
//  its deploy, and recorded a good deploy as failed, since one of Cloudflare's servers still answered with the old one)
export const PROD_WAIT_MS = 120000;
export async function verifyServed(dir, fetchImpl = fetch, options = {}) {
  // (the artifact's own faults: no waiting mends them)
  const rel = artifactRelease(dir), st = artifactStamp(dir);
  if (!rel.ok) return { ok: false, reason: rel.reason };
  if (!st.ok) return { ok: false, reason: st.reason };
  const own = artifactRules(dir);
  if (!own.ok) return { ok: false, reason: own.reason };
  const { n } = rel.release, want = st.stamp;
  const wrong = await settle(async (signal) => {
    const get = within(fetchImpl, signal);
    const f = await readFloors(PROD, get);
    if (!f.ok) return [f.reason];
    if (f.floors.served !== n) return [`PROD serves n${f.floors.served}, not the artifact's n${n}`];
    let got = null;
    try {
      const r = await get(`${PROD}/api/version`, { headers: { accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
      got = r.status === 200 ? parseStamp(JSON.parse(await r.text())) : null;
    } catch {}
    if (sameStamp(got, want)) return (await wrongRules(PROD, own.rules, get)).map((w) => `PROD's ${w}`);
    return [`PROD's /api/version is ${JSON.stringify(got)}, not the artifact's ${JSON.stringify(want)}`];
  }, { waitMs: PROD_WAIT_MS, ...options });
  if (wrong.length) return { ok: false, reason: wrong.join("; ") };
  return { ok: true, reason: `PROD serves n${n}, stamp ${want.built}, and ${own.rules.map(([p]) => p).join(", ")} with the artifact's rules` };
}

/** The versions this run made, for its record: {versions: {<Worker>: {id, number} or "unknown"}}, or "unknown" as a whole. */
const versions = (temp) => ({ versions: (temp ? versionsOf(temp) : null) ?? "unknown" });
export function prodPayload(dir, devRunId, runId, temp = null) {
  const rel = artifactRelease(dir);
  if (!rel.ok) throw new Error(rel.reason);
  const bytes = readFileSync(join(dir, "MANIFEST.json"));
  const m = JSON.parse(bytes.toString("utf8"));
  if (m.cloud !== rel.release.core || m.core !== rel.release.core) throw new Error("the artifact's MANIFEST isn't its release's commit");
  return { cloud: m.cloud, core: m.core, n: rel.release.n, engine: m.engine, dev_run_id: String(devRunId), run_id: String(runId), manifest_sha256: createHash("sha256").update(bytes).digest("hex"), database_read: !!temp && listsRead(join(temp, "d1")), ...versions(temp) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, dir, a, b] = process.argv.slice(2);
  try {
    if (cmd === "order") {
      const rel = artifactRelease(dir);
      if (!rel.ok) throw new Error(rel.reason);
      const { records, complete } = await readRecords(makeGitHub({ token: process.env.GITHUB_TOKEN }), process.env.REPO, { env: "prod-site" });
      if (!complete) throw new Error("prod-site's records weren't all read");
      const o = order(records, rel.release, JSON.parse(readFileSync(join(dir, "MANIFEST.json"), "utf8")).cloud);
      console.log(o.reason);
      if (!o.ok) process.exit(1);
      const f = await readFloors(PROD);
      if (!f.ok) throw new Error(f.reason);
      const fl = floor(artifactFloor(dir), f.floors.compat);
      console.log(fl.reason);
      if (!fl.ok) process.exit(1);
    } else if (cmd === "verify") {
      const v = await verifyServed(dir);
      console.log(v.reason);
      if (!v.ok) process.exit(1);
    } else if (cmd === "payload") console.log(JSON.stringify(prodPayload(dir, a, b, process.env.RUNNER_TEMP)));
    else if (cmd === "failure") {
      if (!SHA.test(dir ?? "")) throw new Error("failure <commit> <step> <reason>");
      console.log(JSON.stringify({ cloud: dir, core: dir, step: String(a ?? "none"), deployed: a === "record-success" ? "true" : String(a).startsWith("cf-deploy") || a === "verify" ? "unknown" : "false", outcome: "none", halt: false, reason: String(b ?? "").slice(0, 400), ...versions(process.env.RUNNER_TEMP) }));
    } else throw new Error("usage: prod.mjs order|verify <artifact-dir> | payload <artifact-dir> <dev-run-id> <run-id> | failure <commit> <step> <reason>");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
