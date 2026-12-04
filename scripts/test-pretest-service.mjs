#!/usr/bin/env node
// Tests for ci/pretest/service.mjs: which PRs a pass measures (same-repo heads only, never a fork's), which heads are
// done, the re-check at launch, and the arguments.  No network: the PR list, the re-read and the measuring are fakes.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as S from "../ci/pretest/service.mjs";

let failed = 0;
const ok = (c, what) => { console.log(`${c ? "ok  " : "FAIL"} ${what}`); if (!c) failed++; };
const throws = (f) => { try { f(); return false; } catch { return true; } };

const sha = (c) => c.repeat(40);
const repo = (full_name) => ({ full_name });
const pr = (number, o = {}) => ({
  number, state: "open", draft: false, updated_at: `2026-12-04T10:${String(number % 60).padStart(2, "0")}:00Z`,
  base: { ref: "master", repo: repo(S.SAME_REPO) }, head: { sha: sha("a"), repo: repo(S.SAME_REPO) }, ...o,
});

// ---- eligible: only open, ready, same-repo PRs against master
ok(S.eligible(pr(1)), "an open, ready PR from a branch of this repository against master is measured");
ok(!S.eligible(pr(2, { head: { sha: sha("a"), repo: repo("someone/sagebrush") } })), "a fork's PR is never measured");
ok(!S.eligible(pr(3, { head: { sha: sha("a"), repo: null } })), "a PR whose head repository is gone (a deleted fork) is never measured");
ok(!S.eligible(pr(4, { draft: true })) && !S.eligible(pr(5, { state: "closed" })), "a draft or a closed PR isn't");
ok(!S.eligible(pr(6, { base: { ref: "pretest-post", repo: repo(S.SAME_REPO) } })), "a PR stacked on another branch isn't (its base isn't master)");
ok(!S.eligible(pr(7, { head: { sha: "a".repeat(39), repo: repo(S.SAME_REPO) } })) && !S.eligible(pr(0)) && !S.eligible(null), "a head that isn't a full sha, a number that isn't a PR's, or nothing, isn't");

// ---- measured: which heads are done, from the controller's lines
const L = (o) => JSON.stringify({ v: 1, run: "r", master: sha("m"), ...o });
const text = [
  L({ pr: 1, head: sha("a"), outcome: "green" }),
  L({ pr: 2, head: sha("a"), outcome: "infra" }),
  L({ pr: 3, head: sha("a"), outcome: "error" }), L({ pr: 3, head: sha("a"), outcome: "infra" }),
  L({ pr: 4, head: sha("a"), outcome: "error" }), L({ pr: 4, head: sha("a"), outcome: "conflict" }),
  "not json", L({ pr: "5", head: sha("a"), outcome: "green" }), L({ pr: 6, outcome: "error" }),
].join("\n");
const done = S.measured(text);
ok(done.get(`1:${sha("a")}`).final && done.get(`4:${sha("a")}`).final, "a green, red or conflict line makes its head done");
ok(!done.get(`2:${sha("a")}`).final && done.get(`2:${sha("a")}`).tries === 1 && done.get(`3:${sha("a")}`).tries === 2, "infra and error lines count as tries, not as done");
ok(done.size === 4, "a line that isn't the controller's (unparsable, a PR that isn't a number, no head) counts for nothing");

// ---- pick
const pulls = [pr(1), pr(2), pr(3), pr(4), pr(5, { head: { sha: sha("b"), repo: repo(S.SAME_REPO) } }), pr(11),
  pr(12, { head: { sha: sha("c"), repo: repo("x/y") } })];
const picked = S.pick(pulls, done, 10).map((p) => p.number);
ok(!picked.includes(1) && !picked.includes(4), "a done head isn't measured again");
ok(picked.includes(2) && !picked.includes(3), `an infra head is run again, at most ${S.MAX_TRIES} times in all`);
ok(picked.includes(5) && picked.includes(11) && !picked.includes(12), "a new head is measured, a fork's never");
ok(picked.join() === "11,5,2", `the most recently updated first (${picked})`);
ok(S.pick(pulls, done, 1).length === 1, "at most --max a pass");
const moved = S.pick([pr(1, { head: { sha: sha("d"), repo: repo(S.SAME_REPO) } })], done, 5);
ok(moved.length === 1, "a PR whose head moved past a done head is measured again");

// ---- a pass: the re-check at launch
const dir = mkdtempSync(join(tmpdir(), "pretest-service-"));
try {
  const out = join(dir, "runs.jsonl");
  writeFileSync(out, text + "\n");
  const now = new Map([[2, pr(2)], [5, pr(5, { head: { sha: sha("e"), repo: repo(S.SAME_REPO) } })], [11, pr(11, { head: { sha: sha("a"), repo: repo("someone/fork") } })]]);
  const measuredHeads = [];
  const logs = [];
  const ran = await S.pass({ out, max: 10 }, {
    list: async () => pulls,
    get: async (n) => { if (!now.has(n)) throw new Error("404"); return now.get(n); },
    measure: async (n, head) => { measuredHeads.push(`${n}:${head}`); },
    log: (s) => logs.push(s),
  });
  ok(ran === 1 && measuredHeads.join() === `2:${sha("a")}`, `only a PR that, re-read at launch, still has the head chosen and is still same-repo is measured (${measuredHeads})`);
  ok(logs.filter((l) => /changed since/.test(l)).length === 2, "a PR whose head moved, or that turned into a fork's, is skipped and said so");
  const none = await S.pass({ out: join(dir, "none.jsonl"), max: 10 }, { list: async () => [], get: async () => null, measure: async () => { throw new Error("x"); }, log: () => {} });
  ok(none === 0, "no output file yet: nothing is done, and an empty list measures nothing");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// ---- arguments
const base = ["--bare", "/var/lib/pretest-ctl/b.git", "--master-checkout", "/var/lib/pretest-ctl/master", "--out", "/var/lib/pretest-ctl/runs.jsonl"];
const a = S.parseArgs([...base, "--max", "3", "--shards", "2"]);
ok(a.max === 3 && a.shards === 2 && a.prs === undefined && a.out === "/var/lib/pretest-ctl/runs.jsonl", "the controller's arguments, plus --max");
ok(S.parseArgs(base).max === 4, "--max defaults to 4");
ok(throws(() => S.parseArgs([...base, "--prs", "7"])), "--prs is refused: the service chooses");
ok(throws(() => S.parseArgs([...base, "--max", "0"])) && throws(() => S.parseArgs([...base, "--max", "x"])), "--max is 1 to 50");
ok(throws(() => S.parseArgs([...base, "--post"])), "the controller's own checks still hold (--post needs --app-id)");

// ---- the PR list, read anonymously, page by page
{
  const calls = [];
  const fake = async (url, opts) => {
    calls.push([url, opts?.headers?.authorization]);
    const page = Number(new URL(url).searchParams.get("page"));
    return { ok: true, json: async () => (page === 1 ? Array.from({ length: 100 }, (_, i) => pr(i + 1)) : [pr(200)]) };
  };
  const got = await S.listOpen(fake);
  ok(got.length === 101 && calls.length === 2 && calls.every(([u, auth]) => u.startsWith(`${S.API}/pulls?state=open&base=master`) && auth === undefined), "the open PRs against master, every page, with no credential");
  let threw = false;
  try { await S.listOpen(async () => ({ ok: false, status: 403, json: async () => ({}) })); } catch { threw = true; }
  ok(threw, "an API refusal stops the pass (nothing is measured on a partial list)");
}

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
