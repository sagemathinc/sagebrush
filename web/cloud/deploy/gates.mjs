// Whether the scheduled cycle deploys master's head M to DEV (plan-auto-dev-deploy r2 §1.4, with a review's N2; since
// the hosted service moved into sagebrush, one repository: a record's cloud and core are both a sagebrush commit).
//   baselineOf(records) -> the newest SUCCESS record (a deploy by this workflow, or the seed), or null
//   decideDeploy({ main, n, history, ci, records, migrations, drift, syncChanged, enabled, event, ack, ackDrift, ackSync,
//     resume, mode, adoption }) -> { action: "deploy" | "skip" | "stop", reason, drift?, sync?, probe? }: enabled, the
//     switch (web/cloud/deploy/auto-dev.config.json at M); event, the run's; ack, ackDrift, ackSync and resume, a person's
//     dispatch inputs (migrations_applied, ack_drift, ack_sync, resume): see haltOf, ackRefusal, driftAckRefusal and
//     syncAckRefusal below; mode, the dispatch's; adoption, for the input adopt_run (null without it): plan.mjs's
//     adoptionOf answer with the run's n, deployed version and D1 inventory, or { reason }; it changes no gate's
//     baseline, and adds to D1's inventory only the files the adopted run acknowledged as applied.  A drift
//     stop carries the drifted files, all of them, as `drift`; a sync stop, and a deploy that acknowledges one, the
//     changed sync files as `sync`, and that deploy `probe: true`: the deploy job runs the DEV size probe and purge
//     canary on it.
// main: M, master's head; n: M's release n (release-id.mjs derive); history: { ok, reason }, whether the records still
// hold on master (plan.mjs); ci: { green, wait, reason } for master's push run at M; records: the `dev-site` deployment
// records, newest first ({ cloud, core, n, state, seed, migrations_applied }); migrations: the migration files at M
// ([{ name, sha256 }], web/share/migrations and web/cloud/share/migrations, merged); drift: the files changed between the
// baseline's cloud commit and M; syncChanged: the files under web/sync-protocol or web/workspace/paths.ts changed
// between the baseline's core commit and M (a Markdown file there is documentation, read by nothing that runs, so it
// never needs the probe: docOnly below).  The seed's core is the core DEV really ran (cloud's last core.lock), so the
// first cycle's sync gate sees every change since.
//   skip: nothing to do this cycle (CI not green yet, or M already handled: deployed, or stopped and recorded).
//   stop: recorded once (a `dev-site` failure record with the reason), then waits for a person: never retried.
// A stop or a failed deploy is never a baseline: the gates compare with the newest success only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

export const DRIFT = [
  /^web\/cloud\/sync\/(?:doc|charge)\.ts$/,
  /^web\/cloud\/sync\/(?:dev-dbsize-probe\.mjs|dev-probe\.ts|dev-delete-probe\.(?:ts|mjs)|dev-purge-canary\.mjs|dev-volume-check\.mjs|dev-trial-session\.mjs|(?:dev-)?delete-trial\.mjs|trial-browser\.mjs|size-fixture\.mts)$/,
  /^web\/cloud\/hostrelay\/dev-session\.mjs$/,
  /(?:^|\/)migrations\//,
  /^web\/cloud\/[^/]+\/cloudflare\.config\.ts$/,
  /(?:^|\/)package(?:-lock)?\.json$/,
  /^pnpm-lock\.yaml$/,
  /^\.github\/workflows\/cloud-[^/]+\.yml$/,
  /^\.github\/CODEOWNERS$/,
  /^web\/cloud\/(?:deploy|auto-dev)\//,
  // (the signer: the keys Worker, which will hold the signer's route table the site imports, so it has the same gate as
  // a config change; and the site side of the signer, the SignerGate entrypoint's exports and the share code the
  // signer uses (web/cloud/share/signer.ts: its cookies, session kinds, login and Origin check; server.ts keeps only
  // call sites, so a change to it alone doesn't stop the cycle))
  /^web\/cloud\/keys\//,
  /^web\/cloud\/site\/src\/(?:index|prod|dev)\.ts$/,
  /^web\/cloud\/share\/signer\.ts$/,
  // (the censuses that pin which code reaches the session lookup and the signer gate: a change to either is a change
  // to what the signer's boundary allows)
  /^scripts\/test-session-lookup-census\.mjs$/,
  /^scripts\/test-signer-gate-census\.mjs$/,
];
const SHA = /^[0-9a-f]{40}$/;
// (documentation in the sync paths: a Markdown file, which no build or runtime reads)
export const docOnly = (f) => typeof f === "string" && /\.md$/i.test(f);

