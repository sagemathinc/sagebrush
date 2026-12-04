#!/usr/bin/env node
// Is master itself red?  Run after every completed run of ci.yml on a merge group or the nightly schedule
// (.github/workflows/queue-health.yml, workflow_run), it keeps one open issue per red job, labelled master-red, so the
// queue's hold (QUEUE_HOLD, set and cleared from these issues by scripts/queue-health-apply.mjs; ci.yml's changes job)
// stops groups failing master's own breakage one after another (the failure note, Dec 1 2026: 4 innocent entries in
// an hour).
// A job is red when (a) two failed merge_group runs on the same base, with disjoint sets of pull requests, both
// failed it; or (b) the latest nightly run failed it and this group's base is that night's commit or at most
// NIGHTLY_AHEAD commits after it.  A queue tested commit's master push runs no tests, so those two are master's own
// results.  The issue clears (closes) when a merge_group or nightly run on a newer master passes the job.  A group the
// hold stopped adds its pull requests to the oldest open issue's held list, which apply queues again once all clear.
// Each issue carries a machine-readable block (BLOCK_START ... BLOCK_END, JSON): job, base, runs, held, cleared.
// Reads with the run's token (actions: read); writes only issues and their master-red label (issues: write).
//   health({ api, repo, runId, now }) -> [action strings]
//   node scripts/queue-health.mjs   (env GH_TOKEN, GITHUB_REPOSITORY, WORKFLOW_RUN_ID; GITHUB_API_URL)
import { pathToFileURL } from "node:url";

export const LABEL = "master-red";
export const WORKFLOW = ".github/workflows/ci.yml";
export const HOLD_STEP = "queue hold (master is red)";
export const BLOCK_START = "<!-- queue-health v1";
export const BLOCK_END = "-->";
export const NIGHTLY_AHEAD = 50;
// (merge_group runs looked at for signal (a): the last ones, within this many hours)
export const WINDOW_HOURS = 12;
// (pages of 100 failed queue runs read when reconciling held groups; a full last page stops the pass before writing)
export const MAX_RUN_PAGES = 10;
const SHA = /^[0-9a-f]{40}$/;
// (jobs that say nothing of master by themselves: the summary fails whenever another job does)
const NOT_SIGNALS = new Set(["ci"]);

export const titleFor = (job) => `Master is red: ${job}`;

// An issue's provenance (GraphQL: author, editor and the body's whole edit history): it may be read only when the bot
// wrote it and every edit since was the bot's.  A person's edit to the block (say, a pull request added to held) would
// otherwise be saved again by the bot, the bot then its last editor, and queued by apply (SEC H1 on #3331): so an
// issue anyone else touched is never read, rewritten or trusted, on either side.  More than 100 edits: not trusted.
export const PROVENANCE_QUERY = "query($o:String!,$n:String!,$i:Int!){repository(owner:$o,name:$n){issue(number:$i){author{login} editor{login} userContentEdits(first:100){totalCount nodes{editor{login}}}}}}";
const BOT_LOGINS = new Set(["github-actions", "github-actions[bot]"]);
export function botOnly(issue) {
  if (!issue || !BOT_LOGINS.has(issue.author?.login)) return false;
  if (issue.editor && !BOT_LOGINS.has(issue.editor.login)) return false;
  const edits = issue.userContentEdits;
  if (!edits || !Array.isArray(edits.nodes) || edits.totalCount > 100 || edits.nodes.length !== edits.totalCount) return false;
  return edits.nodes.every((e) => BOT_LOGINS.has(e?.editor?.login));
}

// The block's JSON, or null when the body has none or it isn't exactly the shape written here
export function parseBlock(body) {
  const s = String(body ?? "");
  const i = s.indexOf(BLOCK_START);
  if (i < 0) return null;
  const j = s.indexOf(BLOCK_END, i + BLOCK_START.length);
  if (j < 0) return null;
  let b;
  try {
    b = JSON.parse(s.slice(i + BLOCK_START.length, j));
  } catch {
    return null;
  }
  const ints = (a) => Array.isArray(a) && a.every((x) => Number.isSafeInteger(x) && x > 0);
  if (b?.v !== 1 || typeof b.job !== "string" || !/^[\w .()/-]{1,100}$/.test(b.job) || !SHA.test(b.base ?? "") || !ints(b.runs) || !ints(b.held)) return null;
  if (b.cleared !== null && !(Number.isSafeInteger(b.cleared?.run) && typeof b.cleared?.at === "string" && SHA.test(b.cleared?.sha ?? "") && SHA.test(b.cleared?.base ?? ""))) return null;
  return { v: 1, job: b.job, base: b.base, runs: b.runs, held: b.held, cleared: b.cleared ?? null };
}

