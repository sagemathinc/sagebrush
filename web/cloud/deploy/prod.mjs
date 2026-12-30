// The PROD promotion's checks (cloud-prod.yml): William's own deploy of a commit DEV has deployed, the very artifact
// DEV's deploy built and verified (dev-evidence.mjs), never a new build.  Each step fails closed.
//   order(records, release, commit) -> { ok, reason }: the release n is above PROD's last deployed n (equal only for
//     the same commit, a retry): PROD never goes back; a rollback is a revert on master, deployed forward
//   floor(buildFloor, prodCompat) -> { ok, reason }: the artifact's registry was pruned at DEV's compat floor C when it
//     was built (FLOOR.json); PROD would refuse its own clients between PROD's C and that one, so it must not be above
//     PROD's served C (raising PROD's floor is its own reviewed transition, never a side effect of a promotion)
//   held(answer, workers, links) -> { ok, reason }: while PROD holds a share back from its readers (approval is on, or a share is
//     refused or taken down), only a release whose site and files host both know the states of shares.  A site that knows
//     the states but can't say whether it holds shares back (GET /api/share/held) is always refused.  And once PROD's
//     private links close for others some time after their owner's plan ends, only a release whose site and files host both
//     know that rule
//   node web/cloud/deploy/prod.mjs order <artifact-dir>          (env GITHUB_TOKEN, REPO; reads prod-site's records,
//     PROD's floors, and whether PROD holds shares back)
//   node web/cloud/deploy/prod.mjs verify <artifact-dir>         (PROD serves the artifact's n and exactly its stamp,
//     asked again for up to 2 minutes: a new version takes a while to answer everywhere)
//   node web/cloud/deploy/prod.mjs payload <artifact-dir> <dev-run-id> <run-id>   (the prod-site success record)
//   node web/cloud/deploy/prod.mjs failure <commit> <step> <reason>             (its failure record: PROD runs the new
//     version when only the record failed after verify passed (true), unknown after a deploy step began, else not)
// PROD has no automatic rollback: a failed check is recorded and reported, and William decides.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
import { artifactRelease, readFloors } from "./gates.mjs";
import { readRecords } from "./records.mjs";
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

