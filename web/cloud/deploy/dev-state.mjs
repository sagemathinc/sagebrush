// What DEV runs, before and after a deploy, and the recovery from a deploy that went wrong (dev-auto-deploy r3 §6).
// Only sagebrush-site-dev on dev.sagebrush.space: the Worker's deployments through Cloudflare's API with the per-Worker
// Editor token (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID), the site's public floors and stamp with no credential.
//   node web/cloud/deploy/dev-state.mjs prior <decision.json> <prior.json>
//     the deployed version id, the served n and the stamp, written down before cf deploy; refused (exit 1) when they
//     aren't the baseline's (a person deployed in between: this workflow never overwrites what it didn't make); for an
//     adopt_run input, instead unless the live version is positively the adopted run's own deploy
//   node web/cloud/deploy/dev-state.mjs after <prior.json> <after.json>
//     after cf deploy (whatever it exited), before any recovery: the version THIS run deployed, proved positively by
//     the version id its own cf deploy reported (DEPLOY_LOG's "Current Version ID"), cross-checked against any
//     deployment carrying its message (AUTO_DEV_MESSAGE), and the version live now.  A live version that merely
//     differs from the prior one is never taken as ours.
//   node web/cloud/deploy/dev-state.mjs verify <decision.json> <release-dir> <after.json>
//     the live version is this run's own, it serves the artifact's release n and (once main's Worker routes it) exactly
//     the artifact's stamp, STAMP.json's core, n and built, and it holds exactly the declared secret names
//   node web/cloud/deploy/dev-state.mjs recover <prior.json> <after.json> <outcome.json>
//     after any failure once cf deploy was attempted: this run's own version (after.json's, positively identified) still live ->
//     roll back to the prior version, then verify the restore (the version id, the old served n, the complete old stamp:
//     core, n and built, the smoke checks); anything else (another version, an unreadable one, no positive proof of
//     ours, a failed rollback or restore check) -> left alone.  After a deploy attempt every outcome halts the
//     automation until a person clears it (gates.mjs haltOf): even with the prior version still live, a request that
//     timed out may yet land, so "nothing deployed" is never claimed after an attempt.
// A rollback restores the Worker's code and configuration only, never what the failed version wrote while it was live.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFloors, artifactRelease } from "./gates.mjs";
import { WORKERS } from "./prod-settings.mjs";

