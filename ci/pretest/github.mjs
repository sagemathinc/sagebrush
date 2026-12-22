// The pretest service's one GitHub write (design: the pretest service, §4 "The GitHub App" and C4; the coordinator's
// ruling for step 1): a completed check run named `pretest` on the head the controller measured, with the measurement
// as its text.  It posts nothing else: no status, no comment.  Its conclusion (conclusionOf): success only for green,
// failure for every other outcome (red, infra, conflict, rights, error), so it can gate as a required check; neutral
// only in shadow mode, ci/pretest/app.json's explicit "shadow": true, which must never be a required check (GitHub
// counts neutral as passing for a required one).
//
// The credential path, all on the controller and never logged or stored:
//   1. an App JWT (RS256), signed by Cloud KMS asymmetricSign with the App's key, which never leaves KMS; the call
//      uses the controller's own service-account token (vm.mjs's metadataToken);
//   2. an installation token for this repository only, narrowed to checks: write, minted per post;
//   3. one POST to the check-runs API.
// C4: the title and summary are built only from the controller's own words: job names from its plan (re-checked
// against the job-name form here), its outcomes, counts, SHAs and times.  Nothing a worker wrote reaches GitHub.
import { createHash } from "node:crypto";

export const OWNER = "sagemathinc";
export const REPO = "sagebrush";
// (the key's version: ci/pretest/app.json's kms_key_version, 1 when it names none: a rotated key is a reviewed change
//  to that non-secret file, never an edit on the controller)
export const kmsKey = (version = 1) => {
  if (!Number.isSafeInteger(version) || version < 1 || version > 9999) throw new Error("the KMS key version is 1 to 9999");
  return `projects/sagebrush-pretest/locations/us-central1/keyRings/pretest/cryptoKeys/github-app/cryptoKeyVersions/${version}`;
};
export const KMS_KEY = kmsKey(1);
const API = "https://api.github.com";
const KMS = "https://cloudkms.googleapis.com/v1";
const SHA = /^[0-9a-f]{40}$/;
const JOB = /^[a-z0-9][a-z0-9-]*(\.[0-9]{1,4}\+?)?$/;  // (a job, or a unit of one: name.i, name.i+)
const OUTCOMES = ["green", "red", "infra", "conflict", "rights", "error"];
const STATUSES = ["pass", "fail", "missing"];
const SUMMARY_MAX = 4000;
// (gating: never neutral; anything but green, an outcome this module doesn't know included, is a failure)
export const conclusionOf = (outcome, shadow) => (shadow === true ? "neutral" : outcome === "green" ? "success" : "failure");

const b64url = (b) => Buffer.from(b).toString("base64url");
// (this module's own failures say only a fixed text and a status; anything else, a JSON parse error say, can quote
//  the response, so only its class is ever logged: Codex on #3717)
class PostError extends Error {}
const failWhy = (e) => (e instanceof PostError ? e.message : `${e?.name ?? "error"}`).replace(/[^\x20-\x7e]/g, "?").slice(0, 80);
const json = async (r, what) => { try { return await r.json(); } catch { throw new PostError(`${what}: unreadable response`); } };