// (who may write a baseline: this repository's workflows (the GITHUB_TOKEN's bot), and a person's one seed, which is
// the OLDEST record, with nothing of any creator before it; anyone with write could make a deployment, so a success
// record by anyone else, or a later "seed", is never a baseline)
export const WORKFLOW_CREATOR = "github-actions[bot]";
export const SEED_CREATORS = ["williamstein", "wstein-agents"];
export function baselineOf(records) {
  const list = records ?? [];
  return list.find((r, i) => r.attempt !== true && r.state === "success" && SHA.test(r.cloud ?? "") && SHA.test(r.core ?? "") && Array.isArray(r.migrations_applied) && (r.creator === WORKFLOW_CREATOR || (r.seed === true && SEED_CREATORS.includes(r.creator) && i === list.length - 1))) ?? null;
}

const key = (m) => `${m.name} ${m.sha256}`;

// Adopting a failed rollback (the dispatch input adopt_run, with mode deploy and resume): when this workflow's own
// deploy landed and its automatic rollback didn't, DEV serves this workflow's own version while the baseline is still
// the one before it, so every later prior-state check refuses.  Adoption changes ONLY that identity check: every gate
// (the candidate, drift, sync and its probe, D1, history, the order) is still measured from the real baseline
// (baselineOf), and the success record the adopting deploy writes is the next baseline as any other.  Keyed only to
// this run's own input (decision.deploy.adoption), never to anything a record says about an earlier adoption.
// The adopted run's facts come ONLY from the records the workflow's bot wrote for it: the newest deploy attempt after
// the baseline is the run's (its message, attempt, commits), and a failure record of the run written after that
// attempt has deployed true, halt and outcome "rollback failed" or "restore check failed", or outcome "unknown" WITH its
// deployed_version (recover's "the prior version is live, but this run's version exists": the request that timed out
// may land later, as run 48350159035's did on Dec 9; an unknown record without the version is never adoptable).  Every
// record naming the run must be the bot's.  The version it deployed: plan.mjs reads it from that run's own deploy job log, the run proven
// this repository's cloud-dev.yml on master (a dispatch or the schedule, its commit on master's first-parent line, not
// only a ref named master) with one deploy job (its `after:` line and cf's Current Version ID); the
// failure record's deployed_version (written since recover reports it), when present, must be the same version, and is
// never enough alone.  dev-state.mjs prior then requires the live version to be that one, serving derive(cloud) and a
// stamp with its core.  The recorded commit is pinned first: the attempt and failure records name one cloud and core,
// core is cloud, and cloud is on master's first-parent line (where n is one per commit, so the served n names it) at
// or before the run's own commit.  One exception to "every gate from the real baseline": the D1 inventory is the
// baseline's plus the files the adopted run acknowledged as applied (plan.mjs adoptionFor, adoption.migrations_applied,
// read from that pinned commit), since DEV's D1 has those; a file of it removed or changed since is gone, and stops.
//   adoptionOf(records, run) -> { run_id, run_attempt, message, cloud, core, outcome, deployed_version } | { reason }
export const ADOPTABLE = ["rollback failed", "restore check failed"];
// (outcome "unknown" is adoptable only with deployed_version: plan.mjs then reads the version from the run's log with
//  versionFromLog's "deployed unknown" form, which the record's version must equal; prior still requires it live)
export const ADOPTABLE_WITH_VERSION = ["unknown"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const adoptable = (r) => ADOPTABLE.includes(r.outcome) || (ADOPTABLE_WITH_VERSION.includes(r.outcome) && UUID.test(r.deployed_version ?? ""));
export function adoptionOf(records, run) {
  const refuse = (why) => ({ reason: `adopt_run ${JSON.stringify(run)}: ${why}` });
  if (typeof run !== "string" || !/^[1-9][0-9]{0,19}$/.test(run)) return refuse("isn't a run id");
  const list = records ?? [];
  const base = baselineOf(list);
  if (!base) return refuse("no baseline");
  const newer = list.slice(0, list.indexOf(base));
  const mine = newer.filter((r) => r.run_id === run);
  // (only the workflow's own records: anyone with write could make a deployment that names the run)
  const other = mine.find((r) => r.creator !== WORKFLOW_CREATOR);
  if (other) return refuse(`a record naming the run was written by ${other.creator ?? "nobody"}, not ${WORKFLOW_CREATOR}`);
  // (the newest attempt is what DEV may serve; of a run with several attempts, its newest)
  const at = newer.find((r) => r.attempt === true);
  if (!at || at.run_id !== run) return refuse(`it isn't the newest deploy attempt after the baseline ${base.cloud.slice(0, 8)} (${at ? `that is run ${at.run_id}` : "there is none"})`);
  if (at.state !== "failure" || !SHA.test(at.cloud ?? "") || !SHA.test(at.core ?? "") || !/^[1-9][0-9]*$/.test(at.run_attempt ?? "") || at.message !== `auto-dev run ${run} attempt ${at.run_attempt}`) return refuse("its attempt record isn't a finished failure with this run's message and commits");
  // (its failure record, written after that attempt: deployed, halted, and the rollback or its restore failed, or an
  //  unknown outcome that names the version it deployed)
  const failed = newer.slice(0, newer.indexOf(at)).filter((r) => r.run_id === run && r.attempt !== true && r.state === "failure");
  const f = failed.find((r) => r.deployed === "true" && r.halt === true && adoptable(r));
  if (!f) return refuse(`no failure record of the run after its attempt with deployed true and outcome ${ADOPTABLE.join(" or ")}, or ${ADOPTABLE_WITH_VERSION.join(" or ")} with its deployed_version (${failed.map((r) => `${r.outcome ?? "?"}${r.outcome === "unknown" ? (UUID.test(r.deployed_version ?? "") ? " with version" : " without version") : ""}`).join(", ") || "none"})`);
  if (f.cloud !== at.cloud || f.core !== at.core) return refuse("its failure record's commits aren't its attempt's");
  if (f.deployed_version !== undefined && !UUID.test(f.deployed_version ?? "")) return refuse("its failure record's deployed_version isn't a version id");
  return { run_id: run, run_attempt: at.run_attempt, message: at.message, cloud: at.cloud, core: at.core, outcome: f.outcome, deployed_version: f.deployed_version ?? null };
}

// The halt (dev-auto-deploy r3 §6): a failure record with halt: true (a rollback, a failed or unverified restore, an
// unknown outcome) newer than the newest success stops every automatic cycle until a person clears it, with a
// dispatch whose input resume is true; a stop for one commit (a D1 difference, drift, an unpublished engine) isn't a halt.
// An attempt record (attempt.mjs) without a terminal status halts the same way: its run was lost, timed out or couldn't
// record, so whether its cf deploy landed is unknown (SEC's H2).
export const TERMINAL = new Set(["success", "failure", "error", "inactive"]);
export function haltOf(records) {
  for (const r of records ?? []) {
    if (r.attempt === true) {
      if (!TERMINAL.has(r.state)) return { ...r, outcome: `an attempt with no outcome (${r.state}): its cf deploy may have landed` };
      continue;
    }
    if (r.state === "success") return null;
    if (r.halt === true) return r;
  }
  return null;
}

// The person's acknowledgment of the new migrations (r3 §5): exactly the new files, by full path and sha256, no extras
// or duplicates; never a changed or removed file.  The deploy's D1 step (d1-migrate.mjs) then applies those DEV's D1
// still has pending (one applied by hand already isn't).  null when it holds, else the reason.
export function ackRefusal(ack, pending, gone) {
  if (gone.length) return `changed or removed migration files can't be acknowledged (${gone.join(", ")}): undo the change in core, or bring D1 to the intended state by hand and record a new seed`;
  if (!Array.isArray(ack) || !ack.length) return "no migrations_applied input";
  const keys = ack.map((m) => (m && typeof m === "object" && JSON.stringify(Object.keys(m).sort()) === '["name","sha256"]' && typeof m.name === "string" && /^[0-9a-f]{64}$/.test(m.sha256 ?? "") ? key(m) : null));
  if (keys.includes(null)) return "migrations_applied isn't a list of exactly {name, sha256}";
  if (new Set(keys).size !== keys.length) return "migrations_applied lists a file twice";
  const want = new Set(pending);
  if (keys.length !== want.size || !keys.every((k) => want.has(k))) return `migrations_applied isn't exactly the new files (${pending.join(", ")})`;
  return null;
}

// A person's acknowledgment of drift (the coordinator's ruling (b), Nov 21): the dispatch input ack_drift, a JSON list of
// exactly the drifted files (all of them, nothing else, each once), as the stop's decision lists them in `drift`, after
// that person reviewed each change.  The schedule never acknowledges.  null, or the reason it doesn't acknowledge.
export function driftAckRefusal(ack, drifted) {
  if (!Array.isArray(ack) || !ack.length) return "no ack_drift input";
  if (!ack.every((f) => typeof f === "string" && f.length > 0)) return "ack_drift isn't a list of file paths";
  if (new Set(ack).size !== ack.length) return "ack_drift lists a file twice";
  const want = new Set(drifted);
  if (ack.length !== want.size || !ack.every((f) => want.has(f))) return `ack_drift isn't exactly the drifted files (${drifted.join(", ")})`;
  return null;
}

// A person's acknowledgment of core's sync change (the coordinator's ruling, Nov 26): the dispatch input ack_sync, a JSON list
// of exactly the changed sync files (all of them, nothing else, each once), as the stop's decision lists them in `sync`.
// The schedule never acknowledges.  It doesn't skip the DEV size probe and purge canary: it moves them to right after
// the deploy, against the version deployed (they need it), and a failure there rolls that version back and halts, as
// any failed post-deploy check does.  null, or the reason it doesn't acknowledge.
export function syncAckRefusal(ack, changed) {
  if (!Array.isArray(ack) || !ack.length) return "no ack_sync input";
  if (!ack.every((f) => typeof f === "string" && f.length > 0)) return "ack_sync isn't a list of file paths";
  if (new Set(ack).size !== ack.length) return "ack_sync lists a file twice";
  const want = new Set(changed);
  if (ack.length !== want.size || !ack.every((f) => want.has(f))) return `ack_sync isn't exactly the changed sync files (${changed.join(", ")})`;
  return null;
}

export function decideDeploy({ main, n = null, history = null, ci, records, migrations, drift, syncChanged, enabled = false, event = "schedule", ack = null, ackDrift = null, ackSync = null, resume = false, mode = null, adoption = null, ackVersion = null }) {
  if (!SHA.test(main ?? "")) return { action: "stop", reason: `master's head isn't a commit: ${JSON.stringify(main)}` };
  // (a person's dispatch deploys whatever the switch says; the schedule only with it on)
  const person = event === "workflow_dispatch";
  // (ack_version: a person's dispatch in mode deploy only, one exact version id (a full lowercase uuid, never a prefix
  // or a pattern), never with adopt_run; dev-state.mjs prior compares it with the live id and the baseline's n and stamp)
  if (ackVersion !== null && !(person && mode === "deploy")) return { action: "stop", reason: `ack_version is only for a person's dispatch in mode deploy (event ${event}, mode ${mode ?? "none"})` };
  if (ackVersion !== null && !UUID.test(ackVersion)) return { action: "stop", reason: `ack_version isn't a full version id (a lowercase uuid): ${JSON.stringify(ackVersion)}` };
  if (ackVersion !== null && adoption !== null) return { action: "stop", reason: "ack_version and adopt_run together: one prior-state exception per run" };
  // (adopt_run: adoptionOf's answer, only on a person's dispatch in mode deploy with resume, which clears the halt the
  // failed rollback left; the schedule never adopts)
  if (adoption !== null && !(person && mode === "deploy" && resume === true)) return { action: "stop", reason: `adopt_run is only for a person's dispatch in mode deploy with resume (event ${event}, mode ${mode ?? "none"}, resume ${resume === true})` };
  if (!person && enabled !== true) return { action: "skip", reason: "the automatic deploy is off (web/cloud/deploy/auto-dev.config.json)" };
  if (!ci?.green) return { action: "skip", reason: `master's CI at ${main.slice(0, 8)}: ${ci?.reason ?? "not green"}` };
  const halt = haltOf(records);
  if (halt && !(person && resume === true)) return { action: "skip", reason: `halted since run ${halt.run_id ?? "?"} (${halt.outcome ?? halt.reason ?? "unknown"}): a person clears it (dispatch deploy with resume)` };
  const newest = (records ?? [])[0];
  if (newest && newest.cloud === main && !(person && resume === true)) return { action: "skip", reason: `${main.slice(0, 8)} was already handled (${newest.state}${newest.reason ? `: ${newest.reason}` : ""})` };
  if (adoption !== null && (adoption.reason || !Number.isSafeInteger(adoption.n) || !UUID.test(adoption.version ?? "") || !Array.isArray(adoption.migrations_applied))) return { action: "stop", reason: adoption.reason ?? "adopt_run: the adopted run has no n, version or D1 inventory" };
  const base = baselineOf(records);
  if (!base) return { action: "stop", reason: "no baseline: record the seed (the current DEV) first" };
  // (the release order: n is per commit, so a deploy never goes below what DEV serves; an equal n only for the same
  // commit, a retry. A rollback rolls forward: revert on master and deploy the new head.  The recorded history must
  // still hold: the baseline on master's first-parent line, and its n still its commit's)
  if (history?.ok !== true) return { action: "stop", reason: `master's history doesn't hold the records: ${history?.reason ?? "unknown"}` };
  if (!Number.isSafeInteger(n) || n < 1) return { action: "stop", reason: `no release n for ${main.slice(0, 8)}: ${JSON.stringify(n)}` };
  if (Number.isSafeInteger(base.n) && (n < base.n || (n === base.n && base.cloud !== main))) return { action: "stop", reason: `release n ${n} isn't above DEV's n ${base.n} (${base.cloud.slice(0, 8)}): a deploy never goes back; revert on master and deploy the new head` };
  // (adopted: DEV serves the adopted run's n, so a deploy never goes below that either)
  if (adoption !== null && (n < adoption.n || (n === adoption.n && adoption.cloud !== main))) return { action: "stop", reason: `release n ${n} isn't above the adopted run's n ${adoption.n} (${adoption.cloud.slice(0, 8)}), which DEV serves: a deploy never goes back` };
  // (D1's inventory: the baseline's; adopted, the baseline's plus what the adopted run acknowledged, which DEV's D1 has)
  const want = new Set((migrations ?? []).map(key)), have = new Set((adoption !== null ? adoption.migrations_applied : base.migrations_applied).map(key));
  const pending = [...want].filter((m) => !have.has(m)), gone = [...have].filter((m) => !want.has(m));
  let acknowledged = false;
  if (pending.length || gone.length) {
    const why = person && ack !== null ? ackRefusal(ack, pending, gone) : "no acknowledgment";
    if (why) return { action: "stop", reason: `D1: migration files differ from the baseline's${adoption !== null ? ` (with run ${adoption.run_id}'s acknowledged files)` : ""} (new or changed: ${pending.join(", ") || "none"}; gone: ${gone.join(", ") || "none"}): ${why}; a person's dispatch names them (migrations_applied), and the deploy applies those DEV's D1 still has pending (d1-migrate.mjs)` };
    acknowledged = true;
  }
  const drifted = (drift ?? []).filter((f) => DRIFT.some((re) => re.test(f)));
  if (drifted.length) {
    const why = person && ackDrift !== null ? driftAckRefusal(ackDrift, drifted) : null;
    if (!(person && ackDrift !== null) || why) return { action: "stop", reason: `changed since the baseline ${base.cloud.slice(0, 8)}, for a person: ${drifted.slice(0, 10).join(", ")}${drifted.length > 10 ? ", ..." : ""}${why ? `: ${why}` : ""}`, drift: drifted };
  }
  const syncCode = (syncChanged ?? []).filter((f) => !docOnly(f));
  if (syncCode.length) {
    const why = person && ackSync !== null ? syncAckRefusal(ackSync, syncCode) : null;
    if (!(person && ackSync !== null) || why) return { action: "stop", reason: `the sync protocol changed ${syncCode.slice(0, 5).join(", ")}${syncCode.length > 5 ? ", ..." : ""}: the DEV size probe and purge canary are needed${why ? `: ${why}` : ""}`, sync: syncCode };
  }
  const probe = syncCode.length > 0;
  return { ...(probe ? { probe: true, sync: syncCode } : {}), action: "deploy", reason: `deploy ${main.slice(0, 8)} over the baseline ${base.cloud.slice(0, 8)}${base.seed ? " (the seed)" : ""}${adoption !== null ? `, adopting run ${adoption.run_id}'s live deploy (${adoption.version}, ${adoption.outcome === "unknown" ? "its outcome unknown when it ran" : `its ${adoption.outcome}`}) for the prior-state check` : ""}${acknowledged ? `, with ${pending.length} migration(s) acknowledged as applied` : ""}${drifted.length ? `, with ${drifted.length} drifted file(s) acknowledged` : ""}${halt ? ", resuming after the halt" : ""}${probe ? `, with ${syncCode.length} sync file(s) acknowledged: the DEV size probe and purge canary run after it` : ""}` };
}

// ---- the compat floor's deploy gate (plan force-reload r7.2 §2; cloud PR A census r3 §6): a release with n < C is
// never deployed, so a rollback below C needs its own reviewed transition.  C is read from the SERVED site's public
// GET /api/client-floor, with no credential; anything but a 200 with the closed integer shape is a STOP (fail closed),
// and the value read goes in the deploy log.
// BINDING (Q-A4, the coordinator): this read is an acceptable gate ONLY while Raise is dormant (POST /api/admin/client-floor
// answers 503 and no production code raises C).  Activating Raise needs an authoritative fresh C and raise/deploy
// serialization, as its own reviewed step.
const FLOOR_KEYS = ["compat", "reload", "reload_effective", "served"];
const nat = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 2 ** 31 - 1;

/** The served site's floors: {ok: true, floors} or {ok: false, reason} (a STOP). `fetchImpl` for tests. */
export async function readFloors(origin, fetchImpl = fetch) {
  let r;
  try {
    r = await fetchImpl(new URL("/api/client-floor", origin), { headers: { accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    return { ok: false, reason: `GET ${origin}/api/client-floor failed: ${String(e?.message ?? e).slice(0, 120)}` };
  }
  if (r.status !== 200) return { ok: false, reason: `GET ${origin}/api/client-floor answered ${r.status}, not 200: a STOP for a person` };
  let b;
  try { b = await r.json(); } catch { return { ok: false, reason: "the served floors aren't JSON" }; }
  if (!b || typeof b !== "object" || JSON.stringify(Object.keys(b).sort()) !== JSON.stringify(FLOOR_KEYS) || !FLOOR_KEYS.every((k) => nat(b[k]))) return { ok: false, reason: `the served floors aren't {compat, reload, reload_effective, served} of safe integers: ${JSON.stringify(b).slice(0, 200)}` };
  return { ok: true, floors: b };
}

/** n ≥ C, or the reason it's refused.  `release`: {n, core} of the artifact; `floors`: readFloors()'s. */
export function checkCompat({ release, floors }) {
  if (!release || !Number.isSafeInteger(release.n) || release.n < 1) return { ok: false, reason: `the release has no registered n (${JSON.stringify(release)}): a build outside the registry is never deployed` };
  if (release.n < floors.compat) return { ok: false, reason: `release n ${release.n} is below the compat floor C ${floors.compat}: a rollback below C needs its own reviewed transition` };
  return { ok: true, reason: `release n ${release.n} ≥ C ${floors.compat} (served ${floors.served})` };
}

/**
 * The deploy procedure's compat gate (census r3 §6; the coordinator's ruling): the served site's public floors read and
 * logged, then the release checked against C.  Run by cloud-dev.yml's deploy job before anything is published or
 * deployed, and by the supervised DEV/PROD deploy script.  Answers { code, line }: 0 PASS; 1 REFUSE (n < C, or the floors
 * couldn't be read: any non-200, a 404 included, a malformed body, unreachable); 64 usage.  There is no automatic
 * exemption for a 404: a pre-PR-A Worker's first deploy is a supervised step, recorded by hand.
 *   node web/cloud/deploy/gates.mjs compat <site-origin> <n>
 */
export async function compatGate(origin, nText, fetchImpl = fetch) {
  const n = /^[1-9][0-9]{0,9}$/.test(String(nText ?? "")) ? Number(nText) : NaN;
  if (!/^https:\/\/[a-z0-9.-]+$/.test(String(origin ?? "")) || !Number.isSafeInteger(n)) return { code: 64, line: "usage: node web/cloud/deploy/gates.mjs compat <https://site-origin> <n >= 1>" };
  const f = await readFloors(origin, fetchImpl);
  if (!f.ok) return { code: 1, line: `compat gate REFUSE ${origin} n=${n}: ${f.reason}` };
  const c = checkCompat({ release: { n }, floors: f.floors });
  const { compat, reload, reload_effective, served } = f.floors;
  return { code: c.ok ? 0 : 1, line: `compat gate ${c.ok ? "PASS" : "REFUSE"} ${origin}: C=${compat} reload=${reload} reload_effective=${reload_effective} served=${served} n=${n}: ${c.reason}` };
}

/**
 * The release a built artifact serves: its RELEASE.json ({n, core}, written by build-release.sh from the pair it appended
 * to the Worker), listed in its MANIFEST.json with that hash and size, the MANIFEST's core the same.  { ok, release } or
 * { ok: false, reason }.
 */
export function artifactRelease(dir) {
  let m, b;
  try {
    m = JSON.parse(readFileSync(join(dir, "MANIFEST.json"), "utf8"));
    b = readFileSync(join(dir, "RELEASE.json"));
  } catch (e) {
    return { ok: false, reason: `the artifact's MANIFEST.json or RELEASE.json can't be read: ${String(e?.message ?? e).slice(0, 120)}` };
  }
  const e = m?.files?.["RELEASE.json"];
  if (!e || e.size !== b.length || e.sha256 !== createHash("sha256").update(b).digest("hex")) return { ok: false, reason: "RELEASE.json isn't the one the artifact's MANIFEST lists" };
  let r;
  try { r = JSON.parse(b.toString("utf8")); } catch { return { ok: false, reason: "RELEASE.json isn't JSON" }; }
  if (!r || JSON.stringify(Object.keys(r).sort()) !== '["core","n"]' || !Number.isSafeInteger(r.n) || r.n < 1 || !SHA.test(r.core)) return { ok: false, reason: `RELEASE.json isn't {n >= 1, core}: ${b.toString("utf8").slice(0, 120)}` };
  if (r.core !== m.core) return { ok: false, reason: `RELEASE.json's core ${r.core} isn't the MANIFEST's ${m.core}` };
  return { ok: true, release: r };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, origin, a, b] = process.argv.slice(2);
  let r;
  if (cmd !== "compat") r = { code: 64, line: "usage: node web/cloud/deploy/gates.mjs compat <https://site-origin> (<n> | --artifact <dir>)" };
  else if (a === "--artifact") {
    const rel = artifactRelease(b ?? "");
    if (!rel.ok) r = { code: 1, line: `compat gate REFUSE ${origin}: ${rel.reason}` };
    else {
      console.log(`compat gate: the artifact's release n ${rel.release.n}, core ${rel.release.core}`);
      r = await compatGate(origin, String(rel.release.n));
    }
  } else r = await compatGate(origin, a);
  console.log(r.line);
  process.exit(r.code);
}
