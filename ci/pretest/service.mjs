// The pretest service (own CI, step 1, row 3; the shadow): one pass over the repository's open PRs, measuring each
// new head with the controller and posting its neutral `pretest` check.  A systemd timer on the controller VM runs one
// pass at a time (a oneshot unit never overlaps itself).
//
//   node ci/pretest/service.mjs --bare DIR --master-checkout DIR --out runs.jsonl [--max N] [the controller's other
//       arguments: --shards K, --post --app-id N, --ledger FILE, ...]
//
// A PR is measured only when it is open, not a draft, against master, and its head is in this repository: a fork's
// head never reaches our VMs (GitHub serves fork commits by SHA through refs/pull, so this is checked here, from the
// PR, never from the commit).  Each head is checked again just before its run, since an earlier PR's run can take an
// hour, and the controller measures it only if the PR still points at it.
//
// Which heads are done comes from the controller's own lines (--out): a head with a green, red or conflict line is
// done; one whose lines are all infra or error is run again, at most MAX_TRIES times in all.  The PR list is read
// anonymously from the public API (the repository is public); nothing here holds a GitHub credential.
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import * as C from "./controller.mjs";

export const SAME_REPO = "sagemathinc/sagebrush";
export const API = `https://api.github.com/repos/${SAME_REPO}`;
export const MAX_TRIES = 2;
const SHA = /^[0-9a-f]{40}$/;
const FINAL = ["green", "red", "conflict"];

// A PR the service may measure, from the API's own fields
export function eligible(p) {
  return Boolean(p) && p.state === "open" && p.draft === false && Number.isInteger(p.number) && p.number > 0 &&
    p.base?.ref === "master" && p.base?.repo?.full_name === SAME_REPO && p.head?.repo?.full_name === SAME_REPO &&
    SHA.test(String(p.head?.sha ?? ""));
}

// "pr:head" -> { final, tries }, from the controller's lines
export function measured(text) {
  const m = new Map();
  for (const l of text.split("\n")) {
    let r;
    try { r = JSON.parse(l); } catch { continue; }
    if (!r || !Number.isInteger(r.pr) || !SHA.test(String(r.head ?? ""))) continue;
    const k = `${r.pr}:${r.head}`;
    const e = m.get(k) ?? { final: false, tries: 0 };
    if (FINAL.includes(r.outcome)) e.final = true;
    else e.tries++;
    m.set(k, e);
  }
  return m;
}

// This pass's PRs: eligible, with a head not yet done, the most recently updated first, at most max
export function pick(pulls, done, max) {
  return pulls.filter(eligible)
    .filter((p) => { const e = done.get(`${p.number}:${p.head.sha}`); return !e || (!e.final && e.tries < MAX_TRIES); })
    .sort((x, y) => String(y.updated_at ?? "").localeCompare(String(x.updated_at ?? "")))
    .slice(0, max);
}

export async function pass(a, { list, get, measure, log = console.log }) {
  const done = measured(existsSync(a.out) ? readFileSync(a.out, "utf8") : "");
  const todo = pick(await list(), done, a.max);
  let ran = 0;
  for (const p of todo) {
    let now = null;
    try { now = await get(p.number); } catch { /* (unreadable: skipped this pass) */ }
    if (!eligible(now) || now.head.sha !== p.head.sha) {
      log(`PR ${p.number}: changed since this pass listed it: skipped`);
      continue;
    }
    await measure(p.number, p.head.sha);
    ran++;
  }
  log(`pass: ${todo.length} chosen, ${ran} measured`);
  return ran;
}

// ---- the public API, anonymously
async function getJson(url, f = fetch) {
  const r = await f(url, { headers: { accept: "application/vnd.github+json", "user-agent": "sagebrush-pretest" } });
  if (!r.ok) throw new Error(`GitHub API ${r.status}`);
  return r.json();
}
export async function listOpen(f = fetch, pages = 3) {
  const out = [];
  for (let page = 1; page <= pages; page++) {
    const got = await getJson(`${API}/pulls?state=open&base=master&per_page=100&page=${page}`, f);
    if (!Array.isArray(got)) throw new Error("GitHub API: not a list");
    out.push(...got);
    if (got.length < 100) break;
  }
  return out;
}
export const getPull = (n, f = fetch) => getJson(`${API}/pulls/${n}`, f);

export function parseArgs(argv) {
  let max = 4;
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--max" && i + 1 < argv.length) max = Number(argv[++i]);
    else if (argv[i] === "--prs") throw new Error("--prs is the service's to choose");
    else rest.push(argv[i]);
  }
  if (!Number.isInteger(max) || max < 1 || max > 50) throw new Error("--max is 1 to 50");
  const a = C.parseArgs([...rest, "--prs", "1"]);
  delete a.prs;
  return { ...a, max };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`service: ${e.message}`);
    process.exit(2);
  }
  try {
    const { vm, post } = await C.wire(a);
    const measure = (pr, head) => C.main({ ...a, prs: [pr], expect: new Map([[pr, head]]) }, vm, console.log, Date.now, undefined, C.runPreflight, post);
    await pass(a, { list: () => listOpen(), get: (n) => getPull(n), measure });
  } catch (e) {
    console.error(`service: ${e.message}`);
    process.exit(1);
  }
}