// ---- the check run's text, from the controller's line only (C4)
export function checkText(line, { shadow = false } = {}) {
  const outcome = OUTCOMES.includes(line?.outcome) ? line.outcome : "error";
  const short = (s) => (SHA.test(String(s)) ? String(s).slice(0, 8) : "?");
  // (every job counts, and the counts come first, so they always fit; names are listed whole within what's left of
  //  the 4000-character summary, failures then missing, and any that don't fit are counted: Codex on #3717)
  const jobs = Object.entries(line?.jobs ?? {}).filter(([n, s]) => JOB.test(n) && STATUSES.includes(s));
  const by = (s) => jobs.filter(([, x]) => x === s).map(([n]) => n);
  const mins = Number.isFinite(line?.wall_seconds) ? `, ${Math.round(line.wall_seconds / 60)} min` : "";
  const title = outcome === "conflict" ? `measured: conflicts with master ${short(line.master)}`
    : `measured: ${outcome} vs master ${short(line.master)}, ${jobs.length} jobs${mins}`;
  const lines = [
    ...(shadow
      ? ["Pretest shadow: a measurement only, posted as neutral. It is meant to be informational; it must not be made a required",
        "check, since GitHub counts neutral as passing for a required check."]
      : ["Pretest: success only when every job passed on the merged tree; any other outcome (red, infra, conflict, error) is a failure."]),
    "",
    `- master: ${short(line?.master)}; head: ${short(line?.head)}; merged tree: ${short(line?.tree)}`,
    `- outcome: ${outcome}`,
  ];
  if (Number.isFinite(line?.vm_minutes)) lines.push(`- VM-minutes: ${line.vm_minutes}`);
  lines.push(`- jobs: ${by("fail").length} fail, ${by("missing").length} missing, ${by("pass").length} pass`);
  // (the shards' engine builds: their digests, hex only, as the controller checked them; two different ones made it red)
  const eng = Array.isArray(line?.engine_digests) ? line.engine_digests.filter((e) => Number.isInteger(e?.shard) && e.shard >= 0 && e.shard < 64) : [];
  if (eng.length) {
    const full = (d) => (typeof d === "string" && /^[0-9a-f]{64}$/.test(d) ? d : null);
    const hex = (d) => full(d)?.slice(0, 16) ?? "none";
    // (compared whole: two digests that share their first 16 hex digits still differ)
    const ds = new Set(eng.filter((e) => e.ok === true && full(e.digest)).map((e) => e.digest));
    lines.push(ds.size === 1 && eng.every((e) => e.ok === true && full(e.digest))
      ? `- engine builds: ${eng.length} shards, one digest ${hex([...ds][0])}`
      : `- engine builds: ${eng.map((e) => `shard ${e.shard} ${e.ok === true ? hex(e.digest) : "failed"}`).join(", ")}${ds.size > 1 ? " (differ: red)" : ""}`);
  }
  // (shards that ran well over their planned weight (#6275): numbers only, as the controller measured them)
  const over = Array.isArray(line?.over_weight) ? line.over_weight.filter((o) => Number.isInteger(o?.shard) && o.shard >= 0 && o.shard < 64 && Number.isFinite(o.weight) && Number.isFinite(o.minutes)).slice(0, 16) : [];
  if (over.length) lines.push(`- over plan: ${over.map((o) => `shard ${o.shard} ${o.minutes} min vs weight ${o.weight} GitHub-min`).join(", ")} (durations.json may be out of date)`);
  let room = SUMMARY_MAX - lines.join("\n").length;
  for (const s of ["fail", "missing"]) {
    const xs = by(s);
    if (!xs.length) continue;
    const head = `\n- ${s}: `, more = (k) => ` and ${k} more`;
    let shown = 0, text = "";
    // (a name is listed only if it, and a notice for the rest, still fit)
    for (const n of xs) {
      const next = (shown ? text + ", " : text) + n;
      const rest = xs.length - shown - 1;
      if (head.length + next.length + (rest ? more(rest).length : 0) > room) break;
      text = next; shown++;
    }
    const line = shown ? `${head.slice(1)}${text}${shown < xs.length ? more(xs.length - shown) : ""}` : `- ${s}: ${xs.length} not listed (no room)`;
    if (line.length + 1 > room) break;
    lines.push(line); room -= line.length + 1;
  }
  return { title: title.slice(0, 200), summary: lines.join("\n") };
}