/** What PROD says of its shares, public: {status, body} (body null: not JSON) */
export async function readHeld(origin, fetchImpl = fetch) {
  const r = await fetchImpl(new URL(SAYS_HELD, origin), { headers: { accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  return { status: r.status, body: await r.json().catch(() => null) };
}
// what the code of a Worker that knows the states has in it: the condition both ask D1 with (web/cloud/share/shown.ts)
export const KNOWS_STATES = "m.k = 'share_approval'";
// the address that says whether PROD holds shares back, as the site's code has it (web/cloud/share/server.ts)
export const SAYS_HELD = "/api/share/held";
/** Whether the code of one of the artifact's PROD Workers has these words */
function has(dir, out, words) {
  const at = join(dir, out, "output", "v0", "workers", "default", "bundle");
  return readdirSync(at, { recursive: true, withFileTypes: true }).some((f) => f.isFile() && /\.m?js$/.test(f.name) && readFileSync(join(f.parentPath, f.name), "utf8").includes(words));
}
/** Which of the artifact's two PROD Workers know the states of shares, and whether its site says if it holds any back */
export const knowsStates = (dir) => ({ site: has(dir, "prod", KNOWS_STATES), files: has(dir, "files-prod", KNOWS_STATES), says: has(dir, "prod", SAYS_HELD) });
// …and of a Worker that knows when a private link closes for others (shown.ts LINK_OPEN), and how the site's answer says so
export const KNOWS_LINKS = "FROM collections own WHERE own.id = c.id AND ", SAYS_LINKS = "links_close";
/** The same of the rule that closes private links */
export const knowsLinks = (dir) => ({ site: has(dir, "prod", KNOWS_LINKS), files: has(dir, "files-prod", KNOWS_LINKS), says: has(dir, "prod", SAYS_LINKS) });
/** What PROD's site knows, by its answer: {states, held, links}; null: it isn't an answer */
function prodKnows(answer) {
  const b = answer?.body;
  // (a site without the states has no such address: it asks for a sign-in, as at any it doesn't know)
  if (answer?.status === 401 && b?.error === "sign in first") return { states: false, held: false, links: false };
  if (answer?.status !== 200 || !b || typeof b !== "object" || typeof b.held !== "boolean") return null;
  const keys = JSON.stringify(Object.keys(b));
  return keys === '["held"]' ? { states: true, held: b.held, links: false } : keys === `["held","${SAYS_LINKS}"]` && b[SAYS_LINKS] === true ? { states: true, held: b.held, links: true } : null;
}
export function held(answer, workers, links) {
  const states = heldBack(answer, workers);
  if (!states.ok) return states;
  if (links?.site === true && links.says !== true) return { ok: false, reason: `the release's site closes private links and its ${SAYS_HELD} doesn't say so` };
  const lacks = ["site", "files"].filter((w) => links?.[w] !== true);
  if (!lacks.length) return { ok: true, reason: `${states.reason}, and when private links close` };
  const old = `the release's ${lacks.join(" and ")} Worker${lacks.length > 1 ? "s don't" : " doesn't"} know when private links close`, prod = prodKnows(answer);
  if (!prod) return { ok: false, reason: `${old}, and PROD's ${SAYS_HELD} answered ${JSON.stringify(answer ?? null).slice(0, 120)}: a STOP for a person` };
  return prod.links ? { ok: false, reason: `${old}, and PROD closes them` } : { ok: true, reason: `${states.reason}; ${old}, nor does PROD` };
}
function heldBack(answer, workers) {
  if (workers?.site === true && workers.says !== true) return { ok: false, reason: `the release's site knows the states of shares and has no ${SAYS_HELD}: PROD couldn't say whether it holds shares back` };
  const lacks = ["site", "files"].filter((w) => workers?.[w] !== true);
  if (!lacks.length) return { ok: true, reason: "the release's site and files host know the states of shares" };
  const old = `the release's ${lacks.join(" and ")} Worker${lacks.length > 1 ? "s don't" : " doesn't"} know the states of shares`;
  const prod = prodKnows(answer);
  if (prod?.states) return prod.held ? { ok: false, reason: `${old}, and PROD holds shares back` } : { ok: true, reason: `${old}; PROD holds no share back` };
  if (prod) return { ok: true, reason: `${old}, nor does PROD's site` };
  return { ok: false, reason: `${old}, and PROD's ${SAYS_HELD} answered ${JSON.stringify(answer ?? null).slice(0, 120)}: a STOP for a person` };
}

// (read again until two reads in a row are right, as DEV's checks: run 52263239444, Dec 28 2026, looked once, 10 s after
//  its deploy, and recorded a good deploy as failed, since one of Cloudflare's servers still answered with the old one)
export const PROD_WAIT_MS = 120000;
export async function verifyServed(dir, fetchImpl = fetch, options = {}) {
  // (the artifact's own faults: no waiting mends them)
  const rel = artifactRelease(dir), st = artifactStamp(dir);
  if (!rel.ok) return { ok: false, reason: rel.reason };
  if (!st.ok) return { ok: false, reason: st.reason };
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
    return sameStamp(got, want) ? [] : [`PROD's /api/version is ${JSON.stringify(got)}, not the artifact's ${JSON.stringify(want)}`];
  }, { waitMs: PROD_WAIT_MS, ...options });
  if (wrong.length) return { ok: false, reason: wrong.join("; ") };
  return { ok: true, reason: `PROD serves n${n}, stamp ${want.built}` };
}

export function prodPayload(dir, devRunId, runId) {
  const rel = artifactRelease(dir);
  if (!rel.ok) throw new Error(rel.reason);
  const bytes = readFileSync(join(dir, "MANIFEST.json"));
  const m = JSON.parse(bytes.toString("utf8"));
  if (m.cloud !== rel.release.core || m.core !== rel.release.core) throw new Error("the artifact's MANIFEST isn't its release's commit");
  return { cloud: m.cloud, core: m.core, n: rel.release.n, engine: m.engine, dev_run_id: String(devRunId), run_id: String(runId), manifest_sha256: createHash("sha256").update(bytes).digest("hex") };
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
      const h = held(await readHeld(PROD), knowsStates(dir), knowsLinks(dir));
      console.log(h.reason);
      if (!h.ok) process.exit(1);
    } else if (cmd === "verify") {
      const v = await verifyServed(dir);
      console.log(v.reason);
      if (!v.ok) process.exit(1);
    } else if (cmd === "payload") console.log(JSON.stringify(prodPayload(dir, a, b)));
    else if (cmd === "failure") {
      if (!SHA.test(dir ?? "")) throw new Error("failure <commit> <step> <reason>");
      console.log(JSON.stringify({ cloud: dir, core: dir, step: String(a ?? "none"), deployed: a === "record-success" ? "true" : String(a).startsWith("cf-deploy") || a === "verify" ? "unknown" : "false", outcome: "none", halt: false, reason: String(b ?? "").slice(0, 400) }));
    } else throw new Error("usage: prod.mjs order|verify <artifact-dir> | payload <artifact-dir> <dev-run-id> <run-id> | failure <commit> <step> <reason>");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