export function renderBody(block, repo) {
  const held = block.held.length ? block.held.map((n) => `#${n}`).join(", ") : "none yet";
  const runs = block.runs.map((r) => `- https://github.com/${repo}/actions/runs/${r}`).join("\n");
  return [
    `Master fails \`${block.job}\` by itself: merge queue groups that share only master's commit ${block.base.slice(0, 12)} fail it, or so did the nightly run.`,
    "",
    "While this issue is open the merge queue is held: a group fails at once, unless every pull request in it has the `master-fix` label. Label the fix `master-fix` and queue it.",
    block.cleared ? `\nCleared by run ${block.cleared.run} at ${block.cleared.at}: a newer master passes \`${block.job}\`.` : "",
    "",
    "Runs:",
    runs,
    "",
    `Held pull requests, to be queued again once master is green: ${held}`,
    "",
    `${BLOCK_START}\n${JSON.stringify(block)}\n${BLOCK_END}`,
  ].join("\n");
}

export async function health({ api, repo, runId, now = new Date() }) {
  const out = [];
  const run = await api("GET", `/repos/${repo}/actions/runs/${runId}`);
  if (run?.path !== WORKFLOW || run?.repository?.full_name !== repo || run?.status !== "completed" || !SHA.test(run?.head_sha ?? "")) return ["not a completed ci.yml run of this repository"];
  if (run.event !== "merge_group" && run.event !== "schedule") return [`a ${run.event} run: nothing to do`];
  const jobsOf = async (id) => {
    const all = [];
    for (let page = 1; page <= 10; page++) {
      const b = await api("GET", `/repos/${repo}/actions/runs/${id}/jobs?filter=latest&per_page=100&page=${page}`);
      const list = Array.isArray(b?.jobs) ? b.jobs : [];
      all.push(...list);
      if (list.length < 100) break;
    }
    return all;
  };
  const jobs = await jobsOf(runId);
  // (a run the hold stopped: its changes job failed at the hold step; it says nothing of master)
  const heldStopped = (js) => {
    const c = js.find((j) => j?.name === "changes");
    return c?.conclusion === "failure" && (c.steps ?? []).some((st) => st?.name === HOLD_STEP && st?.conclusion === "failure");
  };
  const failedNames = (js) => new Set(js.filter((j) => j?.conclusion === "failure" || j?.conclusion === "timed_out").map((j) => String(j.name)).filter((n) => !NOT_SIGNALS.has(n)));
  const passedNames = (js) => new Set(js.filter((j) => j?.conclusion === "success").map((j) => String(j.name)));
  // (the open master-red issues, written by this workflow's bot only: anything else with the label is ignored)
  const open = [];
  for (let page = 1; page <= 10; page++) {
    const list = await api("GET", `/repos/${repo}/issues?state=open&labels=${LABEL}&per_page=100&page=${page}`);
    for (const i of Array.isArray(list) ? list : []) {
      if (i?.pull_request || i?.user?.login !== "github-actions[bot]") continue;
      const block = parseBlock(i.body);
      if (!block || i.title !== titleFor(block.job)) continue;
      const [owner, name] = repo.split("/");
      const g = await api("POST", "/graphql", { query: PROVENANCE_QUERY, variables: { o: owner, n: name, i: i.number } });
      if (!botOnly(g?.data?.repository?.issue)) continue;
      open.push({ number: i.number, created_at: i.created_at ?? "", block });
    }
    if (!Array.isArray(list) || list.length < 100) break;
  }
  // (the recently cleared issues, same provenance rule: evidence from a base before a clear is stale, TESTS-R1 on #3331:
  // a slow group on the old base finishing after the fix cleared the hold mustn't open it again)
  const clearedRecently = [];
  {
    const since = new Date(now.getTime() - 2 * WINDOW_HOURS * 3600_000).toISOString();
    const [owner, name] = repo.split("/");
    const list = await api("GET", `/repos/${repo}/issues?state=closed&labels=${LABEL}&per_page=100&since=${since}`);
    for (const i of Array.isArray(list) ? list : []) {
      if (i?.pull_request || i?.user?.login !== "github-actions[bot]") continue;
      const block = parseBlock(i.body);
      if (!block?.cleared || i.title !== titleFor(block.job)) continue;
      const g = await api("POST", "/graphql", { query: PROVENANCE_QUERY, variables: { o: owner, n: name, i: i.number } });
      if (botOnly(g?.data?.repository?.issue)) clearedRecently.push({ number: i.number, created_at: i.created_at ?? "", closed_at: i.closed_at ?? "", block });
    }
  }
  const save = async (issue, block, comment) => {
    await api("PATCH", `/repos/${repo}/issues/${issue}`, { body: renderBody(block, repo) });
    if (comment) await api("POST", `/repos/${repo}/issues/${issue}/comments`, { body: comment });
  };
  // A group's base (where it left master) and pull requests (its squash commits' "(#N)"), or null
  const groups = new Map();
  const groupOf = async (r) => {
    if (groups.has(r.id)) return groups.get(r.id);
    let g = null;
    try {
      const c = await api("GET", `/repos/${repo}/compare/${encodeURIComponent(r.head_branch?.split("/")[1] ?? "master")}...${r.head_sha}`);
      const prs = (c?.commits ?? []).map((x) => /\(#([1-9][0-9]*)\)$/.exec(String(x?.commit?.message ?? "").split("\n")[0].trim())?.[1]).map(Number);
      if (SHA.test(c?.merge_base_commit?.sha ?? "") && prs.length && prs.every((n) => n > 0)) g = { base: c.merge_base_commit.sha, prs };
    } catch {
      g = null;
    }
    groups.set(r.id, g);
    return g;
  };
  // Where a commit leaves master (itself, once it is master's): the base a clear happened on, or null
  const masterBase = async (sha) => {
    try {
      const c = await api("GET", `/repos/${repo}/compare/master...${sha}`);
      return SHA.test(c?.merge_base_commit?.sha ?? "") ? c.merge_base_commit.sha : null;
    } catch {
      return null;
    }
  };
  // The held groups, scanned BEFORE this pass writes anything (TESTS on #3331): every failed queue run since the earliest
  // open or recently cleared incident opened, all pages up to MAX_RUN_PAGES; a scan that fills its last page stops the
  // pass here, with nothing written (no clear, no close), so an incident never closes with held groups unrecorded.
  // (every timestamp it attributes by must be read, or the pass stops here too: SEC on #3331)
  const ISO_SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
  // (the shape, and a real instant: it parses, and round-trips to the same date and time, so 25:00 or Feb 30 is
  // refused, never a NaN that compares false with everything: Codex on #3331)
  const ISO = { test: (x) => ISO_SHAPE.test(x) && Number.isFinite(Date.parse(x)) && new Date(Date.parse(x)).toISOString().slice(0, 19) === x.slice(0, 19) };
  const incidents = [...open, ...clearedRecently];
  const heldRuns = [];
  if (incidents.length) {
    if (incidents.some((x) => !ISO.test(x.created_at ?? ""))) throw new Error("an incident's creation time can't be read: held groups can't be attributed; nothing written");
    // (a closed incident's close time too: without it an old incident would look open and take a later held group,
    // SEC on #3331; an open one has none)
    if (clearedRecently.some((x) => !ISO.test(x.closed_at ?? ""))) throw new Error("a closed incident's close time can't be read: held groups can't be attributed; nothing written");
    const since = incidents.map((x) => x.created_at).sort()[0];
    const runs = [];
    for (let page = 1; ; page++) {
      if (page > MAX_RUN_PAGES) throw new Error(`more than ${MAX_RUN_PAGES * 100} failed queue runs since the incident opened: held groups can't all be read; nothing written`);
      const r = await api("GET", `/repos/${repo}/actions/workflows/ci.yml/runs?event=merge_group&status=failure&per_page=100&page=${page}&created=%3E%3D${since}`);
      if (!Array.isArray(r?.workflow_runs)) throw new Error("the failed queue runs can't be read: held groups unknown; nothing written");
      const list = r.workflow_runs;
      runs.push(...list);
      if (list.length < 100) break;
    }
    if (run.event === "merge_group" && run.conclusion === "failure" && !runs.some((r) => r?.id === run.id)) runs.push(run);
    for (const r of runs) {
      if (r?.path !== WORKFLOW || r?.repository?.full_name !== repo || !SHA.test(r?.head_sha ?? "")) continue;
      if (!heldStopped(r.id === run.id ? jobs : await jobsOf(r.id))) continue;
      if (!ISO.test(r.created_at ?? "")) throw new Error(`held run ${r.id}'s creation time can't be read: nothing written`);
      const rg = await groupOf(r);
      if (!rg) throw new Error(`held run ${r.id}'s pull requests can't be read: nothing written`);
      heldRuns.push({ created_at: r.created_at, prs: rg.prs });
    }
  }
  // Is `newer` strictly after `older` on master's history?
  const after = async (older, newer) => {
    if (older === newer) return false;
    try {
      const c = await api("GET", `/repos/${repo}/compare/${older}...${newer}`);
      return c?.status === "ahead" && c?.behind_by === 0;
    } catch {
      return false;
    }
  };

  // Held groups, reconciled on EVERY pass (Codex/SEC on #3331): queue-health.yml's one concurrency group keeps only the
  // newest pending run, so a held group's own pass may never run; every later pass, held or not, records every group
  // the hold stopped since the current incident's issue opened, idempotently, onto that issue (the oldest open one, or
  // the latest cleared one, whose held pull requests apply queues again).  All failed queue runs since then are read,
  // up to MAX_RUN_PAGES pages; a scan that fills its last page stops the pass before it writes (fail closed).
  // Held groups, recorded FIRST, before any close retry or clear (Codex on #3331: a failed write after a clear could
  // close the incident with a known held group unrecorded, and apply would lift the hold).  Each held run goes to the
  // incident that was open when it ran (created at or before it, not closed before it; the earliest such), so
  // overlapping incidents each keep their own; a run before every open window goes to the latest incident opened
  // before it, else the earliest.  A write that fails stops the pass here, before anything is cleared or closed.
  const reconcileHeld = async () => {
    const byNumber = new Map();
    for (const x of [...open, ...clearedRecently]) if (!byNumber.has(x.number)) byNumber.set(x.number, x);
    // (times compared as parsed instants, never as strings: "…01Z" and "…01.500Z" don't sort as text does, SEC on #3331;
    // every time was validated in the scan above)
    const t = (iso) => Date.parse(iso);
    const openNumbers = new Set(open.map((o) => o.number));
    const all = [...byNumber.values()].sort((a, b) => t(a.created_at) - t(b.created_at) || a.number - b.number);
    if (!all.length) return;
    const adds = new Map();
    for (const h of heldRuns) {
      const at = t(h.created_at);
      const openThen = all.filter((x) => t(x.created_at) <= at && (openNumbers.has(x.number) || t(x.closed_at) >= at));
      const target = openThen[0] ?? [...all].reverse().find((x) => t(x.created_at) <= at) ?? all[0];
      const list = adds.get(target.number) ?? [];
      list.push(...h.prs);
      adds.set(target.number, list);
    }
    for (const [number, prs] of adds) {
      const target = byNumber.get(number);
      const add = [...new Set(prs)].filter((n) => !target.block.held.includes(n));
      if (!add.length) continue;
      target.block = { ...target.block, held: [...target.block.held, ...add] };
      await save(target.number, target.block, null);
      out.push(`#${target.number}: held ${add.map((n) => `#${n}`).join(", ")}`);
    }
  };
  await reconcileHeld();
  // (an issue saved as cleared whose close failed, a 503 say, is closed again on every pass until it is: Codex on #3331;
  // closed now or not, it is a cleared issue for the rest of this pass, so a group held in this same pass still has
  // somewhere to record its pull requests: TESTS on #3331)
  for (const o of open) {
    if (!o.block.cleared) continue;
    try {
      await api("PATCH", `/repos/${repo}/issues/${o.number}`, { state: "closed", state_reason: "completed" });
      out.push(`#${o.number}: closed (cleared earlier)`);
    } catch {
      out.push(`#${o.number}: cleared, its close failed again`);
    }
    if (!clearedRecently.some((c) => c.number === o.number)) clearedRecently.push({ number: o.number, created_at: o.created_at, closed_at: now.toISOString(), block: o.block });
  }

  if (run.event === "merge_group") {
    // (clears: an open issue's job passed on a group whose head is after the issue's base; the head, not the group's
    // base, since a group that passed may be master already and list no commits of its own)
    const passed = passedNames(jobs);
    for (const o of open) {
      if (o.block.cleared || !passed.has(o.block.job) || !(await after(o.block.base, run.head_sha))) continue;
      const clearBase = await masterBase(run.head_sha);
      if (!clearBase) continue;
      const block = { ...o.block, cleared: { run: run.id, at: now.toISOString(), sha: run.head_sha, base: clearBase } };
      await save(o.number, block, `Cleared: run ${run.id} passes \`${o.block.job}\` on ${run.head_sha.slice(0, 12)}, after ${o.block.base.slice(0, 12)}.`);
      await api("PATCH", `/repos/${repo}/issues/${o.number}`, { state: "closed", state_reason: "completed" });
      o.block = block;
      clearedRecently.push({ number: o.number, created_at: o.created_at, closed_at: now.toISOString(), block });
      out.push(`#${o.number}: cleared`);
    }
    if (run.conclusion !== "failure") return out.length ? out : ["passed"];
    const g = await groupOf(run);
    if (!g) return [...out, "the group's base and pull requests can't be read: nothing decided"];
    // (a group the hold stopped: its pull requests join the oldest open issue's held list; and every held group of the
    // last RECONCILE_HOURS with it, idempotently, since queue-health.yml's one concurrency group keeps only the newest
    // pending run and may have replaced a held group's own pass: Codex/SEC on #3331)
    // (a group the hold stopped: reconcileHeld above recorded it, with every other held group of the incident; no open
    // or recently cleared issue means there is nothing to record it on)
    if (heldStopped(jobs)) {
      if (!out.some((l) => / held #/.test(l)) && !open.length && !clearedRecently.length) return ["held, but no master-red issue open or recently cleared: nothing to record"];
      return out.length ? out : ["held: already listed"];
    }
    // (new reds: signal (a), then (b))
    const failed = failedNames(jobs);
    let others = null, nightly;
    for (const job of failed) {
      const existing = open.find((o) => o.block.job === job && !o.block.cleared);
      if (existing) {
        const add = g.prs.filter((n) => !existing.block.held.includes(n));
        if (add.length || !existing.block.runs.includes(run.id)) {
          await save(existing.number, { ...existing.block, runs: [...new Set([...existing.block.runs, run.id])], held: [...existing.block.held, ...add] }, null);
          out.push(`#${existing.number}: ${job} again, run ${run.id}`);
        }
        continue;
      }
      let evidence = null;
      if (others === null) {
        const since = new Date(now.getTime() - WINDOW_HOURS * 3600_000).toISOString();
        const r = await api("GET", `/repos/${repo}/actions/workflows/ci.yml/runs?event=merge_group&status=failure&per_page=100&created=%3E%3D${since}`);
        others = (r?.workflow_runs ?? []).filter((x) => x?.id !== run.id && x?.path === WORKFLOW && x?.repository?.full_name === repo && SHA.test(x?.head_sha ?? ""));
      }
      for (const o of others) {
        const og = await groupOf(o);
        if (!og || og.base !== g.base || og.prs.some((n) => g.prs.includes(n))) continue;
        // (a run the hold stopped is no evidence: its changes failure was the hold's, Codex/SEC on #3331)
        const oj = await jobsOf(o.id);
        if (heldStopped(oj)) continue;
        if (failedNames(oj).has(job)) { evidence = { runs: [o.id, run.id], held: [...og.prs, ...g.prs] }; break; }
      }
      if (!evidence) {
        if (nightly === undefined) {
          const r = await api("GET", `/repos/${repo}/actions/workflows/ci.yml/runs?event=schedule&status=completed&per_page=1`);
          const n = r?.workflow_runs?.[0];
          nightly = n && n.path === WORKFLOW && SHA.test(n.head_sha ?? "") ? { id: n.id, head: n.head_sha, failed: failedNames(await jobsOf(n.id)) } : null;
        }
        if (nightly?.failed.has(job)) {
          let near = nightly.head === g.base;
          if (!near) {
            try {
              const c = await api("GET", `/repos/${repo}/compare/${nightly.head}...${g.base}`);
              near = c?.status === "ahead" && c?.behind_by === 0 && c?.ahead_by <= NIGHTLY_AHEAD;
            } catch {
              near = false;
            }
          }
          if (near) evidence = { runs: [nightly.id, run.id], held: [...g.prs] };
        }
      }
      if (!evidence) continue;
      // (stale: the group's base is at or before the master commit a clear of this job happened on; a clear by a fix
      // that never merged doesn't hide fresh failures on a newer master: Codex on #3331)
      let stale = false;
      for (const { block: c } of clearedRecently) if (c.job === job && !(await after(c.cleared.base, g.base))) { stale = true; break; }
      if (stale) { out.push(`${job}: evidence from before a clear, ignored`); continue; }
      await ensureLabel(api, repo);
      const block = { v: 1, job, base: g.base, runs: evidence.runs, held: [...new Set(evidence.held)], cleared: null };
      const made = await api("POST", `/repos/${repo}/issues`, { title: titleFor(job), body: renderBody(block, repo), labels: [LABEL] });
      open.push({ number: made.number, block });
      out.push(`#${made.number}: ${job} is red`);
    }
    return out.length ? out : ["failed, but nothing shows master itself red"];
  }

  // (the nightly run: it clears what it passes on a newer master; it opens nothing by itself, signal (b) waits for a
  // queue group's failure)
  const passed = passedNames(jobs);
  for (const o of open) {
    if (o.block.cleared || !passed.has(o.block.job) || !(await after(o.block.base, run.head_sha))) continue;
    const block = { ...o.block, cleared: { run: run.id, at: now.toISOString(), sha: run.head_sha, base: run.head_sha } };
    await save(o.number, block, `Cleared: the nightly run ${run.id} passes \`${o.block.job}\` on ${run.head_sha.slice(0, 12)}.`);
    await api("PATCH", `/repos/${repo}/issues/${o.number}`, { state: "closed", state_reason: "completed" });
    o.block = block;
    clearedRecently.push({ number: o.number, created_at: o.created_at, closed_at: now.toISOString(), block });
    out.push(`#${o.number}: cleared`);
  }
  return out.length ? out : ["nightly: nothing to clear"];
}

async function ensureLabel(api, repo) {
  try {
    await api("GET", `/repos/${repo}/labels/${LABEL}`);
  } catch {
    await api("POST", `/repos/${repo}/labels`, { name: LABEL, color: "b60205", description: "master fails a job by itself; the merge queue is held (scripts/queue-health.mjs)" });
  }
}

export function restApi(env = process.env, fetch = globalThis.fetch) {
  const base = env.GITHUB_API_URL || "https://api.github.com";
  return async (method, path, body) => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status < 200 || r.status > 299) throw new Error(`${method} ${path.split("?")[0]} answered ${r.status}`);
    return r.status === 204 ? null : r.json();
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const e = process.env;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(e.GITHUB_REPOSITORY ?? "")) throw new Error("no repository");
  if (!/^[0-9]+$/.test(e.WORKFLOW_RUN_ID ?? "")) throw new Error("no run id");
  if (!e.GH_TOKEN) throw new Error("no token");
  for (const line of await health({ api: restApi(e), repo: e.GITHUB_REPOSITORY, runId: Number(e.WORKFLOW_RUN_ID) })) console.log(line);
}