// ---- the App JWT, signed in KMS
export async function appJwt({ appId, sign, now = Date.now }) {
  if (!/^[1-9][0-9]{0,11}$/.test(String(appId))) throw new Error("the App id is a number");
  const t = Math.floor(now() / 1000);
  const input = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({ iat: t - 60, exp: t + 540, iss: String(appId) }))}`;
  const sig = await sign(createHash("sha256").update(input).digest());
  return `${input}.${b64url(sig)}`;
}

// sign(digest) -> signature bytes, by KMS asymmetricSign as the controller's service account
export function kmsSigner({ token, fetch: f = fetch, key = KMS_KEY }) {
  return async (digest) => {
    const r = await f(`${KMS}/${key}:asymmetricSign`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ digest: { sha256: Buffer.from(digest).toString("base64") } }),
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status !== 200) throw new PostError(`KMS asymmetricSign ${r.status}`);
    const j = await json(r, "KMS asymmetricSign");
    if (typeof j?.signature !== "string") throw new PostError("KMS asymmetricSign: no signature");
    return Buffer.from(j.signature, "base64");
  };
}

const gh = (f, method, path, auth, body) =>
  f(`${API}${path}`, {
    method,
    headers: { Authorization: auth, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "sagebrush-pretest", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });

// An installation token for this repository only, with checks: write only.  installationId: app.json's, when it names
// one: an installation that isn't it is refused, never used
export async function installationToken({ jwt, fetch: f = fetch, installationId = null }) {
  const i = await gh(f, "GET", `/repos/${OWNER}/${REPO}/installation`, `Bearer ${jwt}`);
  if (i.status !== 200) throw new PostError(`installation ${i.status}`);
  const id = (await json(i, "installation"))?.id;
  if (!Number.isSafeInteger(id)) throw new PostError("installation: no id");
  if (installationId != null && id !== Number(installationId)) throw new PostError("installation: not app.json's");
  const t = await gh(f, "POST", `/app/installations/${id}/access_tokens`, `Bearer ${jwt}`, { repositories: [REPO], permissions: { checks: "write" } });
  if (t.status !== 201) throw new PostError(`access token ${t.status}`);
  const token = (await json(t, "access token"))?.token;
  if (typeof token !== "string" || !/^[A-Za-z0-9_.-]{1,4096}$/.test(token)) throw new PostError("access token: none or malformed");
  return token;
}

// ---- a train's check run (ci/pretest/train.mjs): in progress from its start, updated as each lane finishes, then
// completed, neutral, with the controller's whole line as raw JSON in output.text for the train's lander.  The line is
// the controller's own (C4): its plan's names, its outcomes, counts, SHAs and times; nothing a worker wrote.
export const TEXT_MAX = 60_000;
export function trainCheck(id, line, { done = null, of = null, shadow = false } = {}) {
  const tid = String(id).replace(/[^A-Za-z0-9._-]/g, "?").slice(0, 100);
  if (done != null) {
    return { title: `train ${tid}: running, ${done} of ${of} lanes done`.slice(0, 200), summary: `Train ${tid}: in progress (${done} of ${of} lanes done).` };
  }
  const { title, summary } = checkText(line, { shadow });
  let text = JSON.stringify(line);
  // (too long for the field: the jobs' map is dropped, never the outcome; the summary still counts every job)
  if (text.length > TEXT_MAX) text = JSON.stringify({ ...line, jobs: {}, seconds: {}, truncated: true });
  if (text.length > TEXT_MAX) text = JSON.stringify({ v: line.v, train: line.train, head: line.head, master: line.master, outcome: line.outcome, partial: line.partial !== false, truncated: true });
  const part = line.partial === true ? " (partial: Train-Jobs only)" : "";
  return { title: `train ${tid}${part}: ${title}`.slice(0, 200), summary: `Train ${tid}${part}.\n${summary}`, text };
}

// One write to a check run: a new one (id null: POST, -> its id) or an update (PATCH, -> the id), or null with only a
// status logged when GitHub didn't take it
export async function checkRun(id, body, { appId, installationId = null, sign, fetch: f = fetch, now = Date.now, log = console.log, what = "check" }) {
  try {
    const token = await installationToken({ jwt: await appJwt({ appId, sign, now }), fetch: f, installationId });
    const r = id == null
      ? await gh(f, "POST", `/repos/${OWNER}/${REPO}/check-runs`, `token ${token}`, { name: "pretest", ...body })
      : await gh(f, "PATCH", `/repos/${OWNER}/${REPO}/check-runs/${Number(id)}`, `token ${token}`, body);
    if (r.status !== (id == null ? 201 : 200)) {
      log(`pretest ${what}: not posted (HTTP ${Number(r.status)})`);
      return null;
    }
    if (id != null) return id;
    const got = (await json(r, "check run"))?.id;
    if (!Number.isSafeInteger(got)) throw new PostError("check run: no id");
    return got;
  } catch (e) {
    log(`pretest ${what}: not posted (${failWhy(e)})`);
    return null;
  }
}

// One completed check run on the measured head, its conclusion conclusionOf(outcome, shadow).  -> true when GitHub took
// it; false (with only a status logged) when not
export async function postCheck(line, { appId, installationId = null, shadow, sign, fetch: f = fetch, now = Date.now, log = console.log }) {
  if (typeof shadow !== "boolean") throw new Error("postCheck: shadow is true or false");
  if (!SHA.test(String(line?.head))) return false;
  try {
    const token = await installationToken({ jwt: await appJwt({ appId, sign, now }), fetch: f, installationId });
    const { title, summary } = checkText(line, { shadow });
    const r = await gh(f, "POST", `/repos/${OWNER}/${REPO}/check-runs`, `token ${token}`, {
      name: "pretest", head_sha: line.head, status: "completed", conclusion: conclusionOf(line.outcome, shadow),
      completed_at: new Date(now()).toISOString(), output: { title, summary },
    });
    if (r.status !== 201) {
      log(`pretest check on PR ${Number(line.pr) || "?"}: not posted (HTTP ${Number(r.status)})`);
      return false;
    }
    return true;
  } catch (e) {
    log(`pretest check on PR ${Number(line.pr) || "?"}: not posted (${failWhy(e)})`);
    return false;
  }
}