export const WORKER = "sagebrush-site-dev";
export const SITE = "https://dev.sagebrush.space";
// (web/cloud/site/cloudflare.config.ts's DEV branch: the four the deploy writes, write-secrets.mjs, those set by hand, and
//  the fleet's lease key id and seed, set by the lease-seed command; sorted, as the API lists them. test-dev-state.mjs
//  checks this list against the reviewed control data's secret bindings, so the two can't drift apart)
export const DEV_SECRETS = ["DEV_AUTH_TOKEN", "GRANT_TAG_KEY", "LEASE_KEY_ID", "LEASE_KEY_SEED", "LINUX_ASSET_HMAC", "R2_ACCOUNT_ID", "R2_PARENT_ACCESS_KEY_ID", "R2_PARENT_SECRET_ACCESS_KEY", "REFRESH_KEYS", "RELAY_HMAC", "SESSION_KEY", "SYNC_ACCOUNTS", "SYNC_URL_KEY", "WORKOS_API_KEY", "WORKOS_CLIENT_ID", "WORKOS_ISSUER"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** A stamp ({core, n, built}) exactly as core's web/version.ts answers it, or null. */
export function parseStamp(b) {
  if (!b || typeof b !== "object" || Array.isArray(b) || JSON.stringify(Object.keys(b).sort()) !== '["built","core","n"]') return null;
  if (!SHA.test(b.core ?? "") || !Number.isSafeInteger(b.n) || b.n < 1 || typeof b.built !== "string" || !ISO.test(b.built) || Number.isNaN(Date.parse(b.built))) return null;
  return { core: b.core, n: b.n, built: b.built };
}
export const sameStamp = (a, b) => !!a && !!b && a.core === b.core && a.n === b.n && a.built === b.built;

/** The stamp an artifact's Worker serves: its STAMP.json (build-release.sh), listed in its MANIFEST, equal to its release. */
export function artifactStamp(dir) {
  let m, bytes;
  try {
    m = JSON.parse(readFileSync(join(dir, "MANIFEST.json"), "utf8"));
    bytes = readFileSync(join(dir, "STAMP.json"));
  } catch (e) { return { ok: false, reason: `the artifact's STAMP.json can't be read: ${String(e?.message ?? e).slice(0, 120)}` }; }
  const e = m?.files?.["STAMP.json"];
  if (!e || e.size !== bytes.length || e.sha256 !== createHash("sha256").update(bytes).digest("hex")) return { ok: false, reason: "STAMP.json isn't the one the artifact's MANIFEST lists" };
  let s;
  try { s = parseStamp(JSON.parse(bytes.toString("utf8"))); } catch {}
  if (!s) return { ok: false, reason: "STAMP.json isn't {core, n, built}" };
  const rel = artifactRelease(dir);
  if (!rel.ok) return rel;
  if (s.core !== rel.release.core || s.n !== rel.release.n) return { ok: false, reason: "STAMP.json isn't the artifact's release" };
  return { ok: true, stamp: s };
}

/** Cloudflare's API for the one Worker: its active version, a rollback to a version, its secret names.  `worker` is the
 * site's unless named: keys-dev.mjs reads the keys Worker's versions (activeVersion, ownedBy) the same way, and pay-dev.mjs
 * the payments Worker's; they never call anything else; dev-rollback.mjs (a person's dispatch, Dec 9 2026) reads and rolls back either Worker by name
 * (activeVersion, rollbackTo); every call here for the site passes no name. */
export function cfApi({ token, account, fetchImpl = fetch, worker = WORKER }) {
  if (worker !== WORKER && worker !== "sagebrush-keys-dev" && !WORKERS.some((x) => x.inner && worker === `${x.name}-dev`)) throw new Error(`not a Worker this deploy reads: ${worker}`);
  if (!token || !/^[0-9a-f]{32}$/.test(account ?? "")) throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (32 hex) are needed");
  const base = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${worker}`;
  const call = async (method, path, body, signal) => {
    const r = await (signal ? within(fetchImpl, signal) : fetchImpl)(base + path, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(30_000) });
    let j = null;
    try { j = await r.json(); } catch {}
    if (r.status !== 200 || j?.success !== true) throw new Error(`${method} ${worker}${path}: ${r.status}`);
    return j.result;
  };
  return {
    /** the version the Worker serves now: its newest deployment, which must be one version at 100% */
    async activeVersion({ signal } = {}) {
      const res = await call("GET", "/deployments", undefined, signal);
      const ds = Array.isArray(res?.deployments) ? res.deployments : [];
      if (!ds.length) throw new Error(`${worker} has no deployment`);
      const d = ds.reduce((a, b) => (Date.parse(b.created_on) > Date.parse(a.created_on) ? b : a));
      const v = d.versions ?? [];
      if (v.length !== 1 || v[0].percentage !== 100 || !UUID.test(v[0].version_id ?? "")) throw new Error(`${worker}'s active deployment isn't one version at 100%`);
      return v[0].version_id;
    },
    /** the version of the deployment Cloudflare annotates with exactly this message (cf deploy --message): this run's
     * own, or null when there's none; more than one, or one not a single version at 100%, refuses */
    async ownedBy(message) {
      if (typeof message !== "string" || !/^auto-dev run \d+ attempt \d+$/.test(message)) throw new Error(`not an auto-dev message: ${message}`);
      const res = await call("GET", "/deployments");
      const ds = (Array.isArray(res?.deployments) ? res.deployments : []).filter((d) => d?.annotations?.["workers/message"] === message);
      if (!ds.length) return null;
      if (ds.length > 1) throw new Error(`${ds.length} deployments carry ${message}`);
      const v = ds[0].versions ?? [];
      if (v.length !== 1 || v[0].percentage !== 100 || !UUID.test(v[0].version_id ?? "")) throw new Error(`the deployment carrying ${message} isn't one version at 100%`);
      return v[0].version_id;
    },
    async rollbackTo(version) {
      if (!UUID.test(version ?? "")) throw new Error(`not a version id: ${version}`);
      await call("POST", "/deployments", { strategy: "percentage", versions: [{ version_id: version, percentage: 100 }] });
    },
    async secretNames() {
      const res = await call("GET", "/secrets");
      if (!Array.isArray(res)) throw new Error("the secrets list isn't a list");
      return res.map((s) => s?.name).filter((n) => typeof n === "string").sort();
    },
  };
}

/** The site's public state: the served release n (/api/client-floor) and, when it answers, the stamp (/api/version). */
export async function siteState({ fetchImpl = fetch, needStamp = false } = {}) {
  const f = await readFloors(SITE, fetchImpl);
  if (!f.ok) throw new Error(f.reason);
  let stamp = null, malformed = false;
  try {
    const r = await fetchImpl(`${SITE}/api/version`, { headers: { accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (r.status === 200) {
      stamp = parseStamp(await r.json().catch(() => null));
      malformed = !stamp;
    }
  } catch {}
  // (a 200 that isn't exactly a stamp is never read as "no stamp")
  if (malformed) throw new Error(`${SITE}/api/version answers something that isn't {core, n, built}`);
  if (needStamp && !stamp) throw new Error(`${SITE}/api/version doesn't answer a stamp`);
  return { served: f.floors.served, stamp };
}

/** Before the deploy: the prior state, refused unless it is the baseline's (r3 §6), or, for this run's adopt_run input
 * (decision.deploy.adoption, plan.mjs adoptionFor), unless it is positively the adopted run's own deploy. */
export async function prior({ decision, cf, fetchImpl }) {
  const b = decision?.deploy?.baseline;
  if (!b) throw new Error("the decision has no baseline");
  const version = await cf.activeVersion();
  const s = await siteState({ fetchImpl });
  const diff = [];
  const ad = decision.deploy.adoption;
  if (ad) {
    // (adopt_run, keyed only to this run's own input: the live version is the one the adopted run deployed (from the
    // workflow's own record or job log), it serves that run's derived n, and a stamp with that run's core and n; a
    // deployment carrying that run's message, if Cloudflare annotated one, must be that same version, as `after` checks)
    if (!UUID.test(ad.version ?? "") || !Number.isSafeInteger(ad.n) || !SHA.test(ad.core ?? "") || !/^auto-dev run \d+ attempt \d+$/.test(ad.message ?? "")) diff.push("the adoption isn't {version, n, core, message}");
    else {
      if (version !== ad.version) diff.push(`version ${version}, not run ${ad.run_id}'s ${ad.version}`);
      if (s.served !== ad.n) diff.push(`served n${s.served}, run ${ad.run_id}'s n${ad.n}`);
      if (!s.stamp) diff.push("no stamp: an adopted version is identified by its stamp too");
      else if (s.stamp.core !== ad.core || s.stamp.n !== ad.n) diff.push(`stamp core ${s.stamp.core.slice(0, 8)} n${s.stamp.n}, run ${ad.run_id}'s ${ad.core.slice(0, 8)} n${ad.n}`);
      let annotated = null;
      try { annotated = await cf.ownedBy(ad.message); } catch (e) { diff.push(`the cross-check against run ${ad.run_id}'s message failed: ${e.message}`); }
      if (annotated && annotated !== version) diff.push(`the deployment carrying "${ad.message}" is ${annotated}, not the live ${version}`);
    }
  } else {
    // (ack_version, this run's input only: a person vouches for one exact live version id, made by changing only the
    // Worker's secrets or config by hand (a new version, the same code).  It stands in for the baseline's id only when
    // it IS the live id, string for string, and DEV still serves the baseline's n with a stamp of the baseline's core
    // and n; anything else still stops.  The deploy that follows is the new baseline)
    const acked = decision.deploy.ack_version ?? null;
    if (acked !== null) {
      if (!UUID.test(acked)) diff.push(`ack_version isn't a full version id: ${JSON.stringify(acked)}`);
      else if (acked !== version) diff.push(`ack_version ${acked} isn't the live version ${version}`);
      if (!Number.isSafeInteger(b.n)) diff.push("ack_version needs the baseline's n, and the baseline has none");
      if (!s.stamp) diff.push("ack_version needs DEV's stamp (/api/version), and DEV answers none");
    } else if (b.worker_version && b.worker_version !== version) diff.push(`version ${version}, the baseline's ${b.worker_version}`);
    if (Number.isSafeInteger(b.n) && b.n !== s.served) diff.push(`served n${s.served}, the baseline's n${b.n}`);
    if (s.stamp && s.stamp.core !== b.core) diff.push(`stamp core ${s.stamp.core.slice(0, 8)}, the baseline's ${b.core.slice(0, 8)}`);
    if (s.stamp && Number.isSafeInteger(b.n) && s.stamp.n !== b.n) diff.push(`stamp n${s.stamp.n}, the baseline's n${b.n}`);
    if (b.stamp && !s.stamp) diff.push("no stamp, where the baseline had one");
    if (acked !== null && !diff.length) {
      const line = b.worker_version === version
        ? `prior: the live version ${version} is acked by this run's ack_version and is the baseline's own: nothing differs; DEV serves the baseline's n${b.n}, stamp core ${b.core.slice(0, 8)} n${b.n}`
        : `prior: the live version ${version} is acked by this run's ack_version in place of the baseline's ${b.worker_version ?? "(unrecorded)"}; only the version id differs: DEV serves the baseline's n${b.n}, stamp core ${b.core.slice(0, 8)} n${b.n}`;
      console.log(line);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
    }
  }
  if (diff.length) throw new Error(`stop: DEV isn't ${ad ? `run ${ad.run_id}'s adopted deploy` : "the baseline"} (${diff.join("; ")}): a person deployed in between, or the baseline is stale; this workflow never overwrites what it didn't make`);
  return { version, served: s.served, stamp: s.stamp, ...(decision.deploy.ack_version && !ad ? { acked_version: version } : {}) };
}

/** The version id this run's own `cf deploy` reported: its log's one "Current Version ID: <uuid>" line (the cf CLI prints
 * the id from Cloudflare's answer to the upload, on both of its upload paths), or null when there is none or more than one. */
// (cf deploy prints its result in a box: each line after a "│" (U+2502) and spaces, as run 45000733922's
// "│  Current Version ID: 4b51ff35-…" (web/cloud/deploy/fixtures/cf-deploy-boxed.log); that prefix, or none, and nothing else)
export function reportedVersion(log) {
  const ids = [...String(log ?? "").matchAll(/^(?:\u2502[ \t]+)?Current Version ID:[ \t]+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[ \t]*$/gm)].map((m) => m[1]);
  return ids.length === 1 ? ids[0] : null;
}

/**
 * After cf deploy, whatever it exited, before any recovery: this run's own version and the live one.  Ours is only the
 * version id this run's cf deploy reported (deployLog).  For a Worker with Durable Object exports, like the DEV site,
 * the cf CLI uploads with a classic PUT, and the deployment Cloudflare makes then may or may not carry this run's
 * message, so the message is a cross-check, never the proof: a deployment carrying it must be that same version.
 */
// (Dec 9 2026: cf's live-version read can lag the deploy it just made. Run 48350159035 deployed and served its release,
//  but read the prior version live at once, recorded unknown and halted DEV with nothing wrong. So when this run's own
//  version is identified and the live one isn't it, the live version is read again every pollMs, up to waitMs (as
//  verify re-reads the site) before anything is recorded; an identified version is never guessed, only re-read)
export async function after({ priorState, cf, message, deployLog, waitMs = VERIFY_WAIT_MS, pollMs = VERIFY_POLL_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) {
  let live = null, annotated = null;
  const why = [];
  let ours = reportedVersion(deployLog);
  if (!ours) why.push("this run's cf deploy reported no single Current Version ID");
  // (the cross-check must complete: a lookup that fails, or finds the message twice, leaves nothing ours; a lookup that
  // completes and finds no deployment with the message is the classic upload path, and the reported id stands)
  try { annotated = await cf.ownedBy(message); } catch (e) { why.push(`the cross-check against this run's message failed: ${e.message}`); ours = null; }
  if (ours && annotated && annotated !== ours) { why.push(`the deployment carrying this run's message is ${annotated}, not the ${ours} its cf deploy reported`); ours = null; }
  try { live = await cf.activeVersion(); } catch (e) { why.push(`the live version can't be read: ${e.message}`); }
  if (ours && ours === priorState.version) { why.push("the version this run reported is the prior one"); ours = null; }
  if (ours && live !== ours) {
    const start = now();
    while (live !== ours && now() - start + pollMs <= waitMs) {
      await sleep(pollMs);
      try { live = await cf.activeVersion(); } catch (e) { live = null; }
    }
    if (live !== ours) why.push(`the live version was still ${live ?? "unreadable"}, not this run's ${ours}, after ${Math.round((now() - start) / 1000)} s of re-reads`);
  }
  const deployed = ours && live === ours ? "true" : "unknown";
  return { deployed, ours, live, message, annotated, ...(why.length ? { reason: why.join("; ") } : {}) };
}

/** The live version is this run's own; it serves the artifact's release, exactly its stamp once main's Worker routes it, and exactly the declared secret names. */
// (the site is read again every pollMs while it doesn't serve the artifact yet, and no read starts past waitMs: a new
//  version takes a while to answer everywhere, and run 48107371145 read the old stamp 12 s after its own version went
//  live, so it rolled back a good deploy, Dec 8 2026.  A known ownership mismatch refuses at once; the live version is
//  read again after the site reads, so another version going live meanwhile refuses; every failure is reported)
export const VERIFY_WAIT_MS = 90000, VERIFY_POLL_MS = 5000;
/** The time recover gives smoke-dev.sh, all requests together. */
export const SMOKE_MS = 120000;
export async function verify({ decision, release, stamp, afterState, cf, fetchImpl, waitMs = VERIFY_WAIT_MS, pollMs = VERIFY_POLL_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => performance.now() }) {
  const why = [];
  const notOurs = (v) => `the live version ${v} isn't this run's own (${afterState?.ours ?? "none identified"})`;
  const live = await cf.activeVersion();
  if (!afterState?.ours || live !== afterState.ours) throw new Error(notOurs(live));
  const route = decision.deploy.versionRoute === true;
  const site = async () => {
    try {
      const s = await siteState({ fetchImpl, needStamp: route });
      const bad = [];
      if (s.served !== release.n) bad.push(`served n${s.served}, not the artifact's n${release.n}`);
      if (route && !sameStamp(s.stamp, stamp)) bad.push(`the stamp is ${JSON.stringify(s.stamp)}, not the artifact's ${JSON.stringify(stamp)}`);
      return { s, bad };
    } catch (e) {
      return { s: null, bad: [e.message] };
    }
  };
  // (a monotonic clock by default; at most waitMs/pollMs further reads whatever the clock says)
  // (a further read starts only when it should end by waitMs, at the last read's duration)
  const t0 = now(), waited = () => Math.max(0, now() - t0);
  let r = await site(), reads = 1, took = waited();
  while (r.bad.length && reads <= Math.floor(waitMs / pollMs) && waited() + pollMs + took <= waitMs) {
    await sleep(pollMs);
    reads++;
    const t = now();
    r = await site();
    took = Math.max(0, now() - t);
  }
  if (r.bad.length) why.push(...r.bad, `(still so after ${Math.round(waited() / 1000)} s, ${reads} site reads)`);
  const s = r.s ?? { served: null, stamp: null };
  try {
    const names = await cf.secretNames();
    if (JSON.stringify(names) !== JSON.stringify(DEV_SECRETS)) why.push(`the Worker's secret names aren't exactly the ${DEV_SECRETS.length} declared (${names.length} names; values never read)`);
  } catch (e) { why.push(`the secret names can't be read: ${e.message}`); }
  // (ownership again, last of all: another version going live during any read above refuses; a failed read is read
  //  again, up to 3 tries pollMs apart, since a lookup error isn't a mismatch)
  let again, err;
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(pollMs);
    try { again = await cf.activeVersion(); err = null; break; } catch (e) { err = e; }
  }
  if (err) why.push(`the live version can't be read again (3 tries): ${err.message}`);
  else if (again !== afterState.ours) why.push(`${notOurs(again)}: it changed while the site and secrets were read`);
  if (why.length) throw new Error(why.join("; "));
  return { served: s.served, stamp: s.stamp };
}

/** `fetchImpl` with every request also ended by `signal` (its own timeout stays). */
export const within = (fetchImpl, signal) => (url, init = {}) => fetchImpl(url, { ...init, signal: init.signal ? AbortSignal.any([init.signal, signal]) : signal });

/**
 * The site read again every pollMs, until two reads in a row are right: right after a deploy or a rollback, Cloudflare's
 * servers don't all answer alike yet.  read(signal) returns what is wrong (none: right); one that throws is wrong too.
 * waitMs is the limit for all of it: a read gets the time that is left (`signal` ends its requests then, and it isn't
 * waited for longer), and one that ends after the limit never counts.  Returns nothing once it is settled, else how long and
 * how many reads first (a failure record keeps only the start of a reason), then what the last wrong read found
 * (run 51234159031, Dec 23 2026, read the site once, too early, after its deploy and again after its rollback).
 */
export async function settle(read, { waitMs = VERIFY_WAIT_MS, pollMs = VERIFY_POLL_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => performance.now() } = {}) {
  const t0 = now(), waited = () => Math.max(0, now() - t0);
  let wrong = [], right = 0, reads = 0, late = false;
  const once = async () => {
    const stop = new AbortController();
    let timer;
    const limit = new Promise((_, no) => { timer = setTimeout(() => { late = true; stop.abort(); no(new Error("no answer in time")); }, Math.max(0, waitMs - waited())); });
    try { return await Promise.race([read(stop.signal), limit]); } catch (e) { return [String(e?.message ?? e)]; } finally { clearTimeout(timer); }
  };
  // (at most waitMs/pollMs further reads, whatever the clock says)
  for (;;) {
    reads++;
    const bad = await once();
    late ||= waited() > waitMs;
    // (a read that the limit cut off says nothing about the site: what an earlier one found is kept)
    if (late) { if (!wrong.length) wrong = bad; break; }
    if (bad.length) wrong = bad;
    right = bad.length ? 0 : right + 1;
    if (right === 2) return [];
    if (reads > Math.floor(waitMs / pollMs) || waited() + pollMs >= waitMs) break;
    await sleep(pollMs);
  }
  return [`still wrong after ${Math.round(waited() / 1000)} s, ${reads} reads`, ...wrong, ...(late ? ["the last read didn't end in time"] : []), ...(right ? ["only one read was right at the end, and two in a row are needed"] : [])];
}

/** Whether smoke-dev.sh passes.  It is killed after timeoutMs, and has then failed: a stuck answer never keeps recover from
 * writing its outcome. */
export function runSmoke({ script = fileURLToPath(new URL("./smoke-dev.sh", import.meta.url)), timeoutMs = SMOKE_MS } = {}) {
  return spawnSync("bash", [script], { stdio: "inherit", timeout: timeoutMs, killSignal: "SIGKILL" }).status === 0;
}

/**
 * After a failure: the outcome, and whether it halts.  smoke() runs smoke-dev.sh (true when it passes).
 * After a rollback the live version and the site are read until they are the prior ones (settle): the rollback itself is
 * never repeated.
 * outcome: "rolled back, restore verified" | "rollback failed" | "restore check failed" |
 * "not ours" (another version is live: left alone) | "unknown" (the live version can't be read).
 */
export async function recover({ priorState, afterState, cf, fetchImpl, smoke, ...timing }) {
  let now;
  try { now = await cf.activeVersion(); } catch (e) { return { outcome: "unknown", deployed: "unknown", halt: true, reason: `the live version can't be read: ${e.message}` }; }
  // (ownership is positive only: the version after.json recorded from this run's own message, before any recovery)
  const ours = afterState?.ours && UUID.test(afterState.ours) && afterState.ours !== priorState.version ? afterState.ours : null;
  // (the prior version still live after an attempt: a request that timed out may yet land; never "nothing deployed")
  // (with this run's own version identified, the record carries it, deployed_version: if that request lands later, a
  //  person can adopt the run once its version is live; gates.mjs adoptionOf.  Run 48350159035, Dec 9, had no way out)
  if (now === priorState.version) return { outcome: "unknown", deployed: ours ? "true" : "unknown", halt: true, ...(ours ? { version: ours } : {}), reason: `the prior version is live${ours ? `, but this run's ${ours} exists` : ""}: a request may yet land` };
  if (!ours) return { outcome: "unknown", deployed: "unknown", halt: true, reason: `${now} is live and this run has no positive proof it deployed it: left alone` };
  // (a version this run didn't deploy is never touched: a person or another deploy acted since)
  if (now !== ours) return { outcome: "not ours", deployed: "true", halt: true, version: ours, reason: `${now} is live, not this run's ${ours}: left alone` };
  // (from here the version this run deployed goes in its failure record, deployed_version: what adopt_run identifies)
  try { await cf.rollbackTo(priorState.version); } catch (e) { return { outcome: "rollback failed", deployed: "true", halt: true, version: ours, reason: e.message }; }
  const why = [];
  why.push(...await settle(async (signal) => {
    const bad = [];
    // (each is read whatever the other answers, so a failed read hides nothing the other found)
    try {
      const v = await cf.activeVersion({ signal });
      if (v !== priorState.version) bad.push(`the live version is ${v}, not the prior ${priorState.version}`);
    } catch (e) { bad.push(`the live version can't be read: ${e.message}`); }
    let s;
    try { s = await siteState({ fetchImpl: within(fetchImpl ?? fetch, signal) }); } catch (e) { return [...bad, e.message]; }
    if (s.served !== priorState.served) bad.push(`served n${s.served}, not the prior n${priorState.served}`);
    if (priorState.stamp && !sameStamp(s.stamp, priorState.stamp)) bad.push(`the stamp isn't the old one (${JSON.stringify(priorState.stamp)}): ${JSON.stringify(s.stamp)}`);
    return bad;
  }, timing));
  try {
    if (!(await smoke())) why.push("the smoke checks failed");
  } catch (e) { why.push(e.message); }
  if (why.length) return { outcome: "restore check failed", deployed: "true", halt: true, version: ours, reason: why.join("; ") };
  return { outcome: "rolled back, restore verified", deployed: "true", halt: true, version: ours };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, a, b, c] = process.argv.slice(2);
  const read = (f) => JSON.parse(readFileSync(f, "utf8"));
  const cf = () => cfApi({ token: process.env.CLOUDFLARE_API_TOKEN, account: process.env.CLOUDFLARE_ACCOUNT_ID });
  try {
    if (cmd === "prior" && b) {
      const p = await prior({ decision: read(a), cf: cf() });
      writeFileSync(b, JSON.stringify(p) + "\n");
      console.log(`prior: version ${p.version}, served n${p.served}, stamp ${p.stamp ? `core ${p.stamp.core.slice(0, 8)}` : "none"}: ${p.acked_version ? "acked by ack_version (the baseline's n and stamp)" : "the baseline's"}`);
    } else if (cmd === "after" && b) {
      let deployLog = "";
      try { deployLog = readFileSync(process.env.DEPLOY_LOG ?? "", "utf8"); } catch {}
      const r = await after({ priorState: read(a), cf: cf(), message: process.env.AUTO_DEV_MESSAGE, deployLog });
      writeFileSync(b, JSON.stringify(r) + "\n");
      console.log(`after: ours ${r.ours ?? "none identified"}, live ${r.live ?? "unreadable"}, deployed ${r.deployed}${r.reason ? ` (${r.reason})` : ""}`);
    } else if (cmd === "verify" && c) {
      const rel = artifactRelease(b);
      if (!rel.ok) throw new Error(rel.reason);
      const st = artifactStamp(b);
      const decision = read(a);
      if (decision.deploy.versionRoute === true && !st.ok) throw new Error(st.reason);
      const v = await verify({ decision, release: rel.release, stamp: st.ok ? st.stamp : null, afterState: read(c), cf: cf() });
      console.log(`verify: serves n${v.served}${v.stamp ? `, stamp core ${v.stamp.core.slice(0, 8)}` : ""}; the ${DEV_SECRETS.length} secret names`);
    } else if (cmd === "recover" && c) {
      let afterState = null;
      try { afterState = read(b); } catch {}
      const r = await recover({ priorState: read(a), afterState, cf: cf(), smoke: async () => runSmoke() });
      writeFileSync(c, JSON.stringify(r) + "\n");
      console.log(`recover: ${r.outcome}${r.reason ? ` (${r.reason})` : ""}${r.halt ? "; the automation halts until a person clears it" : ""}`);
    } else {
      console.error("usage: dev-state.mjs prior <decision> <out> | after <prior> <out> | verify <decision> <release-dir> <after> | recover <prior> <after> <out>");
      process.exit(64);
    }
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
