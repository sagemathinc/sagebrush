#!/usr/bin/env node
// ci: checks.6 order=37
// Tests for ci/pretest/service.mjs: which PRs a pass measures (same-repo heads only, never a fork's), which heads are
// done, the re-check at launch, and the arguments.  No network: the PR list, the re-read and the measuring are fakes.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join, relative } from "node:path";
import * as S from "../ci/pretest/service.mjs";
import * as C from "../ci/pretest/controller.mjs";
import { pretestVm, SPOT_USD_PER_HOUR } from "../ci/pretest/vm.mjs";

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
// (a day's budget less what is spent, both in cents, that leaves exactly `need` dollars, yet comes out under it as a
//  floating-point difference: 40 - 38.64 for 1.36)
const centsShort = (need) => {
  for (let day = 40; day < 200; day++) { const left = day - Math.round((day - need) * 100) / 100; if (left < need && need - left < 1e-9) return left; }
  throw new Error(`no budget comes out under ${need}`);
};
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
ok(picked.join() === "2,5,11", `the least recently updated first (${picked})`);
// (Codex on #7873 #3: the order is the timestamps', not the list's or the numbers': newest-first input [2,10,20] whose
//  times run the other way picks 20, then 10; equal times go by number)
{
  const inv = [pr(2, { updated_at: "2026-12-09T03:00:00Z" }), pr(10, { updated_at: "2026-12-09T02:00:00Z" }), pr(20, { updated_at: "2026-12-09T01:00:00Z" })];
  ok(S.pick(inv, new Map(), 1).map((p) => p.number).join() === "20" && S.pick(inv, new Map(), 3).map((p) => p.number).join() === "20,10,2", "the oldest updated_at first, whatever the list's order or the PR numbers");
  const tie = [pr(10, { updated_at: "2026-12-09T01:00:00Z" }), pr(2, { updated_at: "2026-12-09T01:00:00Z" })];
  ok(S.pick(tie, new Map(), 2).map((p) => p.number).join() === "2,10", "equal updated_at: the lower PR number first");
}
// (starvation, Dec 9: an old unmeasured head is picked within a pass or two however much newer traffic keeps coming)
{
  const sim = new Map();
  const stale = pr(7, { updated_at: "2026-12-01T00:00:00Z" });
  let open = [stale], pickedAt = -1;
  for (let pass = 0; pass < 10 && pickedAt < 0; pass++) {
    // (three new PRs arrive before every pass, each newer than the last)
    for (let k = 0; k < 3; k++) { const n = 100 + pass * 3 + k; open.push(pr(n, { updated_at: `2026-12-09T${String(10 + pass).padStart(2, "0")}:${String(k).padStart(2, "0")}:00Z` })); }
    const got = S.pick(open, sim, 2);
    for (const p of got) sim.set(`${p.number}:${p.head.sha}`, { final: true, tries: 1 });
    if (got.some((p) => p.number === 7)) pickedAt = pass;
  }
  ok(pickedAt === 0, `an old unmeasured head is picked in the first pass despite 3 newer PRs a pass and --max 2 (pass ${pickedAt})`);
  // (and nothing waits forever: with more arriving than are picked, every PR is picked in the order it arrived)
  const seenOrder = [];
  const sim2 = new Map(); let open2 = [];
  for (let pass = 0; pass < 6; pass++) {
    // (two arrive a pass and one is picked: the line grows, and is still served in arrival order)
    for (let k = 0; k < 2; k++) open2.push(pr(200 + pass * 2 + k, { updated_at: `2026-12-09T${String(10 + pass).padStart(2, "0")}:0${k}:00Z` }));
    for (const p of S.pick(open2, sim2, 1)) { sim2.set(`${p.number}:${p.head.sha}`, { final: true, tries: 1 }); seenOrder.push(p.number); }
  }
  ok(seenOrder.join() === "200,201,202,203,204,205", `first come, first served (${seenOrder})`);
}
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
    measure: async (n, head) => { measuredHeads.push(`${n}:${head}`); return true; },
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
  ok(got.length === 101 && calls.length === 2 && calls.every(([u, auth]) => u.startsWith(`${S.API}/pulls?state=open&base=master&sort=updated&direction=desc`) && auth === undefined), "the open PRs against master, most recently updated first (past the last page only the stalest are left out), every page, with no credential");
  let threw = false;
  try { await S.listOpen(async () => ({ ok: false, status: 403, json: async () => ({}) })); } catch { threw = true; }
  ok(threw, "an API refusal stops the pass (nothing is measured on a partial list)");
  const dup = await S.listOpen(async (url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    return { ok: true, json: async () => (page === 1 ? [...Array.from({ length: 99 }, (_, i) => pr(i + 101)), pr(100)] : [pr(100), pr(99)]) };
  });
  ok(dup.length === 101 && dup.filter((p) => p.number === 100).length === 1, "a PR on two pages (it moved up between the reads) is listed once");
  // (Codex on #7873 #2: past 300 open PRs the oldest is still listed: pages are read while full, up to LIST_PAGES)
  const big = []; const deep = await S.listOpen(async (url) => {
    const page = Number(new URL(url).searchParams.get("page")); big.push(page);
    return { ok: true, json: async () => (page <= 3 ? Array.from({ length: 100 }, (_, i) => pr(1000 + page * 100 + i)) : [pr(1)]) };
  });
  ok(deep.some((p) => p.number === 1) && big.join() === "1,2,3,4", `with 301 open PRs the 301st (the oldest) is listed (pages ${big})`);
  const capped = []; await S.listOpen(async (url) => { capped.push(1); return { ok: true, json: async () => Array.from({ length: 100 }, (_, i) => pr(5000 + capped.length * 100 + i)) }; });
  ok(capped.length === S.LIST_PAGES, `never more than LIST_PAGES reads (${capped.length})`);
  // (Codex's final round on #7873 #2: a later page's failure keeps the pages read; the first page's still ends the pass)
  const pageLogs = [];
  const four = await S.listOpen(async (url) => { const page = Number(new URL(url).searchParams.get("page")); if (page === 4) return { ok: false, status: 503, json: async () => ({}) }; return { ok: true, json: async () => Array.from({ length: 100 }, (_, i) => pr(page * 1000 + i)) }; }, S.LIST_PAGES, (l) => pageLogs.push(l));
  ok(four.length === 300, `a 503 on page 4 keeps pages 1-3 (${four.length})`);
  ok(pageLogs.some((l) => /PR list page 4 unreadable \(GitHub API 503\): using the 300 PRs of pages 1-3/.test(l)), `...and says so (${pageLogs.join(" | ")})`);
  // (Codex on #7889 #4: the count said is of distinct PRs: pages 1-2 sharing one, page 3 a 503: 199)
  const dupLogs = [];
  const dup2 = await S.listOpen(async (url) => { const page = Number(new URL(url).searchParams.get("page")); if (page === 3) return { ok: false, status: 503, json: async () => ({}) }; return { ok: true, json: async () => Array.from({ length: 100 }, (_, i) => pr(page === 1 ? 7000 + i : 7099 + i)) }; }, S.LIST_PAGES, (l) => dupLogs.push(l));
  ok(dup2.length === 199 && dupLogs.some((l) => /using the 199 PRs of pages 1-2/.test(l)), `a PR on two pages is counted once in the warning (${dup2.length}; ${dupLogs.join(" | ")})`);
}

// ---- Codex on #7873 #1: heads skipped at their launch re-check don't use the pass's runs
{
  const dK = mkdtempSync(join(tmpdir(), "pretest-skip-"));
  try {
    const old = [20, 21, 22, 23].map((n) => pr(n, { updated_at: `2026-12-01T00:0${n - 20}:00Z` }));
    const fresh = [30, 31, 32, 33].map((n) => pr(n, { updated_at: `2026-12-09T00:0${n - 30}:00Z` }));
    const started = [];
    // (the old heads' re-check fails (an API 503), or their head moved)
    await S.pass({ out: join(dK, "a.jsonl"), max: 4 }, {
      list: async () => [...fresh, ...old],
      get: async (n) => { if (n === 20 || n === 21) throw new Error("GitHub API 503"); if (n >= 22 && n <= 23) return { ...pr(n), head: { sha: sha("f"), repo: repo(S.SAME_REPO) } }; return fresh.find((p) => p.number === n); },
      measure: async (n) => { started.push(n); return true; }, log: () => {},
    });
    ok(started.join() === "30,31,32,33", `four stuck older heads don't take the four runs from healthy newer ones (${started})`);
    // (Codex's final round on #7873: twelve (and nine) stuck older heads still leave the four healthy ones the runs, in
    //  the first pass, within --max + SKIP_SLACK re-checks)
    for (const nOld of [12, 9]) {
      S.resetSkips();
      const olds = Array.from({ length: nOld }, (_, k) => pr(k + 1, { updated_at: `2026-12-01T00:${String(k).padStart(2, "0")}:00Z` }));
      const goods = [101, 102, 103, 104].map((n, k) => pr(n, { updated_at: `2026-12-09T00:0${k}:00Z` }));
      const st = []; let gets = 0; const logs = [];
      await S.pass({ out: join(dK, `s${nOld}.jsonl`), max: 4 }, {
        list: async () => [...goods, ...olds], get: async (n) => { gets++; if (n < 100) throw new Error("GitHub API 503"); return goods.find((p) => p.number === n); },
        measure: async (n) => { st.push(n); return true; }, log: (l) => logs.push(l),
      });
      ok(st.length === 4 && st.every((n) => n > 100) && gets <= 4 + S.SKIP_SLACK, `${nOld} stuck older heads: the 4 healthy start in the first pass, ${gets} re-checks (at most ${4 + S.SKIP_SLACK}) (${st})`);
    }
    // (and a skipped head waits behind the others for the next passes)
    {
      S.resetSkips();
      const a1 = pr(1, { updated_at: "2026-12-01T00:00:00Z" }), b2 = pr(2, { updated_at: "2026-12-02T00:00:00Z" });
      await S.pass({ out: join(dK, "cool.jsonl"), max: 1 }, { list: async () => [a1, b2], get: async (n) => { if (n === 1) throw new Error("503"); return b2; }, measure: async () => false, log: () => {} });
      ok(S.pick([a1, b2], new Map(), 2).map((p) => p.number).join() === "2,1", "a head skipped at its re-check goes after the others for a while");
      S.resetSkips();
      ok(S.pick([a1, b2], new Map(), 2).map((p) => p.number).join() === "1,2", "...and back in order afterwards");
    }
    // (the launch limit pinned: 12 healthy heads at --max 4: 4 start, 4 re-checks, and the log says so)
    {
      S.resetSkips();
      const twelve = Array.from({ length: 12 }, (_, k) => pr(200 + k, { updated_at: `2026-12-09T01:${String(k).padStart(2, "0")}:00Z` }));
      const st = []; let gets = 0; const logs = [];
      await S.pass({ out: join(dK, "lim.jsonl"), max: 4 }, { list: async () => twelve, get: async (n) => { gets++; return twelve.find((p) => p.number === n); }, measure: async (n) => { st.push(n); return true; }, log: (l) => logs.push(l) });
      ok(st.join() === "200,201,202,203" && gets === 4 && logs.some((l) => /pass: 4 re-checked of 12 waiting, 4 started, 4 measured/.test(l)), `--max 4 starts 4 of 12, after 4 re-checks (${st}; ${gets}; ${logs.find((l) => l.startsWith("pass:"))})`);
    }
    // (the coordinator's follow-up on #7873: the newest-first fallback skips heads cooling after a recent skip)
    {
      S.resetSkips();
      const hot = pr(900, { updated_at: "2026-12-09T23:00:00Z" });
      await S.pass({ out: join(dK, "warm.jsonl"), max: 1 }, { list: async () => [hot], get: async () => { throw new Error("503"); }, measure: async () => false, log: () => {} });
      const olds = Array.from({ length: 8 }, (_, k) => pr(k + 1, { updated_at: `2026-12-01T00:0${k}:00Z` }));
      const h = pr(50, { updated_at: "2026-12-09T10:00:00Z" });
      const order = [], st = [];
      await S.pass({ out: join(dK, "cool2.jsonl"), max: 1 }, {
        list: async () => [hot, h, ...olds], get: async (n) => { order.push(n); if (n === 50) return h; throw new Error("503"); },
        measure: async (n) => { st.push(n); return true; }, log: () => {},
      });
      ok(st.join() === "50" && !order.slice(0, order.indexOf(50)).includes(900), `the fallback takes the newest head not recently skipped (re-checks ${order}; started ${st})`);
      S.resetSkips();
    }
    // (Codex on #7889 #1: every head cooling, the oldest nine still unreadable, the newest recovered: it is still reached)
    {
      S.resetSkips();
      const ten = Array.from({ length: 10 }, (_, k) => pr(k + 1, { updated_at: `2026-12-09T0${k}:00:00Z` }));
      for (const h of ten) await S.pass({ out: join(dK, `c${h.number}.jsonl`), max: 1 }, { list: async () => [h], get: async () => { throw new Error("503"); }, measure: async () => false, log: () => {} });
      ok(ten.every((h) => S.cooling(h)), "all ten heads cooling");
      const st = [], seen = [];
      await S.pass({ out: join(dK, "c10.jsonl"), max: 1 }, { list: async () => ten, get: async (n) => { seen.push(n); if (n === 10) return ten[9]; throw new Error("503"); }, measure: async (n) => { st.push(n); return true; }, log: () => {} });
      ok(st.join() === "10", `every head cooling, the newest recovered: it starts (re-checks ${seen}; started ${st})`);
      S.resetSkips();
    }
    // (#2: a cooldown ending between two looks of the same pass doesn't drop the head: one clock reading per pass)
    {
      S.resetSkips();
      const h = pr(60, { updated_at: "2026-12-09T05:00:00Z" });
      await S.pass({ out: join(dK, "e0.jsonl"), max: 1 }, { list: async () => [h], get: async () => { throw new Error("503"); }, measure: async () => false, log: () => {} });
      const real = Date.now, base = real();
      let calls = 0;
      // (the first two readings still inside the cooldown, every later one past it: two looks of one pass that read
      // the clock apart would put the head in neither group)
      Date.now = () => base + S.SKIP_COOLDOWN_MS - 1000 + (calls++ < 2 ? 0 : 5000);
      const st = []; const logs = [];
      try {
        await S.pass({ out: join(dK, "e1.jsonl"), max: 1 }, { list: async () => [h], get: async () => h, measure: async (n) => { st.push(n); return true; }, log: (l) => logs.push(l) });
      } finally { Date.now = real; }
      ok(st.join() === "60", `a cooldown ending mid-pass doesn't drop the head (${st}; ${logs.find((l) => l.startsWith("pass:"))})`);
      S.resetSkips();
    }
    // (Codex round 2 on #7889: a cooldown ending while the list is read is over: the newest head, recovered, starts)
    {
      S.resetSkips();
      const ten = Array.from({ length: 10 }, (_, i) => pr(i + 1, { updated_at: `2026-12-09T0${i}:00:00Z` }));
      await S.pass({ out: join(dK, "l0.jsonl"), max: 1 }, { list: async () => [ten[9]], get: async () => { throw new Error("503"); }, measure: async () => false, log: () => {} });
      const real = Date.now, base = real();
      let late = false;
      Date.now = () => base + S.SKIP_COOLDOWN_MS + (late ? 5000 : -1000);
      const st = [], seen = [];
      try {
        await S.pass({ out: join(dK, "l1.jsonl"), max: 1 }, { list: async () => { late = true; return ten; }, get: async (n) => { seen.push(n); if (n === 10) return ten[9]; throw new Error("503"); }, measure: async (n) => { st.push(n); return true; }, log: () => {} });
      } finally { Date.now = real; }
      ok(st.join() === "10", `a cooldown ending during the list: the recovered newest head starts (re-checks ${seen}; started ${st})`);
      S.resetSkips();
    }
    // (and expired cooldowns are forgotten, not kept per head)
    {
      S.resetSkips();
      const real = Date.now; let t = real();
      try {
        Date.now = () => t;
        for (let k = 0; k < 5; k++) {
          const h = pr(90, { head: { sha: sha(String(k)), repo: repo(S.SAME_REPO) } });
          await S.pass({ out: join(dK, "x.jsonl"), max: 1 }, { list: async () => [h], get: async () => { throw new Error("503"); }, measure: async () => false, log: () => {} });
          t += S.SKIP_COOLDOWN_MS + 1;
        }
        await S.pass({ out: join(dK, "x.jsonl"), max: 1 }, { list: async () => [], get: async () => null, measure: async () => false, log: () => {} });
      } finally { Date.now = real; }
      ok(S.skipCount() === 0, `expired cooldowns are forgotten (${S.skipCount()} left)`);
      S.resetSkips();
    }
    // (#3: a deploy that stops the pass before a head's re-read doesn't count it)
    {
      S.resetSkips();
      const dD = mkdtempSync(join(tmpdir(), "pretest-dep-"));
      const hs = [pr(70, { updated_at: "2026-12-09T01:00:00Z" }), pr(71, { updated_at: "2026-12-09T02:00:00Z" })];
      const logs = [];
      await S.pass({ out: join(dD, "runs.jsonl"), max: 2 }, {
        list: async () => hs, get: async (n) => hs.find((x) => x.number === n),
        measure: async () => { writeFileSync(join(dD, S.DEPLOY_PENDING), ""); return true; }, log: (l) => logs.push(l),
      });
      const line = logs.find((l) => l.startsWith("pass:")) ?? "";
      ok(/pass: 1 re-checked of 2 waiting/.test(line), `a deploy waiting after the first head: 1 re-checked ("${line}")`);
      rmSync(dD, { recursive: true, force: true });
      S.resetSkips();
    }
    // (backlog on #7889: the cooldown is the skipped head's, not the PR's: a new push isn't held back)
    {
      S.resetSkips();
      const a1 = pr(80, { updated_at: "2026-12-09T01:00:00Z", head: { sha: sha("1"), repo: repo(S.SAME_REPO) } });
      await S.pass({ out: join(dK, "k.jsonl"), max: 1 }, { list: async () => [a1], get: async () => { throw new Error("503"); }, measure: async () => false, log: () => {} });
      const a2 = { ...a1, head: { sha: sha("2"), repo: repo(S.SAME_REPO) } }, b = pr(81, { updated_at: "2026-12-09T02:00:00Z" });
      ok(S.cooling(a1) && !S.cooling(a2) && S.pick([b, a2], new Map(), 2).map((p) => p.number).join() === "80,81", "a new head of a skipped PR isn't cooling");
      S.resetSkips();
    }
    // (and "re-checked" counts heads, not the budget wait's re-reads)
    {
      S.resetSkips();
      const two = [pr(301, { updated_at: "2026-12-09T01:00:00Z" }), pr(302, { updated_at: "2026-12-09T02:00:00Z" })];
      let release; const logs = []; let gets = 0, budgets = 0;
      const p = S.pass({ out: join(dK, "rr.jsonl"), max: 2, lanes: 2 }, {
        list: async () => two, get: async (n) => { gets++; return two.find((x) => x.number === n); },
        budget: async () => (budgets++ === 1 ? 0 : 100),
        measure: (n) => (n === 301 ? new Promise((r) => { release = () => r(true); }) : Promise.resolve(true)), log: (l) => logs.push(l),
      });
      for (let k = 0; k < 40; k++) await new Promise((r) => setImmediate(r));
      release?.(); await p;
      const line = logs.find((l) => l.startsWith("pass:")) ?? "";
      ok(gets > 2 && /pass: 2 re-checked of 2 waiting/.test(line), `two heads, ${gets} reads with the budget wait: "${line}"`);
      S.resetSkips();
    }
    S.resetSkips();
  } finally { rmSync(dK, { recursive: true, force: true }); }
}

// ---- the unit's mode: what the controller VM's installed unit runs (controller.mjs with no arguments)
{
  const d2 = mkdtempSync(join(tmpdir(), "pretest-unit-"));
  try {
    ok(S.readApp(join(d2, "nope.json")) === null, "no ci/pretest/app.json: no App, so nothing is posted");
    writeFileSync(join(d2, "app.json"), JSON.stringify({ app_id: 123456, installation_id: 7 }));
    ok(S.readApp(join(d2, "app.json"))?.appId === "123456", "app.json names the App by its number");
    ok(S.readApp(join(d2, "app.json")).installationId === "7" && S.readApp(join(d2, "app.json")).kmsKeyVersion === 1, "its installation's number is kept, and the key version is 1 when it names none");
    writeFileSync(join(d2, "app.json"), JSON.stringify({ app_id: 123456, kms_key_version: 3 }));
    ok(S.readApp(join(d2, "app.json")).kmsKeyVersion === 3 && S.readApp(join(d2, "app.json")).installationId === null, "a named key version is kept; no installation_id: none is checked");
    ok(S.readApp(join(d2, "app.json")).shadow === false, "no shadow: gating (success or failure)");
    writeFileSync(join(d2, "app.json"), JSON.stringify({ app_id: 123456, shadow: true }));
    ok(S.readApp(join(d2, "app.json")).shadow === true, "shadow: true is kept");
    // (the repository's own: the App, its installation, and the key version the controller signs with)
    const mine = S.readApp();
    // (the key version isn't pinned here: a rotation is a one-line change to app.json, and this suite must pass it)
    ok(mine?.appId === "6050750" && mine.installationId === "188830525" && Number.isSafeInteger(mine.kmsKeyVersion) && mine.kmsKeyVersion >= 1 && mine.kmsKeyVersion <= 9999,
      `ci/pretest/app.json names App 6050750, installation 188830525, and a key version (${mine?.kmsKeyVersion})`);
    ok(mine.shadow === true, "ci/pretest/app.json is in shadow mode (until the flip)");
    // (the rotated copy is made by parsing app.json, not by matching its text, so it doesn't depend on the file's
    //  spacing (`"kms_key_version" : 3`), layout, or on the key being named at all: #4457)
    const rotate = (text) => JSON.stringify({ ...JSON.parse(text), kms_key_version: 2 });
    writeFileSync(join(d2, "app.json"), rotate(readFileSync(S.APP_FILE, "utf8")));
    ok(S.readApp(join(d2, "app.json")).kmsKeyVersion === 2 && S.unitArgs(S.readApp(join(d2, "app.json"))).kmsKeyVersion === "2", "a one-line rotation of app.json to key version 2 reaches the controller as 2");
    {
      const { kms_key_version: _, ...rest } = JSON.parse(readFileSync(S.APP_FILE, "utf8"));
      for (const [what, text] of [["a space before its colon", JSON.stringify({ ...rest, kms_key_version: 3 }).replace('"kms_key_version":', '"kms_key_version" : ')],
        ["one key per line", JSON.stringify({ ...rest, kms_key_version: 3 }, null, 2)], ["no kms_key_version (1)", JSON.stringify(rest)]]) {
        writeFileSync(join(d2, "app.json"), text);
        ok(S.readApp(join(d2, "app.json")).kmsKeyVersion !== 2, `an app.json with ${what} reads as another key version before the rotation`);
        writeFileSync(join(d2, "app.json"), rotate(text));
        ok(S.readApp(join(d2, "app.json")).kmsKeyVersion === 2 && S.readApp(join(d2, "app.json")).appId === "6050750", `an app.json with ${what} rotates to key version 2 (#4457)`);
      }
    }
    for (const [what, body] of [["not JSON", "{"], ["no app_id", "{}"], ["an app_id that isn't a number", JSON.stringify({ app_id: "1; x" })],
      ["an installation_id that isn't a number", JSON.stringify({ app_id: 1, installation_id: "7 x" })],
      ...[0, 1.5, "2", null, 10000].map((v) => [`a kms_key_version of ${JSON.stringify(v)}`, JSON.stringify({ app_id: 1, kms_key_version: v })]),
      // (Codex on #4381: each number judged by its JSON text: arrays, strings, 0 and fractions that parse to integers)
      ...[[42], 0, "42", -42, null].map((v) => [`an installation_id of ${JSON.stringify(v)}`, JSON.stringify({ app_id: 1, installation_id: v })]),
      ...[[6050750], 0, "6050750"].map((v) => [`an app_id of ${JSON.stringify(v)}`, JSON.stringify({ app_id: v })]),
      ["a kms_key_version of 1.0000000000000001 (a fraction that parses to 1)", '{"app_id": 1, "kms_key_version": 1.0000000000000001}'],
      ["a kms_key_version of 1e0", '{"app_id": 1, "kms_key_version": 1e0}'],
      ["a kms_key_version of 2.0", '{"app_id": 1, "kms_key_version": 2.0}'],
      ["an app_id only inside a nested object", '{"x": {"app_id": 5}}'],
      ["a duplicate app_id whose last value is a fraction", '{"app_id": 5, "app_id": 5.5}'],
      ["an array", "[5]"],
      ...["true", 1, null].map((v) => [`a shadow of ${JSON.stringify(v)}`, JSON.stringify({ app_id: 1, shadow: v })])]) {
      writeFileSync(join(d2, "bad.json"), body);
      ok(throws(() => S.readApp(join(d2, "bad.json"))), `an app.json that's ${what} stops the service rather than posting as something else`);
    }
    const u = S.unitArgs(null, "/var/lib/pretest-ctl");
    ok(u.bare === "/var/lib/pretest-ctl/bare.git" && u.masterCheckout === "/var/lib/pretest-ctl/master" && u.out === "/var/lib/pretest-ctl/runs.jsonl" && u.ledger === "/var/lib/pretest-ctl/ledger.jsonl" && !u.post && u.max === 4,
      "the unit's paths are the controller VM's state directory, and with no App it doesn't post");
    const up = S.unitArgs({ appId: "123456" });
    ok(up.post === true && up.appId === "123456" && up.kmsKeyVersion === "1" && up.installationId === undefined, "with the App, it posts as it, signing with key version 1");
    const ui = S.unitArgs({ appId: "123456", installationId: "188830525", kmsKeyVersion: 2 });
    ok(ui.installationId === "188830525" && ui.kmsKeyVersion === "2" && ui.shadow === undefined, "app.json's installation and key version reach the controller's arguments; no shadow: gating");
    ok(S.unitArgs({ appId: "123456", shadow: true }).shadow === true, "shadow: true reaches the controller as --shadow");
    // (workers (the coordinator, Dec 10): app.json's whole number 1 to MAX_WORKERS reaches the VM client; absent, no key,
    //  so vm.mjs's default (32) holds; anything else stops the service)
    writeFileSync(join(d2, "w.json"), '{"app_id": 1, "workers": 128}');
    ok(S.readApp(join(d2, "w.json")).workers === 128 && S.unitArgs(S.readApp(join(d2, "w.json"))).workers === 128, "app.json's workers reaches the unit's arguments");
    writeFileSync(join(d2, "w.json"), '{"app_id": 1}');
    ok(!("workers" in S.readApp(join(d2, "w.json"))) && !("workers" in S.unitArgs(S.readApp(join(d2, "w.json")))), "no workers in app.json: none passed, vm.mjs's default holds");
    ok(S.unitArgs(mine).workers === 128, "ci/pretest/app.json names 128 workers (the 512 spot-vCPU quota / 4)");
    ok(Math.floor(S.unitArgs(mine).workers / C.SHARDS) === 11, `... so a replay of ${C.SHARDS} shards a head runs 11 heads at once (${Math.floor(S.unitArgs(mine).workers / C.SHARDS)})`);
    for (const v of ["0", "129", "8.0", '"64"', "-8", "1e2", "[64]", "null"]) {
      writeFileSync(join(d2, "w.json"), `{"app_id": 1, "workers": ${v}}`);
      ok(throws(() => S.readApp(join(d2, "w.json"))), `a workers of ${v} stops the service`);
    }
    {
      const seen = [];
      const fakeVm = { pretestVm: (o) => { seen.push(o); return {}; } };
      C.makeVm(fakeVm, { ledger: "/l", workers: 128 });
      C.makeVm(fakeVm, { ledger: "/l" });
      ok(seen[0].workers === 128 && !("workers" in seen[1]), "makeVm passes app.json's workers to the VM client, and none when absent");
    }
    const a2 = { bare: join(d2, "s", "bare.git"), masterCheckout: join(d2, "s", "master") };
    S.ensureRepos(a2);
    S.ensureRepos(a2);
    ok(existsSync(join(a2.bare, "HEAD")) && existsSync(join(a2.masterCheckout, ".git")), "the bare repository and master's checkout are made the first time, and left as they are after");
    // passes: one at a time, a gap between, a failed pass logged and the next one as usual; GCP's refusal of a right waits longer
    const gaps = [], logs = [];
    let n = 0;
    await S.serve({ out: join(d2, "runs.jsonl"), max: 1 }, {
      list: async () => { n++; if (n === 1) throw new Error("GitHub API 403"); if (n === 2) return [pr(5)]; return []; },
      get: async () => pr(5),
      measure: async () => { throw new Error("GCP refused a right the controller should have (PR 5): stopped"); },
    }, { sleep: async (ms) => gaps.push(ms), passes: 4, log: (l) => logs.push(l) });
    ok(n === 4 && gaps.length === 3, "passes go on after a failed one, with a gap between each and none after the last");
    ok(gaps[0] === S.PASS_GAP_MS && gaps[1] === S.RIGHTS_GAP_MS && gaps[2] === S.PASS_GAP_MS, `after GCP refused a right the next pass waits an hour; otherwise the usual gap (${gaps})`);
    ok(S.PASS_GAP_MS >= 10 * 60_000, "a pass at most every 10 minutes: the anonymous API's 60 an hour hold at --max 4");
    ok(logs.some((l) => /the pass failed: GitHub API 403/.test(l)), "a failed pass says why");
  } finally {
    rmSync(d2, { recursive: true, force: true });
  }
  // (spawned as the unit runs it: no arguments. Its state directory is put under a plain file, so it stops at making
  //  its repositories, right after saying it's the service: no network, no VM, whoever runs this)
  const d3 = mkdtempSync(join(tmpdir(), "pretest-unit-run-"));
  try {
    writeFileSync(join(d3, "file"), "");
    const r = spawnSync(process.execPath, [fileURLToPath(new URL("../ci/pretest/controller.mjs", import.meta.url))], {
      encoding: "utf8", timeout: 60_000, env: { ...process.env, PRETEST_CTL_STATE: join(d3, "file", "state") },
    });
    ok(r.status === 1 && /^controller: the service, (not posting|posting as App [0-9]+)/m.test(r.stdout) && /^controller: /m.test(r.stderr) && !/unsettled|Warning: Detected/.test(r.stderr),
      `controller.mjs with no arguments (the installed unit) starts the service (exit ${r.status}; ${(r.stdout + r.stderr).trim().split("\n").slice(0, 2).join(" | ").slice(0, 160)})`);
    // (and as ctl-1's unit runs it: through a link, /opt/pretest-ctl/current/ci/pretest/controller.mjs. Node resolves
    //  the entry's links for import.meta.url but not process.argv[1], so a guard comparing the two as given never ran
    //  the service there: the unit exited 0 at once, silent (Dec 6). The repository's root through a link is that shape)
    const root = fileURLToPath(new URL("..", import.meta.url));
    symlinkSync(root, join(d3, "current"));
    const entry = join(d3, "current", "ci", "pretest", "controller.mjs");
    const l = spawnSync(process.execPath, [entry], { encoding: "utf8", timeout: 60_000, env: { ...process.env, PRETEST_CTL_STATE: join(d3, "file", "state") } });
    ok(l.status === 1 && /^controller: the service, (not posting|posting as App [0-9]+)/m.test(l.stdout),
      `controller.mjs run through a linked directory (ctl-1's /opt/pretest-ctl/current) starts the service (exit ${l.status}; ${JSON.stringify(l.stdout.split("\n")[0].slice(0, 100))})`);
    // (imported through the same link, it starts nothing: the guard still tells a run from an import)
    const imp = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(entry).href)})`],
      { encoding: "utf8", timeout: 60_000, env: { ...process.env, PRETEST_CTL_STATE: join(d3, "file", "state") } });
    ok(imp.status === 0 && imp.stdout === "", `controller.mjs imported through the link starts nothing (exit ${imp.status}, stdout ${JSON.stringify(imp.stdout.slice(0, 80))})`);
    // (every ci/pretest entry script has this same guard, comparing argv[1]'s real path; none compares it as given)
    // (with --preserve-symlinks-main, import.meta.url keeps the link's path: the service still starts)
    const pl = spawnSync(process.execPath, ["--preserve-symlinks-main", entry], { encoding: "utf8", timeout: 60_000, env: { ...process.env, PRETEST_CTL_STATE: join(d3, "file", "state") } });
    // (exactly one service: the entry, never also the copy service.mjs imports by its other path (Codex, Dec 6: two loops
    //  on a node without import.meta.main))
    const banners = (pl.stdout.match(/^controller: the service, /gm) ?? []).length;
    ok(pl.status === 1 && banners === 1, `... and with --preserve-symlinks-main too, exactly one service (exit ${pl.status}; ${banners} banners)`);
    // (every ci/pretest entry script has this same guard: node's import.meta.main, else argv[1] as given or resolved)
    const guard = 'if (typeof import.meta.main === "boolean") return import.meta.main;';
    const fallback = 'try { return import.meta.url === pathToFileURL(keep ? process.argv[1] : realpathSync(process.argv[1])).href; } catch { return false; }';
    for (const f of ["controller", "oneshot", "service", "table", "worker-run"]) {
      const src = readFileSync(join(root, "ci", "pretest", `${f}.mjs`), "utf8");
      ok(src.includes(guard) && src.includes(fallback) && !src.includes("pathToFileURL(process.argv[1]"), `${f}.mjs's entry guard is import.meta.main, else exactly one of argv[1] as given or resolved`);
    }
  } finally {
    rmSync(d3, { recursive: true, force: true });
  }
}

// ---- the unit's start, driven with fakes: a relative state directory is made absolute, the repositories are made,
// and the passes start
{
  const d4 = mkdtempSync(join(tmpdir(), "pretest-unit-start-"));
  try {
    const rel = relative(process.cwd(), join(d4, "state"));
    let ran = null, built = null;
    await S.unit({ state: rel, app: () => null, makeDeps: async (a) => ((built = a), { tag: "deps" }), run: async (a, d) => { ran = [a, d]; }, log: () => {} });
    ok(ran && ran[1].tag === "deps" && ran[0] === built && ran[0].bare === join(d4, "state", "bare.git") && existsSync(join(d4, "state", "bare.git", "HEAD")),
      "the unit's start makes a relative state directory absolute, makes its repositories, and starts the passes with its dependencies");
  } finally {
    rmSync(d4, { recursive: true, force: true });
  }
  // (a head the controller skipped, as it moved before the fetch, isn't counted as measured)
  const out5 = join(tmpdir(), `pretest-none-${process.pid}.jsonl`);
  const n5 = await S.pass({ out: out5, max: 5 }, { list: async () => [pr(31)], get: async () => pr(31), measure: async () => false, log: () => {} });
  ok(n5 === 0, "a head the controller didn't measure (moved before its fetch) isn't counted");
}

// ---- busy: marked while a measurement runs, gone after it, whether it returned or threw
{
  const d6 = mkdtempSync(join(tmpdir(), "pretest-busy-"));
  try {
    const f = join(d6, S.BUSY);
    let during = null;
    const r = await S.marked(d6, async () => { during = readFileSync(f, "utf8"); return 7; }, { pid: 4242 });
    ok(r === 7 && during === "4242\n" && !existsSync(f), "busy holds the pid while the measurement runs, and is gone after it");
    let threw = false;
    try { await S.marked(d6, async () => { throw new Error("x"); }); } catch { threw = true; }
    ok(threw && !existsSync(f), "... and gone after a measurement that threw, the error passed on");
    const g = join(d6, S.BUSY_SINCE);
    let since = null, pidAlone = null, arg = null;
    await S.marked(d6, async (st) => { arg = st; since = readFileSync(g, "utf8"); pidAlone = readFileSync(f, "utf8"); }, { pid: 4242, now: () => 1796700000999 });
    ok(arg === 1796700000999, "the measurement is given the run's start, the same moment busy-since holds (Codex on #6070 #1)");
    let bArg = null;
    await S.marked(d6, async (st, b) => { bArg = b; }, { pid: 4242, now: () => 1796700000999, steady: () => 5_000_000 });
    ok(bArg === 5_000_000, "... and the same start on the budget's clock (Codex on #6305: the deadline's origin never passes through the wall clock)");
    ok(/marked\(state, async \(started, budgetStart\) => .*budgetStart, prep \}/.test(readFileSync(join(fileURLToPath(new URL("..", import.meta.url)), "ci", "pretest", "service.mjs"), "utf8")) && /marked\(state, \(started, budgetStart\) => T\.measureTrain\(\{ [^}]*budgetStart \}/.test(readFileSync(join(fileURLToPath(new URL("..", import.meta.url)), "ci", "pretest", "service.mjs"), "utf8")), "... passed on to a PR's run and a train's");
    ok(since === "1796700000\n" && pidAlone === "4242\n" && !existsSync(g), "busy-since holds the run's start in Unix seconds (busy the pid alone, as before), and is gone after it");
    threw = false;
    try { await S.marked(d6, async () => { throw new Error("x"); }); } catch { threw = true; }
    ok(threw && !existsSync(g), "... busy-since gone after a measurement that threw too");
  } finally {
    rmSync(d6, { recursive: true, force: true });
  }
}

// ---- a deploy waiting (deploy-pending): no new run starts, PR's or train's, so it goes in the gap after the run in flight
{
  const d8 = mkdtempSync(join(tmpdir(), "pretest-pending-"));
  try {
    const f = join(d8, S.DEPLOY_PENDING);
    ok(!S.deployWaiting(d8), "no deploy-pending: nothing waits");
    writeFileSync(f, "");
    ok(S.deployWaiting(d8), "deploy-pending, fresh: a deploy is waiting");
    const old = (Date.now() - S.DEPLOY_PENDING_MS - 60_000) / 1000;
    utimesSync(f, old, old);
    ok(!S.deployWaiting(d8), "... one not touched in DEPLOY_PENDING_MS is stale: believed no more (a deploy that stopped looking can't stop the runs)");
    rmSync(f);
    writeFileSync(join(d8, "elsewhere"), "");
    symlinkSync(join(d8, "elsewhere"), f);
    ok(!S.deployWaiting(d8), "... a link is never believed");
    rmSync(f);
    mkdirSync(f);
    ok(!S.deployWaiting(d8), "... nor a directory");
    rmSync(f, { recursive: true });
    // (a pass with one waiting measures nothing, and doesn't even look at the trains or the PRs)
    const out = join(d8, "runs.jsonl");
    writeFileSync(f, "");
    const seen = [], logs = [];
    const n = await S.pass({ out, max: 5 }, { list: async () => { seen.push("list"); return [pr(41)]; }, get: async () => pr(41), measure: async () => { seen.push("measure"); return true; },
      trains: async () => { seen.push("trains"); return []; }, guard: async () => true, measureTrain: async () => true, log: (l) => logs.push(l) });
    ok(n === 0 && seen.length === 0 && logs.includes("service: a deploy of master is waiting: no new run until it's done"), `a deploy waiting: the pass starts no run (${seen.join()})`);
    rmSync(f);
    // (one that starts waiting during a pass: the PR in flight finishes, no later one starts)
    const ran = [];
    const n2 = await S.pass({ out, max: 5 }, { list: async () => [pr(51), pr(52), pr(53)], get: async (k) => pr(k), measure: async (k) => { ran.push(k); writeFileSync(f, ""); return true; }, log: () => {} });
    ok(n2 === 1 && ran.length === 1, `... one that begins waiting during a pass: the run in flight ends, no later one starts (${ran.join()})`);
    // (and the gap's train looks wait too)
    let looks = 0;
    await S.gapWithTrains({ out, max: 5 }, { trains: async () => { looks++; return []; }, guard: async () => true, measureTrain: async () => true }, { sleep: async () => {}, gap: S.PASS_GAP_MS, log: () => {} });
    ok(looks === 0, "... and the gap between passes starts no train while it waits");
    rmSync(f);
    await S.gapWithTrains({ out, max: 5 }, { trains: async () => { looks++; return []; }, guard: async () => true, measureTrain: async () => true }, { sleep: async () => {}, gap: S.PASS_GAP_MS, log: () => {} });
    ok(looks > 0, "... which it looks at again once the deploy is done");
    // (Codex on #6070 #2: trains too. The first train makes the marker while it runs: the second never starts, nor the PR)
    S.resetRulesState();
    const started = [];
    const trainsList = async () => [{ id: "t1", head: "1".repeat(40) }, { id: "t2", head: "2".repeat(40) }];
    const mt = async (t) => { started.push(t.id); writeFileSync(f, ""); return true; };
    await S.pass({ out, max: 5 }, { list: async () => [pr(61)], get: async (k) => pr(k), measure: async (k) => { started.push(k); return true; }, trains: trainsList, guard: async () => true, measureTrain: mt, log: () => {} });
    ok(JSON.stringify(started) === '["t1"]', `a deploy that begins waiting during a train: no second train, no PR (${JSON.stringify(started)})`);
    // (#6542: that skip names the deploy, and no failed run)
    rmSync(f);
    S.resetRulesState();
    const logsD = [];
    await S.pass({ out, max: 5 }, { list: async () => [], get: async (k) => pr(k), measure: async () => true, trains: trainsList, guard: async () => true, measureTrain: mt, log: (l) => logsD.push(l) });
    const skipsD = logsD.filter((l) => l.startsWith("service: no new train now"));
    ok(skipsD.length === 1 && skipsD[0] === "service: no new train now: a deploy is waiting", `... its skip logged as a deploy waiting, not a failed run (${JSON.stringify(skipsD)})`);
    rmSync(f);
    S.resetRulesState();
    const started2 = [];
    const logsG = [];
    await S.gapWithTrains({ out, max: 5 }, { trains: trainsList, guard: async () => true, measureTrain: async (t) => { started2.push(t.id); writeFileSync(f, ""); return true; } }, { sleep: async () => {}, gap: S.PASS_GAP_MS, log: (l) => logsG.push(l) });
    ok(JSON.stringify(started2) === '["t1"]', `... and in the gap between passes the same (${JSON.stringify(started2)})`);
    ok(logsG.filter((l) => l.startsWith("service: no new train now")).every((l) => l === "service: no new train now: a deploy is waiting") && logsG.some((l) => l.startsWith("service: no new train now")), `... its skip logged as a deploy waiting (${JSON.stringify(logsG)})`);
    rmSync(f);
    // (#2: a marker made while the PR's head is re-read stops that PR from starting)
    const ran3 = [];
    await S.pass({ out, max: 5 }, { list: async () => [pr(71)], get: async (k) => { writeFileSync(f, ""); return pr(k); }, measure: async (k) => { ran3.push(k); return true; }, log: () => {} });
    ok(ran3.length === 0, "a deploy that begins waiting during the PR's head refresh: that PR doesn't start");
    rmSync(f);
    // (backlog: a marker dated in the future is no marker)
    writeFileSync(f, "");
    const fut = (Date.now() + 24 * 3600_000) / 1000;
    utimesSync(f, fut, fut);
    ok(!S.deployWaiting(d8), "deploy-pending dated a day ahead is believed no more");
    rmSync(f);
  } finally {
    rmSync(d8, { recursive: true, force: true });
  }
}

// ---- the reap: only an earlier process's workers, by label and creation time
{
  const T0 = Date.parse("2026-12-07T02:01:39Z");
  const before = T0 - 30 * 60_000, after = T0 + 1000;
  const w = (name, labels, created) => ({ name, zone: "us-central1-a", status: "RUNNING", labels, created });
  const vms = [
    w("pretest-w-5161-mxckl5g0-0", { purpose: "pretest-worker", run: "5161-mxckl5g0" }, before),
    w("pretest-w-5161-mxckl5g0-1r", { purpose: "pretest-worker", run: "5161-mxckl5g0" }, before),
    w("pretest-w-5225-mxcmkaxi-0", { purpose: "pretest-worker", run: "5225-mxcmkaxi" }, after),
    w("pretest-w-5300-aaaa-0", { purpose: "pretest-worker", run: "5300-aaaa" }, before),
    w("pretest-w-preflight-1", { purpose: "pretest-preflight" }, before),
    w("pretest-w-9-x-0", { purpose: "pretest-worker", run: "8-x" }, before),
    w("pretest-w-9-y-0", { purpose: "pretest-worker" }, before),
    w("pretest-w-9-z-0", { run: "9-z" }, before),
    w("pretest-w-9-q-0", { purpose: "pretest-worker", run: "9-q" }, NaN),
    w("pretest-w-9-q-x", { purpose: "pretest-worker", run: "9-q" }, before),
    w("pretest-w-6-fail-0", { purpose: "pretest-worker", run: "6-fail" }, before),
  ];
  const deleted = [], logs = [], recs = [];
  const vm = { live: async () => vms.filter((v) => !deleted.includes(v.name)), destroy: async (n) => { if (n.includes("fail")) throw new Error("delete pretest-w-6-fail-0 503"); deleted.push(n); } };
  const gone = await S.reapOrphans(vm, { started: T0, own: new Set(["5300-aaaa"]), log: (l) => logs.push(l), record: (o) => recs.push(o), now: () => T0 + 5000, sleep: async () => {} });
  ok(JSON.stringify(gone) === JSON.stringify(["pretest-w-5161-mxckl5g0-0", "pretest-w-5161-mxckl5g0-1r"]) && JSON.stringify(deleted) === JSON.stringify(gone),
    `the reap deletes only workers of a run not its own, created before it started (${gone.join(" ")})`);
  ok(!deleted.some((n) => /5225|5300|preflight|9-/.test(n)), "... never one created since, one of its own runs, a preflight VM, one whose run label doesn't match its name, one without the worker label or a run, one without a creation time, or a name that isn't <run>-<shard>");
  ok(logs.filter((l) => /^reap: pretest-w-5161-mxckl5g0-(0|1r) \(run 5161-mxckl5g0, created 2026-12-07T01:31:39\.000Z, before this process\): deleted$/.test(l)).length === 2, "... logging each delete with its run and creation time");
  ok(logs.some((l) => /^reap: pretest-w-6-fail-0 \(run 6-fail\): the delete failed, left to its lifetime limit: delete pretest-w-6-fail-0 503$/.test(l)), "... and a failed delete logged, the rest still done");
  ok(JSON.stringify(recs) === JSON.stringify(gone.map((n) => ({ v: 1, event: "reap", vm: n, run: "5161-mxckl5g0", created: "2026-12-07T01:31:39.000Z", at: "2026-12-07T02:01:44.000Z", why: "left by an earlier process" }))),
    "... each delete recorded for runs.jsonl with its reason (a failed one isn't)");
  ok(S.measured(recs.map((r) => JSON.stringify(r)).join("\n")).size === 0, "... and a reap record is never read as a measured head");
  let gone2 = false;
  const n2 = await S.reapOrphans({ live: async () => (gone2 ? [] : [vms[0]]), destroy: async () => { gone2 = true; } }, { started: T0, log: () => {}, record: () => { throw new Error("disk full"); }, sleep: async () => {} });
  ok(n2.length === 1, "a record that fails never costs the reap");
  // (Codex on #6070: a delete that returns but leaves the VM running (an operation that ended in INTERNAL_ERROR) is no reap)
  const logs3 = [], recs3 = [];
  const n3 = await S.reapOrphans({ live: async () => [vms[0]], destroy: async () => {} }, { started: T0, log: (l) => logs3.push(l), record: (o) => recs3.push(o), sleep: async () => {} });
  ok(n3.length === 0 && recs3.length === 0 && logs3.some((l) => /still listed: left to its lifetime limit/.test(l)), "a delete that returned with the VM still listed is no reap: none counted, no record, said so");
  let first = true;
  const logs4 = [], recs4 = [];
  const n4 = await S.reapOrphans({ live: async () => { if (first) { first = false; return [vms[0]]; } throw new Error("list 503"); }, destroy: async () => {} }, { started: T0, log: (l) => logs4.push(l), record: (o) => recs4.push(o), sleep: async () => {} });
  // (a PENDING delete: the VM is still listed on the first reading after it, gone on the next: one reap, one record)
  let reads = 0;
  const recs5 = [], waits5 = [];
  const n5 = await S.reapOrphans({ live: async () => (reads++ < 2 ? [vms[0]] : []), destroy: async () => {} }, { started: T0, log: () => {}, record: (o) => recs5.push(o), sleep: async (ms) => { waits5.push(ms); } });
  ok(n5.length === 1 && recs5.length === 1 && JSON.stringify(waits5) === JSON.stringify([S.REAP_CONFIRM_MS]), `a delete still running at the first reading, done at the next: confirmed then, one reap and one record (${n5.length}, waits ${waits5})`);
  const waits6 = [];
  await S.reapOrphans({ live: async () => [vms[0]], destroy: async () => {} }, { started: T0, log: () => {}, sleep: async (ms) => { waits6.push(ms); } });
  ok(waits6.length === S.REAP_CONFIRM_TRIES - 1, `a VM that stays listed is read ${S.REAP_CONFIRM_TRIES} times, then left (${waits6.length} waits)`);
  ok(n4.length === 0 && recs4.length === 0 && logs4.some((l) => /couldn't be read to confirm/.test(l)), "... nor one whose deletion the listing can't confirm");
  // (clean: every earlier worker confirmed gone; a failed delete, one still listed, or one unconfirmed isn't (Codex on #12059))
  ok(gone.clean === false && n2.clean === true && n3.clean === false && n4.clean === false && n5.clean === true, `a reap is clean only when every earlier worker is confirmed gone (${[gone.clean, n2.clean, n3.clean, n4.clean, n5.clean]})`);
  ok((await S.reapOrphans({ live: async () => [], destroy: async () => {} }, { started: T0, log: () => {}, sleep: async () => {} })).clean === true, "... and a reap with nothing to delete is clean");
  let threw = false;
  try { await S.reapOrphans(vm, { log: () => {} }); } catch { threw = true; }
  ok(threw && deleted.length === 2, "the reap refuses to run without the process's start time");
  // (Codex on #6305, final round: after a PENDING delete, a 200 listing whose worker's zone carries Compute's own
  //  UNREACHABLE warning (no top-level unreachables) proves nothing: no reap, no record. Through the real live())
  {
    const d9 = mkdtempSync(join(tmpdir(), "pretest-reap-unreach-"));
    try {
      // (two readings with the worker: the reap's own, and destroy's lookup of its zone; the confirmations after the
      //  delete have the zone UNREACHABLE)
      let lists = 0;
      const inst = { name: "pretest-w-5161-mxckl5g0-0", status: "RUNNING", labels: { purpose: "pretest-worker", run: "5161-mxckl5g0" }, creationTimestamp: new Date(T0 - 3_600_000).toISOString() };
      const api = async (method, path) => {
        if (method === "GET" && path.startsWith("/aggregated/instances")) return { status: 200, json: lists++ < 2 ? { items: { "zones/us-central1-b": { instances: [inst] } } } : { items: { "zones/us-central1-b": { warning: { code: "UNREACHABLE", message: "zone unreachable" } } } } };
        if (method === "DELETE") return { status: 200, json: { status: "PENDING" } };
        return { status: 404, json: {} };
      };
      const v9 = pretestVm({ api, spawn: () => { throw new Error("no spawn"); }, sleep: async () => {}, tmp: join(d9, "k"), ledger: join(d9, "l.jsonl") });
      const logs9 = [], recs9 = [];
      const n9 = await S.reapOrphans(v9, { started: T0, log: (l) => logs9.push(l), record: (o) => recs9.push(o), sleep: async () => {} });
      ok(n9.length === 0 && recs9.length === 0 && lists === 2 + S.REAP_CONFIRM_TRIES && logs9.some((l) => /couldn't be read to confirm/.test(l)), `a listing with the worker's zone UNREACHABLE confirms no reap: none counted, no record (${n9.length}, ${recs9.length})`);
      // (#6309, #6358: nor does it end the worker's spend: the ledger has the delete asked for, never done)
      const ops9 = readFileSync(join(d9, "l.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).op);
      ok(JSON.stringify(ops9) === JSON.stringify(["deleting"]), `... and the spend ledger has the delete only asked for, the run still open (${ops9})`);
    } finally { rmSync(d9, { recursive: true, force: true }); }
  }
  // (Codex on #11098: a reap whose PENDING delete a complete listing then confirms closes the run in the spend ledger
  //  before the reap returns. Through the real live())
  {
    const d10 = mkdtempSync(join(tmpdir(), "pretest-reap-ledger-"));
    try {
      let lists = 0;
      const inst = { name: "pretest-w-5161-mxckl5g0-0", status: "RUNNING", labels: { purpose: "pretest-worker", run: "5161-mxckl5g0" }, creationTimestamp: new Date(T0 - 3_600_000).toISOString() };
      const api = async (method, path) => {
        if (method === "GET" && path.startsWith("/aggregated/instances")) return { status: 200, json: lists++ < 3 ? { items: { "zones/us-central1-b": { instances: [inst] } } } : { items: {} } };
        if (method === "DELETE") return { status: 200, json: { status: "PENDING" } };
        return { status: 404, json: {} };
      };
      const L10 = join(d10, "l.jsonl");
      writeFileSync(L10, JSON.stringify({ op: "create", name: inst.name, zone: "us-central1-b", type: "n2d-standard-4", at: T0 - 3_600_000 }) + "\n");
      const v10 = pretestVm({ api, spawn: () => { throw new Error("no spawn"); }, sleep: async () => {}, tmp: join(d10, "k"), ledger: L10 });
      const n10 = await S.reapOrphans(v10, { started: T0, log: () => {}, record: () => {}, sleep: async () => {} });
      const ops10 = readFileSync(L10, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).op);
      ok(n10.length === 1 && JSON.stringify(ops10) === JSON.stringify(["create", "deleting", "delete"]), `a reap confirmed by a complete listing closes the run in the spend ledger (${n10.length}; ${ops10})`);
    } finally { rmSync(d10, { recursive: true, force: true }); }
  }
}

// ---- the unit's start: an earlier marker removed, the reap before the first pass with the start time, and a failed
// reap logged, never the end of the service
{
  const d7 = mkdtempSync(join(tmpdir(), "pretest-unit-reap-"));
  try {
    const st = join(d7, "state");
    const order = [], logs = [];
    let startedSeen = null;
    // (the marker an earlier process left, there before the start)
    mkdirSync(st, { recursive: true });
    writeFileSync(join(st, S.BUSY), "99999\n");
    writeFileSync(join(st, S.BUSY_SINCE), "1796700000\n");
    const makeDeps = async (a, { started }) => {
      startedSeen = started;
      order.push(["deps", existsSync(join(st, S.BUSY)) || existsSync(join(st, S.BUSY_SINCE))]);
      return { reap: async () => { order.push(["reap"]); throw new Error("list 503"); } };
    };
    await S.unit({ state: st, app: () => null, makeDeps, run: async () => { order.push(["run"]); }, log: (l) => logs.push(l), now: () => 5678 });
    ok(JSON.stringify(order) === JSON.stringify([["deps", false], ["reap"], ["run"]]), `the unit's start removes an earlier busy marker, then reaps, then runs its passes (${JSON.stringify(order)})`);
    ok(logs.some((l) => l === "reap: the look failed: list 503"), "... a reap that failed is logged and the passes still start");
    ok(startedSeen === 5678, "... and its dependencies get the time it started, for the reap");
    // (the reap's clean reaches the replay: an unended head isn't started again after an unclean reap, and is, once,
    //  after a clean one (review on #12059))
    for (const clean of [false, true]) {
      const stU = join(d7, `state-clean-${clean}`), dirU = join(d7, `replay-clean-${clean}`);
      mkdirSync(stU, { recursive: true }); mkdirSync(dirU, { recursive: true });
      const sha = (c) => c.repeat(40);
      const hU = { kind: "pretest-replay", lanes: 1, max_runs: 2, usd_cap: 50, image: "pretest-img-20261210-cccccccc", ci_local: sha("c") };
      const fU = join(dirU, "l.jsonl");
      writeFileSync(fU, [JSON.stringify(hU), ...[61, 62].map((pr) => JSON.stringify({ pr, head: sha("1"), base: sha("2"), tree: sha("3") }))].join("\n") + "\n");
      writeFileSync(join(stU, `replay-progress-${S.readReplay(fU).sha256}.json`), JSON.stringify({ since: Date.now() - 60_000, started: [61], finished: [] }) + "\n");
      const startsU = [];
      const makeDepsU = async () => ({
        reap: async () => Object.assign([], { clean }), workers: 64, budget: async () => 1000, newestImage: async () => hU.image, spentSince: async () => 0,
        deployWaiting: () => false, replayOne: async (p) => { startsU.push(p.pr); },
      });
      await S.unit({ state: stU, app: () => null, makeDeps: makeDepsU, run: async () => {}, log: () => {}, replayDir: dirU });
      ok(startsU.join() === (clean ? "61,62" : "62"), `the unit passes the reap's clean to the replay: ${clean ? "clean: the unended head is started again, once" : "not clean: the unended head isn't started again"} (starts ${startsU})`);
    }
  } finally {
    rmSync(d7, { recursive: true, force: true });
  }
}

// ---- lanes: several PRs at once (app.json "lanes", 1 to 4; 1 by default: one after another, as before)
{
  const dL = mkdtempSync(join(tmpdir(), "pretest-lanes-"));
  try {
    const out = join(dL, "runs.jsonl");
    // (each measure waits on its own gate, so the test sees how many run at once)
    const run = async (lanes, n, { failAt = -1, pendAt = -1 } = {}) => {
      let live = 0, peak = 0;
      const started = [], gates = [];
      const ps = Array.from({ length: n }, (_, i) => pr(60 + i));
      const passP = S.pass({ out, max: 10, ...(lanes ? { lanes } : {}) }, {
        list: async () => ps, get: async (k) => ps.find((p) => p.number === k),
        measure: (k) => new Promise((res, rej) => {
          live++; peak = Math.max(peak, live); started.push(k);
          if (started.length - 1 === pendAt) writeFileSync(join(dL, S.DEPLOY_PENDING), "");
          gates.push(() => { live--; started.length - 1 === failAt ? rej(new Error("GCP refused a right")) : res(true); });
          if (started.length - 1 === failAt) setImmediate(() => { live--; rej(new Error("GCP refused a right")); });
        }),
        log: () => {},
      });
      // (release the runs one at a time, oldest first, until the pass ends)
      let result, error = null, done = false;
      passP.then((r) => { result = r; done = true; }, (e) => { error = e; done = true; });
      for (let k = 0; !done && k < 200; k++) {
        await new Promise((r) => setImmediate(r));
        const g = gates.shift();
        if (g && (failAt < 0 || started.indexOf(started[0]) !== failAt)) g();
      }
      rmSync(join(dL, S.DEPLOY_PENDING), { force: true });
      return { peak, started, result, error };
    };
    const one = await run(undefined, 3);
    ok(one.peak === 1 && one.result === 3, `no lanes given: one run at a time, all measured (peak ${one.peak}, ${one.result})`);
    const two = await run(2, 5);
    ok(two.peak === 2 && two.result === 5 && two.started.length === 5, `lanes 2: two runs at once, never three, every PR measured (peak ${two.peak}, ${two.result})`);
    const four = await run(4, 3);
    ok(four.peak === 3 && four.result === 3, `lanes 4 with 3 PRs: all three at once (peak ${four.peak})`);
    // (a deploy waiting: no new lane starts; the runs in flight end; the pass ends after them)
    const dep = await run(2, 5, { pendAt: 1 });
    ok(dep.started.length === 2 && dep.result === 2, `a deploy waiting stops new lanes, the two in flight finish (${dep.started.length} started, ${dep.result})`);
  } finally { rmSync(dL, { recursive: true, force: true }); }
}
// (a run that fails (a refusal of rights): no new lane starts, and the pass throws once the lanes in flight have ended)
{
  const dL = mkdtempSync(join(tmpdir(), "pretest-lanes-f-"));
  try {
    const ps = [pr(70), pr(71), pr(72), pr(73)];
    const started = [], ended = [];
    let releaseOther;
    const other = new Promise((r) => { releaseOther = r; });
    const passP = S.pass({ out: join(dL, "runs.jsonl"), max: 10, lanes: 2 }, {
      list: async () => ps, get: async (k) => ps.find((p) => p.number === k),
      // (the first run started is slow; the second fails)
      measure: async (k) => {
        started.push(k);
        if (started.length === 1) { await other; ended.push(k); return true; }
        throw new Error("GCP refused a right the controller should have: stopped");
      },
      log: () => {},
    });
    let err = null, settled = false;
    passP.catch((e) => { err = e; }).finally(() => { settled = true; });
    for (let k = 0; k < 20; k++) await new Promise((r) => setImmediate(r));
    ok(!settled && started.length === 2, `a failed lane starts no new run, and the pass waits for the lane in flight (${started}, settled ${settled})`);
    releaseOther();
    await passP.catch(() => {});
    ok(/refused a right/.test(String(err?.message)) && ended.length === 1 && ended[0] === started[0] && started.length === 2, "... then throws the failure, the other run finished, nothing more started");
  } finally { rmSync(dL, { recursive: true, force: true }); }
}
// ---- Codex round 1 on #6430
{
  const dC = mkdtempSync(join(tmpdir(), "pretest-lanes-c-"));
  const tick = () => new Promise((r) => setImmediate(r));
  const ticks = async (n) => { for (let k = 0; k < n; k++) await tick(); };
  try {
    const out = join(dC, "runs.jsonl");
    // (#1: a lane fails while the next PR's head is re-read: that PR doesn't start)
    {
      const ps = [pr(90), pr(91)], started = [];
      let releaseGet, n = 0;
      const p1 = S.pass({ out, max: 10, lanes: 2 }, {
        list: async () => ps,
        get: (k) => (n++ === 0 ? Promise.resolve(ps.find((p) => p.number === k)) : new Promise((r) => { releaseGet = () => r(ps.find((p) => p.number === k)); })),
        measure: async (k) => { started.push(k); throw new Error("boom"); },
        log: () => {},
      });
      await ticks(30); releaseGet?.(); let e1 = null; await p1.catch((e) => { e1 = e; });
      ok(started.length === 1 && /boom/.test(String(e1?.message)), `a lane that failed during the next head's re-read: that PR never starts (${started.length} started)`);
    }
    // (#1: a lane fails while a train's guard is asked: the train doesn't run; #6542: the skip is logged as the lane's
    //  failure, and as a deploy waiting only when one is (the lane that fails makes the marker too in the second row))
    for (const deployToo of [false, true]) {
      // (the rules API's hourly budget, fresh for each row: the second one's asks would spend it for the later rows)
      S.resetRulesState();
      const ps = [pr(92), pr(93)], trainsRun = [], logs = [];
      let releaseGuard, failNow;
      const gate = new Promise((r) => { failNow = r; });
      const p2 = S.pass({ out, max: 10, lanes: 2 }, {
        list: async () => ps, get: async (k) => ps.find((p) => p.number === k),
        measure: async () => { await gate; if (deployToo) writeFileSync(join(dC, S.DEPLOY_PENDING), ""); throw new Error("boom"); },
        trains: async () => [{ id: "t1", head: "a".repeat(40) }],
        // (the first guard read waits for the test; later ones (#6537: the re-read after the drain) answer at once)
        guard: (() => { let n = 0; return () => (n++ === 0 ? new Promise((r) => { releaseGuard = () => r(true); }) : Promise.resolve(true)); })(),
        measureTrain: async (t) => { trainsRun.push(t.id); },
        log: (l) => logs.push(l),
      });
      p2.catch(() => {});
      // (the first train look at the pass's start: its guard answered false, so no train; the second, after the first PR)
      await ticks(10); releaseGuard?.(); await ticks(30); failNow(); await ticks(30); releaseGuard?.(); await p2.catch(() => {});
      rmSync(join(dC, S.DEPLOY_PENDING), { force: true });
      const skips = logs.filter((l) => l.startsWith("service: no new train now"));
      const want = deployToo ? "service: no new train now: a run failed, and a deploy is waiting" : "service: no new train now: a run failed";
      if (!deployToo) ok(trainsRun.length === 1, `no train starts once a lane has failed (the one before the failure only) (${trainsRun.length} trains)`);
      ok(trainsRun.length === 1 && skips.length > 0 && skips.every((l) => l === want), `... the train's skip logged as "${want}" (${JSON.stringify(skips)})`);
    }
    // (#2: a train's refusal of rights while a PR runs: the pass rejects only after that PR's run ended)
    {
      const ps = [pr(94), pr(95)], order = [];
      let releasePr;
      const p3 = S.pass({ out, max: 10, lanes: 2 }, {
        list: async () => ps, get: async (k) => ps.find((p) => p.number === k),
        measure: async (k) => { order.push(`start ${k}`); await new Promise((r) => { releasePr = r; }); order.push(`end ${k}`); return true; },
        trains: (() => { let c = 0; return async () => (c++ ? [{ id: "t2", head: "b".repeat(40) }] : []); })(),
        guard: async () => true,
        measureTrain: async () => { throw new Error("GCP refused a right the controller should have (train t2): stopped"); },
        log: () => {},
      });
      p3.catch((e) => order.push(`reject ${/refused a right/.test(e.message)}`));
      await ticks(40); order.push("release"); releasePr?.(); await p3.catch(() => {}); await ticks(5);
      ok(order.indexOf("reject true") > order.findIndex((x) => x.startsWith("end ")), `a train's refusal waits for the PR in flight before the pass rejects (${order.join(", ")})`);
    }
    // (#6: of two lanes' failures, a refusal of rights is the one thrown (its 60-minute cooldown), whichever came first)
    {
      const ps = [pr(96), pr(97)];
      let k = 0;
      const e6 = await S.pass({ out, max: 10, lanes: 2 }, {
        list: async () => ps, get: async (n) => ps.find((p) => p.number === n),
        // (both runs start before either fails: the first with a preflight error, the second, later, with a rights refusal)
        measure: async () => { const mine = k++; while (k < 2) await tick(); if (mine === 0) throw new Error("the §4 preflight didn't pass"); await tick(); throw new Error("GCP refused a right the controller should have (PR 97): stopped"); },
        log: () => {},
      }).catch((e) => e);
      ok(/refused a right/.test(String(e6?.message)), `a refusal of rights wins over an earlier error (${String(e6?.message).slice(0, 40)})`);
    }
    // (#7: a lane beyond the first only while the day's budget covers every run in flight and the new one)
    {
      const run7 = async (left, shards) => {
        const ps = [pr(100), pr(101), pr(102)];
        let live = 0, peak = 0;
        const gates = [];
        const p7 = S.pass({ out, max: 10, lanes: 3, ...(shards ? { shards } : {}) }, {
          list: async () => ps, get: async (n) => ps.find((p) => p.number === n), budget: async () => left,
          measure: () => new Promise((r) => { live++; peak = Math.max(peak, live); gates.push(() => { live--; r(true); }); }),
          log: () => {},
        });
        for (let k = 0; k < 300; k++) { await tick(); if (k % 20 === 19) gates.shift()?.(); }
        await p7;
        return peak;
      };
      const low = await run7(2 * S.RUN_RESERVE_USD - 0.01), ok3 = await run7(3 * S.RUN_RESERVE_USD), none = await run7(0);
      ok(low === 1 && ok3 === 3 && none === 1, `lanes by the day's budget: just under 2 runs' reserve gives 1 lane, 3 reserves give 3, none still runs one (${low}, ${ok3}, ${none})`);
      // (Codex's backlog on #26393: the reserve is the run's own shard count's, not the default's)
      const big = await run7(3, 16), usual = await run7(3);
      ok(big === 1 && usual === 2, `$3 left holds one run of 16 shards ($${S.runReserveUsd(16)}), two of ${C.SHARDS} (${big}, ${usual})`);
      // (Codex on #26647: exactly two reserves left, as a floating-point difference)
      const exact = await run7(centsShort(2 * S.RUN_RESERVE_USD));
      ok(exact === 2, `... and what is left holds two to the cent ($${centsShort(2 * S.RUN_RESERVE_USD)}: ${exact})`);
    }
    // (backlog: four lanes with five PRs: four at once, the fifth waits)
    {
      const ps = [pr(110), pr(111), pr(112), pr(113), pr(114)];
      let live = 0, peak = 0;
      const gates = [];
      const p8 = S.pass({ out, max: 10, lanes: 4 }, {
        list: async () => ps, get: async (n) => ps.find((p) => p.number === n),
        measure: () => new Promise((r) => { live++; peak = Math.max(peak, live); gates.push(() => { live--; r(true); }); }),
        log: () => {},
      });
      await ticks(40);
      const at = peak;
      for (let k = 0; k < 200; k++) { await tick(); if (k % 10 === 9) gates.shift()?.(); }
      ok(at === 4 && (await p8) === 5, `lanes 4 with five PRs: four at once, the fifth after (${at}, ${peak})`);
    }
  } finally { rmSync(dC, { recursive: true, force: true }); }
}
// (TESTS on #6430: the live dependencies pass the day's budget to pass(), from vm.capacity's dayUsdLeft)
ok(/budget: async \(\) => \(await vm\.capacity\(\)\)\.dayUsdLeft/.test(readFileSync(join(fileURLToPath(new URL("..", import.meta.url)), "ci", "pretest", "service.mjs"), "utf8")), "the service's deps give pass() the day's budget left (vm.capacity's dayUsdLeft)");
// (Codex on #6431 #1: a train runs alone: the PR runs in flight end before it starts, and none starts while it runs)
{
  const dT = mkdtempSync(join(tmpdir(), "pretest-lanes-tr-"));
  try {
    const ps = [pr(130), pr(131), pr(132)];
    const order = [];
    let releaseA;
    let looks = 0;
    const p = S.pass({ out: join(dT, "runs.jsonl"), max: 10, lanes: 3 }, {
      list: async () => ps, get: async (k) => ps.find((x) => x.number === k),
      measure: async (k) => { order.push(`start ${k}`); if (order.filter((x) => x.startsWith("start")).length === 1) await new Promise((r) => { releaseA = r; }); order.push(`end ${k}`); return true; },
      trains: async () => (looks++ === 1 ? [{ id: "9", head: "c".repeat(40) }] : []),
      guard: async () => true,
      measureTrain: async () => { order.push("train start"); await new Promise((r) => setTimeout(r, 20)); order.push("train end"); },
      log: () => {},
    });
    for (let k = 0; k < 40; k++) await new Promise((r) => setImmediate(r));
    const beforeRelease = [...order];
    releaseA?.();
    await p;
    const ts = order.indexOf("train start"), te = order.indexOf("train end");
    const firstEnd = order.findIndex((x) => x.startsWith("end "));
    ok(!beforeRelease.includes("train start") && ts > firstEnd && !order.slice(ts, te).some((x) => x.startsWith("start ")), `a train starts only after the PR run in flight ended, and no PR starts during it (${order.join(", ")})`);
  } finally { rmSync(dT, { recursive: true, force: true }); }
}
// (#3: the budget is read again after the head refresh: a reserve that fell meanwhile keeps the third lane waiting)
{
  const dB = mkdtempSync(join(tmpdir(), "pretest-lanes-b3-"));
  try {
    const ps = [pr(140), pr(141), pr(142)];
    let live = 0, peak = 0, gets = 0;
    const gates = [];
    const p = S.pass({ out: join(dB, "runs.jsonl"), max: 10, lanes: 3 }, {
      list: async () => ps,
      get: async (k) => { gets++; return ps.find((x) => x.number === k); },
      budget: async () => (gets >= 3 ? 3 * S.RUN_RESERVE_USD - 0.05 : 3 * S.RUN_RESERVE_USD),
      measure: () => new Promise((r) => { live++; peak = Math.max(peak, live); gates.push(() => { live--; r(true); }); }),
      log: () => {},
    });
    for (let k = 0; k < 300; k++) { await new Promise((r) => setImmediate(r)); if (k === 100) gates.shift()?.(); if (k > 150 && k % 20 === 0) gates.shift()?.(); }
    await p;
    ok(peak === 2, `the reserve fell from 3.75 to 3.70 during the third head's refresh: never three at once (${peak})`);
  } finally { rmSync(dB, { recursive: true, force: true }); }
}
// ---- Codex on #6537: nothing starts on a stale reading
{
  const dS = mkdtempSync(join(tmpdir(), "pretest-lanes-stale-"));
  const tick = () => new Promise((r) => setImmediate(r));
  try {
    // (#1: a lane fails while the next PR's budget read is pending, which then says $10: the PR doesn't start)
    {
      const ps = [pr(150), pr(151)], started = [];
      let failFirst, answerBudget;
      const p1 = S.pass({ out: join(dS, "a.jsonl"), max: 10, lanes: 2 }, {
        list: async () => ps, get: async (k) => ps.find((x) => x.number === k),
        budget: () => new Promise((r) => { answerBudget = () => r(10); }),
        measure: (k) => { started.push(k); return new Promise((_, rej) => { failFirst = () => rej(new Error("boom")); }); },
        log: () => {},
      });
      for (let k = 0; k < 40 && !answerBudget; k++) await tick();
      failFirst?.(); for (let k = 0; k < 10; k++) await tick();
      answerBudget?.();
      let e1 = null; await p1.catch((e) => { e1 = e; });
      ok(started.length === 1 && /boom/.test(String(e1?.message)), `a lane failing during the next budget read: no new PR starts (${started.length} started)`);
    }
    // (#2: the second PR waits for a lane on the budget and is closed meanwhile, same head: it doesn't start)
    {
      const p150 = pr(160), p161 = pr(161);
      const started = [], reads = {};
      let release, released = false, budgetReads = 0;
      const p2 = S.pass({ out: join(dS, "b.jsonl"), max: 10, lanes: 2 }, {
        list: async () => [p150, p161],
        // (whichever PR is read a second time without having started has been closed meanwhile, same head)
        get: async (k) => { reads[k] = (reads[k] ?? 0) + 1; const p = k === 160 ? p150 : p161; return reads[k] >= 2 && !started.includes(k) ? { ...p, state: "closed" } : p; },
        // (room at the read before the head refresh, none at the read after it, room again once the first run ended)
        budget: async () => (released ? 10 : budgetReads++ === 0 ? 10 : S.RUN_RESERVE_USD),
        measure: (k) => { started.push(k); return new Promise((r) => { if (!release) release = () => { released = true; r(true); }; else r(true); }); },
        log: () => {},
      });
      for (let k = 0; k < 40; k++) await tick();
      release?.();
      await p2;
      ok(started.length === 1 && Object.values(reads).some((n) => n >= 2), `a PR closed while it waited for a lane is re-read and skipped (${started.join()}, reads ${JSON.stringify(reads)})`);
    }
    // (#3: the train's guard is removed while the lanes drain: the train doesn't run)
    {
      const ps = [pr(170), pr(171)];
      let release, guards = 0, trained = 0, looks = 0;
      const p3 = S.pass({ out: join(dS, "c.jsonl"), max: 10, lanes: 2 }, {
        list: async () => ps, get: async (k) => ps.find((x) => x.number === k),
        measure: () => new Promise((r) => { if (!release) release = () => r(true); else r(true); }),
        trains: async () => (looks++ === 1 ? [{ id: "7", head: "d".repeat(40) }] : []),
        guard: async () => guards++ === 0,
        measureTrain: async () => { trained++; },
        log: () => {},
      });
      for (let k = 0; k < 40; k++) await tick();
      release?.();
      await p3;
      ok(trained === 0 && guards >= 2, `a train whose guard was removed while the lanes drained isn't run (${trained} runs, ${guards} guard reads)`);
    }
    // (the test review on #6537: the guard true at the first ask, a throw at the re-ask after the drain: the train doesn't run)
    {
      S.resetRulesState();
      const ps = [pr(175), pr(176)];
      let release, guards = 0, trained = 0, looks = 0;
      const p4 = S.pass({ out: join(dS, "d.jsonl"), max: 10, lanes: 2 }, {
        list: async () => ps, get: async (k) => ps.find((x) => x.number === k),
        measure: () => new Promise((r) => { if (!release) release = () => r(true); else r(true); }),
        trains: async () => (looks++ === 1 ? [{ id: "8", head: "e".repeat(40) }] : []),
        guard: async () => { if (guards++ === 0) return true; throw new Error("rules API 502"); },
        measureTrain: async () => { trained++; },
        log: () => {},
      });
      for (let k = 0; k < 40; k++) await tick();
      release?.();
      await p4;
      ok(trained === 0 && guards === 2, `a guard re-ask that throws after the drain: the train isn't run (${trained} runs, ${guards} guard reads)`);
    }
    // (Codex's final round on #6537: ten guarded trains and no run in flight: one rules request each, as on base, and all ten run)
    {
      S.resetRulesState();
      const ts = Array.from({ length: 10 }, (_, k) => ({ id: String(300 + k), head: String(k).repeat(40) }));
      let guards = 0; const trained = [];
      await S.pass({ out: join(dS, "e.jsonl"), max: 10, lanes: 2 }, {
        list: async () => [], get: async () => null, measure: async () => true,
        trains: async () => ts, guard: async () => { guards++; return true; },
        measureTrain: async (t) => { trained.push(t.id); }, log: () => {},
      });
      ok(guards === 10 && trained.length === 10, `ten guarded trains, no run in flight: ${guards} rules requests (10 expected), ${trained.length} run`);
    }
    // (and the re-ask after a real drain counts against the same hourly budget: over it, the train waits for a later look)
    {
      S.resetRulesState();
      let t0 = 1_000_000; const clock = () => t0;
      const logs = [];
      // (nine unguarded branches spend nine asks)
      await S.passTrains(new Map(), { trains: async () => Array.from({ length: 9 }, (_, k) => ({ id: String(400 + k), head: "f".repeat(40) })), guard: async () => false, measureTrain: async () => {}, log: () => {}, now: clock });
      let guards = 0, trained = 0;
      await S.passTrains(new Map(), {
        trains: async () => [{ id: "500", head: "a".repeat(40) }], guard: async () => { guards++; return true; },
        measureTrain: async () => { trained++; }, log: (l) => logs.push(l), now: clock, beforeTrain: async () => true,
      });
      ok(guards === 1 && trained === 0 && logs.some((l) => /train 500: the rules API's hourly budget is spent/.test(l)), `a re-ask over the hourly budget: not asked (${guards} asks), not run (${trained}), looked at later`);
      // (not marked unguarded: an hour on, it's asked again (twice: the first ask and the re-ask) and runs)
      t0 += 60 * 60_000;
      await S.passTrains(new Map(), {
        trains: async () => [{ id: "500", head: "a".repeat(40) }], guard: async () => { guards++; return true; },
        measureTrain: async () => { trained++; }, log: () => {}, now: clock, beforeTrain: async () => true,
      });
      ok(guards === 3 && trained === 1, `an hour later the train is asked again and runs (${guards} asks, ${trained} runs)`);
      S.resetRulesState();
    }
    // (Codex's final round on #6537, backlog: room at the pre-refresh budget read, a lane fails during the post-refresh
    //  read, which then says $10 too: only the first PR starts)
    {
      const ps = [pr(180), pr(181)], started = [];
      let failFirst, answer = null, reads = 0;
      const p5 = S.pass({ out: join(dS, "f.jsonl"), max: 10, lanes: 2 }, {
        list: async () => ps, get: async (k) => ps.find((x) => x.number === k),
        budget: () => (reads++ === 0 ? Promise.resolve(10) : new Promise((r) => { answer = () => r(10); })),
        // (a second PR that did start ends at once, so the row fails rather than hangs)
        measure: (k) => { started.push(k); return started.length > 1 ? Promise.resolve(true) : new Promise((_, rej) => { failFirst = () => rej(new Error("boom")); }); },
        log: () => {},
      });
      for (let k = 0; k < 40 && !answer; k++) await tick();
      const atSecond = reads === 2;
      failFirst?.(); for (let k = 0; k < 10; k++) await tick();
      answer?.();
      let e5 = null; await p5.catch((e) => { e5 = e; });
      ok(atSecond && started.length === 1 && /boom/.test(String(e5?.message)), `a lane failing during the post-refresh budget read: no new PR starts (${started.length} started, at the second read ${atSecond})`);
    }
  } finally { rmSync(dS, { recursive: true, force: true }); }
}
// (Codex's final round on #6430: the last run in flight ends while the next lane's budget is read: no hang, it starts)
{
  const dH = mkdtempSync(join(tmpdir(), "pretest-lanes-h-"));
  try {
    const ps = [pr(120), pr(121)];
    let endFirst, budgetAsked;
    const firstDone = new Promise((r) => { endFirst = r; });
    let n = 0;
    const p = S.pass({ out: join(dH, "runs.jsonl"), max: 10, lanes: 2 }, {
      list: async () => ps, get: async (k) => ps.find((x) => x.number === k),
      budget: () => new Promise((r) => { budgetAsked = () => r(0.05); }),
      measure: async () => { if (n++ === 0) { await firstDone; } return true; },
      log: () => {},
    });
    for (let k = 0; k < 30 && !budgetAsked; k++) await new Promise((r) => setImmediate(r));
    endFirst();
    for (let k = 0; k < 10; k++) await new Promise((r) => setImmediate(r));
    budgetAsked?.();
    const res = await Promise.race([p, new Promise((r) => setTimeout(() => r("hung"), 2000))]);
    ok(res === 2, `the last run ending during the next lane's budget read: the pass goes on and measures both (${res})`);
  } finally { rmSync(dH, { recursive: true, force: true }); }
}
// (#4: the markers are never seen empty while runs start and end around one in flight; #5: a marker write that failed
//  leaves nothing behind)
{
  const dW = mkdtempSync(join(tmpdir(), "pretest-lanes-w-"));
  try {
    let endA;
    const a = S.marked(dW, () => new Promise((r) => { endA = r; }), { pid: 4242 });
    // (the deploy reads them from another process: a reader of its own, polling while the runs start and end)
    const { spawn } = await import("node:child_process");
    const reader = spawn(process.execPath, ["-e", `const fs = require("fs"); let bad = 0, n = 0; const end = Date.now() + 1500;
      while (Date.now() < end) { for (const f of ${JSON.stringify([join(dW, S.BUSY), join(dW, S.BUSY_SINCE)])}) { let t = null; try { t = fs.readFileSync(f, "utf8"); } catch {} n++; if (t !== null && !/^\\d+\\n$/.test(t)) bad++; } }
      process.stdout.write(bad + " " + n);`], { stdio: ["ignore", "pipe", "inherit"] });
    let readerOut = "";
    reader.stdout.on("data", (d) => { readerOut += d; });
    const readerDone = new Promise((r) => reader.on("close", r));
    let empty = 0;
    const t0 = Date.now();
    for (let k = 0; Date.now() - t0 < 1400; k++) await S.marked(dW, async () => { await new Promise((r) => setImmediate(r)); }, { pid: 4242 });
    await readerDone;
    const [bad, reads] = readerOut.split(" ").map(Number);
    ok(bad === 0 && reads > 1000, `another process reading the markers while runs start and end around one in flight never sees one partly written (${bad} bad of ${reads})`);
    for (let k = 0; k < 300; k++) {
      await S.marked(dW, async () => { for (const f of [S.BUSY, S.BUSY_SINCE]) if (!/^\d+\n$/.test(readFileSync(join(dW, f), "utf8"))) empty++; }, { pid: 4242 });
      for (const f of [S.BUSY, S.BUSY_SINCE]) if (!/^\d+\n$/.test(readFileSync(join(dW, f), "utf8"))) empty++;
    }
    endA(); await a;
    ok(empty === 0 && !existsSync(join(dW, S.BUSY)) && readdirSync(dW).length === 0, `300 runs around one in flight: the markers always whole, nothing left after (${empty} bad reads, ${readdirSync(dW)})`);
    mkdirSync(join(dW, S.BUSY));
    writeFileSync(join(dW, S.BUSY, "x"), "");
    let threw = false;
    try { await S.marked(dW, async () => 1, { pid: 4242 }); } catch { threw = true; }
    rmSync(join(dW, S.BUSY), { recursive: true, force: true });
    await S.marked(dW, async () => 1, { pid: 4242 });
    ok(threw && !existsSync(join(dW, S.BUSY)) && !existsSync(join(dW, S.BUSY_SINCE)), "a marker write that failed: that run isn't tracked, and the next run's end removes both markers");
    // (Codex's final round on #6430: a failed write leaves no busy-since and no temporary file behind)
    mkdirSync(join(dW, S.BUSY));
    writeFileSync(join(dW, S.BUSY, "x"), "");
    try { await S.marked(dW, async () => 1, { pid: 4242 }); } catch { /* expected */ }
    const left = readdirSync(dW).filter((f) => f !== S.BUSY);
    rmSync(join(dW, S.BUSY), { recursive: true, force: true });
    ok(left.length === 0, `a failed marker write leaves nothing of its own behind (${left.join(",") || "none"})`);
  } finally { rmSync(dW, { recursive: true, force: true }); }
}
// (one lane: the trains are looked at only once the run before has ended, as before lanes)
{
  const dT = mkdtempSync(join(tmpdir(), "pretest-lanes-t-"));
  try {
    const ps = [pr(80), pr(81)];
    const order = [];
    let release;
    await Promise.all([
      S.pass({ out: join(dT, "runs.jsonl"), max: 10 }, {
        list: async () => ps, get: async (k) => ps.find((p) => p.number === k),
        measure: async (k) => { order.push(`start ${k}`); if (order.length === 1) await new Promise((r) => { release = r; }); order.push(`end ${k}`); return true; },
        trains: async () => { order.push("trains"); return []; }, guard: async () => false, measureTrain: async () => {}, log: () => {},
      }),
      (async () => { for (let k = 0; k < 500 && !release; k++) await new Promise((r) => setImmediate(r)); for (let k = 0; k < 20; k++) await new Promise((r) => setImmediate(r)); release?.(); })(),
    ]);
    const j = order.lastIndexOf("trains");
    ok(order.filter((x) => x === "trains").length === 2 && j > order.findIndex((x) => x.startsWith("end ")), `with one lane, the trains are looked at after the run before ended (${order.join(", ")})`);
  } finally { rmSync(dT, { recursive: true, force: true }); }
}
// (marked with runs at once: busy while any is in flight; busy-since the NEWEST run's start, so the deploy's wait covers
//  every run's budget; gone when the last ends)
{
  const dM = mkdtempSync(join(tmpdir(), "pretest-lanes-m-"));
  try {
    let t = 1_796_700_000_000, endA, endB;
    const a = S.marked(dM, () => new Promise((r) => { endA = r; }), { pid: 4242, now: () => t, steady: () => 0 });
    t += 600_000;
    const b = S.marked(dM, () => new Promise((r) => { endB = r; }), { pid: 4242, now: () => t, steady: () => 0 });
    const since = () => readFileSync(join(dM, S.BUSY_SINCE), "utf8").trim();
    ok(since() === String(Math.floor((1_796_700_000_000 + 600_000) / 1000)), `two runs: busy-since is the newer one's start (${since()})`);
    endB(); await b;
    ok(existsSync(join(dM, S.BUSY)) && since() === String(Math.floor(1_796_700_000_000 / 1000)), "the newer ends: busy stays, busy-since is the one still in flight");
    endA(); await a;
    ok(!existsSync(join(dM, S.BUSY)) && !existsSync(join(dM, S.BUSY_SINCE)), "the last ends: both markers gone");
  } finally { rmSync(dM, { recursive: true, force: true }); }
}
// (the lock: the lanes' shared steps one at a time, in order; a step that throws doesn't block the next)
{
  const L = S.lock();
  let inside = 0, peak = 0;
  const step = (ms, fail = false) => L(async () => { inside++; peak = Math.max(peak, inside); await new Promise((r) => setTimeout(r, ms)); inside--; if (fail) throw new Error("x"); return ms; });
  const rs = await Promise.allSettled([step(20), step(5, true), step(1)]);
  ok(peak === 1 && rs[0].value === 20 && rs[1].status === "rejected" && rs[2].value === 1, `the lock runs one step at a time, and a failed one doesn't block the next (peak ${peak})`);
  const src = readFileSync(join(fileURLToPath(new URL("..", import.meta.url)), "ci", "pretest", "controller.mjs"), "utf8");
  ok(/await prep\(\(\) => preflight\(log\)\)/.test(src) && /const prepared = await prep\(async \(\) => \{\s*if \(typeof a\.prep === "function"\) \{\s*const r = await prepareInThread\(/.test(src) && /planShards\(masterPlan\(/.test(src.slice(src.indexOf("const prepared"), src.indexOf("if (prepared == null)"))),
    "the controller's preflight and each PR's fetch, merge and plan run under the lanes' lock");
  const ssrc = readFileSync(join(fileURLToPath(new URL("..", import.meta.url)), "ci", "pretest", "service.mjs"), "utf8");
  ok(/measureTrain: \(t\) => prep\(\(\) => marked\(/.test(ssrc), "... and a train whole");
}
// (app.json's lanes: 1 to 4, as JSON text; absent: 1)
{
  const dA = mkdtempSync(join(tmpdir(), "pretest-lanes-a-"));
  try {
    const f = join(dA, "app.json");
    const rd = (txt) => { writeFileSync(f, txt); try { return S.readApp(f); } catch (e) { return e.message; } };
    ok(rd('{"app_id": 6050750}').lanes === 1 && rd('{"app_id": 6050750, "lanes": 3}').lanes === 3 && rd('{"app_id": 6050750, "lanes": 4}').lanes === 4, "lanes: absent is 1; 3 and 4 are read");
    ok(rd('{"app_id": 6050750, "lanes": 5}').lanes === 5 && rd('{"app_id": 6050750, "lanes": 64}').lanes === 64, "lanes: 5 and 64 (MAX_LANES) are read");
    for (const bad of ['65', '0', '"3"', '2.0', '-1', '[2]', '640', '64.0']) ok(/lanes isn't 1 to 64/.test(String(rd(`{"app_id": 6050750, "lanes": ${bad}}`))), `lanes ${bad} is refused`);
    ok(S.unitArgs({ appId: "6050750", kmsKeyVersion: 1, lanes: 3 }, dA).lanes === 3 && S.unitArgs(null, dA).lanes === 1, "the unit's arguments carry the lanes");
  } finally { rmSync(dA, { recursive: true, force: true }); }
}

// ---- a replay list (coordinator's ruling, Dec 10): header limits, the image gate, lanes, the spend cap, done once
{
  const dR = mkdtempSync(join(tmpdir(), "pretest-replay-"));
  try {
    const sha = (c) => c.repeat(40);
    const head = { kind: "pretest-replay", lanes: 3, max_runs: 40, usd_cap: 60, image: "pretest-img-20261210-cccccccc", ci_local: sha("c") };
    const line = (pr) => JSON.stringify({ pr, head: sha("1"), base: sha("2"), tree: sha("3"), gh_run_id: 1, gh_completed_at: "2026-12-09T00:00:00Z" });
    const write = (h, prs) => { const f = join(dR, `l-${Math.random().toString(36).slice(2)}.jsonl`); writeFileSync(f, [JSON.stringify(h), ...prs.map(line)].join("\n") + "\n"); return f; };
    const bad = (h, prs) => { try { S.readReplay(write(h, prs)); return false; } catch { return true; } };
    ok(!bad(head, [1, 2]) && bad({ ...head, lanes: 25 }, [1]) && bad({ ...head, max_runs: 41 }, [1]) && bad({ ...head, usd_cap: 61 }, [1]) && bad({ ...head, image: "other" }, [1]) && bad({ ...head, kind: "x" }, [1]) && bad(head, []) && bad(head, [1, 1]) && bad({ ...head, max_runs: 1 }, [1, 2]), "the replay header: lanes <= 24, max_runs <= 40, usd_cap <= 60, a pretest-img image, a list within max_runs, each PR once");
    const out = join(dR, "runs.jsonl");
    const mk = (over = {}) => {
      let inFlight = 0, most = 0, left = 100;
      const ran = [];
      const d = {
        workers: 64, budget: async () => 1000, newestImage: async () => head.image, spentSince: async () => 100 - left,
        replayOne: async (p, meta) => { inFlight++; most = Math.max(most, inFlight); await new Promise((r) => setTimeout(r, 5)); ran.push([p.pr, meta.image, meta.sha256]); left -= over.cost ?? 1; inFlight--; },
        ...over.d,
      };
      return { d, ran, most: () => most };
    };
    const f = write(head, [1, 2, 3, 4, 5, 6, 7]);
    const m1 = mk({ d: { newestImage: async () => "pretest-img-20261209-bbbbbbbb" } });
    const r1 = await S.runReplay({ out }, m1.d, f, { log: () => {} });
    ok(r1.skipped === "image" && m1.ran.length === 0 && !existsSync(join(dR, S.REPLAY_DONE(S.readReplay(f).sha256))), "a newest image that isn't the list's: nothing runs, not marked done");
    const m2 = mk();
    const r2 = await S.runReplay({ out }, m2.d, f, { log: () => {} });
    const { sha256 } = S.readReplay(f);
    ok(r2.ran === 7 && m2.most() === 3 && m2.ran.every(([, img, s]) => img === head.image && s === sha256), `every head runs, at most the header's lanes at once, each on the list's image with its sha256 (${m2.most()} at once)`);
    ok(existsSync(join(dR, S.REPLAY_DONE(sha256))) && readFileSync(out, "utf8").includes(`"event":"replay"`), "done: a marker keyed by the list's sha256, and a summary line");
    const m3 = mk();
    ok((await S.runReplay({ out }, m3.d, f, { log: () => {} })).skipped === "done" && m3.ran.length === 0, "a list already done doesn't run again");
    // (heads at once never more than the workers hold whole: 22 workers / 11 shards = 2, under the header's 3 lanes; fewer
    //  workers than one head's shards, or none known: not run, not marked done)
    {
      const mW = mk({ d: { workers: 22 } });
      const fW = write(head, [1, 2, 3, 4, 5]);
      const rW = await S.runReplay({ out }, mW.d, fW, { log: () => {} });
      ok(rW.ran === 5 && mW.most() === 2, `at most floor(workers / shards) heads at once (${mW.most()} at once)`);
      const mS = mk({ d: { workers: 24 } });
      const rS = await S.runReplay({ out, shards: 12 }, mS.d, write(head, [1, 2, 3]), { log: () => {} });
      ok(rS.ran === 3 && mS.most() === 2, `the shards per head are the run's own (24 workers / 12 shards: ${mS.most()} at once)`);
      for (const w of [10, 0, undefined, 11.5]) {
        const mN = mk({ d: { workers: w } });
        const fN = write(head, [1, 2]);
        const rN = await S.runReplay({ out }, mN.d, fN, { log: () => {} });
        ok(rN.skipped === "workers" && mN.ran.length === 0 && !existsSync(join(dR, S.REPLAY_DONE(S.readReplay(fN).sha256))), `workers ${w}: no head runs, not marked done`);
      }
    }
    // (Codex on #26392: the reserve is a run's dearest case at the run's own shard count, so a replay starts a head only when
    //  that fits: 11 workers for the 120-minute budget at $0.06 an hour are $1.32, and a cap of $1.25 let one in)
    {
      const dearest = (shards) => shards * (C.RUN_BUDGET_MIN / 60) * Math.max(...Object.values(SPOT_USD_PER_HOUR));
      ok([1, 8, C.SHARDS, 12, 16].every((k) => S.runReserveUsd(k) >= dearest(k) && S.runReserveUsd(k) < 1.1 * dearest(k) + 0.01) && S.RUN_RESERVE_USD === S.runReserveUsd(C.SHARDS),
        `a run's reserve holds its dearest case, and little more ($${S.RUN_RESERVE_USD} for $${dearest(C.SHARDS).toFixed(2)} at ${C.SHARDS} shards)`);
      // (Codex's backlog on #26393: the three minutes to delete the machines, written out here, not read from the service)
      const price = Math.max(...Object.values(SPOT_USD_PER_HOUR));
      ok([1, 8, 11, 16].every((k) => S.runReserveUsd(k) >= k * (123 / 60) * price - 1e-9), `... and three minutes more to delete the machines ($${S.runReserveUsd(11)} for 11 shards)`);
      let pr = 900;
      // (a list of its own each time: a replay keeps its progress by the list's text)
      const at = async (cap, shards) => {
        const m = mk({ cost: dearest(shards ?? C.SHARDS) });
        const r = await S.runReplay({ out, ...(shards ? { shards } : {}) }, m.d, write({ ...head, usd_cap: cap, lanes: 1, max_runs: 1 }, [++pr]), { log: () => {} });
        return { ran: m.ran.length, spent: await m.d.spentSince(), stopped: r.stopped ?? "" };
      };
      const low = await at(1.25), under = await at(S.RUN_RESERVE_USD - 0.01), fits = await at(S.RUN_RESERVE_USD), eight = await at(1.25, 8);
      ok(low.ran === 0 && under.ran === 0 && /cap .* would be passed/.test(low.stopped), `a cap under a head's dearest case starts none (${low.stopped})`);
      ok(fits.ran === 1 && fits.spent <= S.RUN_RESERVE_USD, `a cap that holds it starts the head, which at its dearest stays within ($${fits.spent.toFixed(2)})`);
      ok(eight.ran === 1 && eight.spent <= 1.25, `... by the run's own shard count: 8 shards fit a cap of $1.25 ($${eight.spent.toFixed(2)})`);
      // (Codex's backlog on #26392 and #26393: what's left is exactly the reserve, but not as a floating-point difference)
      for (const cost of [1, 0.6600000000000001]) {
        const m = mk({ cost, d: { spentSince: async () => (m.ran.length ? cost : 0) } }), cap = Math.round((cost + S.RUN_RESERVE_USD) * 100) / 100;
        ok(cap - cost < S.RUN_RESERVE_USD, `(... $${cap} less ${cost} is under the reserve as a floating-point number)`);
        await S.runReplay({ out }, m.d, write({ ...head, usd_cap: cap, lanes: 1 }, [++pr, ++pr]), { log: () => {} });
        ok(m.ran.length === 2, `a cap of $${cap} after a head of $${cost.toFixed(2)} holds a second one to the cent (${m.ran.length} ran)`);
      }
      const last = mk({ d: { budget: async () => centsShort(S.RUN_RESERVE_USD) } });
      await S.runReplay({ out }, last.d, write({ ...head, lanes: 1, max_runs: 1 }, [++pr]), { log: () => {} });
      ok(last.ran.length === 1, `... and so does a day's budget with exactly one head's reserve left ($${centsShort(S.RUN_RESERVE_USD)})`);
      const day = mk({ d: { budget: async () => S.RUN_RESERVE_USD - 0.01 } });
      await S.runReplay({ out }, day.d, write(head, [1]), { log: () => {} });
      ok(day.ran.length === 0, "... and a day's budget under it starts none");
    }
    // (Codex on #10395: the heads in flight and the new one, each at RUN_RESERVE_USD, must fit the day's budget left and
    //  what's left of usd_cap; a day that can't hold one more head waits for a head to end, and with none in flight the
    //  list stops, not done)
    {
      const R = S.RUN_RESERVE_USD;
      const mB = mk({ d: { budget: async () => 2 * R - 0.01 } });
      const rB = await S.runReplay({ out }, mB.d, write(head, [1, 2, 3, 4]), { log: () => {} });
      ok(rB.ran === 4 && mB.most() === 1, `a day's budget left for one head's reserve: one head at a time, all run (${mB.most()} at once)`);
      const mB3 = mk({ d: { budget: async () => 3 * R } });
      const rB3 = await S.runReplay({ out }, mB3.d, write(head, [21, 22, 23, 24, 25]), { log: () => {} });
      ok(rB3.ran === 5 && mB3.most() === 3, `room for three heads' reserve: three at once (${mB3.most()})`);
      const mZ = mk({ d: { budget: async () => R - 0.01 } });
      const fZ = write(head, [1, 2]);
      const rZ = await S.runReplay({ out }, mZ.d, fZ, { log: () => {} });
      ok(mZ.ran.length === 0 && /day's budget/.test(rZ.stopped ?? "") && !existsSync(join(dR, S.REPLAY_DONE(S.readReplay(fZ).sha256))), `a day's budget left under one head's reserve: none starts, not marked done (${rZ.stopped})`);
      const mT = mk({ d: { budget: async () => { throw new Error("capacity read failed"); } } });
      const fT = write(head, [1, 2]);
      const rT = await S.runReplay({ out }, mT.d, fT, { log: () => {} });
      ok(mT.ran.length === 0 && /read failed/.test(rT.stopped ?? "") && !existsSync(join(dR, S.REPLAY_DONE(S.readReplay(fT).sha256))), `the day's budget unreadable: none starts, not marked done`);
      const mW = mk();
      const rW2 = await S.runReplay({ out }, mW.d, write({ ...head, usd_cap: 3 * R - 0.01 }, [1, 2, 3, 4]), { log: () => {} });
      ok(mW.most() === 2 && rW2.ran === 3, `what's left of usd_cap holds the heads in flight at their reserve: 2 at once under a cap just short of 3 (${mW.most()}, ${rW2.ran} run)`);
      // (the replay review on #10395: a head that ends while another lane's read is pending frees its reserve, but that read may not
      //  have its spend: the lane reads again, so with one reserve's room only the first head starts, for the window cap
      //  and for the day's budget alike)
      for (const which of ["window", "day"]) {
        let spent = 0, calls = 0, bcalls = 0;
        const events = [];
        const late = (v) => new Promise((r) => setTimeout(() => r(v), 15));
        const dX = {
          workers: 64, newestImage: async () => head.image,
          // (every read after the first answers late, with the spend as it was when asked: the second lane's first read
          //  was asked before head 1 ended and answers after, before the first lane's next read does)
          spentSince: async () => { const v = spent; return which === "day" || ++calls === 1 ? v : late(v); },
          // (and for the day: every budget read after the first answers late, as it was when asked)
          budget: async () => { if (which !== "day") return 1000; const v = R - spent; return ++bcalls === 1 ? v : late(v); },
          replayOne: async (p) => { events.push(`start:${p.pr}`); await new Promise((r) => setTimeout(r, 5)); spent += R; events.push(`finish:${p.pr}`); },
        };
        const fX = write({ ...head, lanes: 2, usd_cap: which === "window" ? R : 60 }, which === "window" ? [41, 42] : [43, 44]);
        const rX = await S.runReplay({ out }, dX, fX, { log: () => {} });
        ok(events.filter((e) => e.startsWith("start")).length === 1 && spent <= R, `${which}: a head ending during another lane's read doesn't let a second head pass the cap (${events.join(" ")}, $${spent}, ${rX.stopped})`);
      }
      // (the security review on #10395: a spend that isn't a finite number fails closed, as a failed read: none starts, not done)
      for (const v of [NaN, undefined, "3", Infinity]) {
        const mNaN = mk({ d: { spentSince: async () => v } });
        const fNaN = write(head, [31, 32]);
        const rNaN = await S.runReplay({ out }, mNaN.d, fNaN, { log: () => {} });
        ok(mNaN.ran.length === 0 && /read failed/.test(rNaN.stopped ?? "") && !existsSync(join(dR, S.REPLAY_DONE(S.readReplay(fNaN).sha256))), `a spend of ${String(v)}: none starts, not marked done`);
      }
    }
    const m4 = mk({ cost: 25 });
    const r4 = await S.runReplay({ out }, m4.d, write({ ...head, usd_cap: 50, lanes: 1 }, [1, 2, 3, 4]), { log: () => {} });
    ok(r4.ran === 2 && /cap/.test(r4.stopped ?? ""), `no new head once the spend reaches the cap (${r4.ran} run, ${r4.stopped})`);
    // (Codex on #9917: no pin twice or past the end; a head that throws doesn't stop the list; the cap holds across a
    //  new UTC day; a waiting deploy stops new heads and leaves the list not done; ci_local must be the image's sha)
    {
      const f3 = write({ ...head, lanes: 2 }, [1, 2, 3]);
      let left = 100, reads = 0;
      const started = [];
      const d3 = { workers: 64, budget: async () => 1000, newestImage: async () => head.image, spentSince: async () => { reads++; await new Promise((r) => setTimeout(r, reads % 2 ? 7 : 1)); return 100 - left; },
        replayOne: async (p) => { started.push(p.pr); if (p.pr === 2) throw new Error("preflight failed"); await new Promise((r) => setTimeout(r, 3)); } };
      const r3 = await S.runReplay({ out }, d3, f3, { log: () => {} });
      ok(JSON.stringify([...started].sort()) === "[1,2,3]" && r3.ran === 2 && r3.failed === 1 && existsSync(join(dR, S.REPLAY_DONE(S.readReplay(f3).sha256))), `two lanes, three pins: each started once, none past the end; a failing head is counted and the list still finishes (${started})`);
      // (the window's spend is the ledger's since the list first started (spentSince), so a restart and a new day both
      //  keep it; and a restart resumes after the heads already started (the replay review on #9917))
      const fR = write({ ...head, usd_cap: 10, max_runs: 2, lanes: 1 }, [1, 2]);
      let spentR = 0, deploy = false;
      const starts = [], sinceSeen = [];
      const dRs = { workers: 64, budget: async () => 1000, newestImage: async () => head.image, spentSince: async (t) => { sinceSeen.push(t); return spentR; }, deployWaiting: () => deploy,
        replayOne: async (p) => { starts.push(p.pr); spentR += 6; deploy = true; } };
      const r7a = await S.runReplay({ out }, dRs, fR, { log: () => {} });
      deploy = false;
      const r7b = await S.runReplay({ out }, dRs, fR, { log: () => {} });
      ok(starts.join() === "1,2" && /deploy/.test(r7a.stopped ?? "") && new Set(sinceSeen).size === 1, `a restart after a deploy resumes after the heads started, never one twice (starts ${starts}), on the spend since the first start`);
      // (a process cut off mid-head (a kill, a crash, ctl-1 preempted): the head started but never ended is started again,
      //  once; one lost a second time isn't; a progress file from before "finished" keeps the old rule (coordinator, Dec 11))
      {
        const fK = write({ ...head, usd_cap: 50, max_runs: 4, lanes: 1 }, [41, 42, 43, 44]);
        const progK = join(dR, `replay-progress-${S.readReplay(fK).sha256}.json`);
        const T = Date.now() - 60_000;
        writeFileSync(progK, JSON.stringify({ since: T, started: [41, 42], finished: [41] }) + "\n");
        const startsK = [], logsK = [];
        const dK = { workers: 64, budget: async () => 1000, newestImage: async () => head.image, spentSince: async () => 0, deployWaiting: () => false,
          replayOne: async (p) => { startsK.push(p.pr); if (p.pr === 43) throw new Error("killed"); } };
        // (43 "dies" as an error here, which is an end: finished, not lost)
        const rK = await S.runReplay({ out }, dK, fK, { log: (l) => logsK.push(l), reapClean: true });
        const pK = JSON.parse(readFileSync(progK, "utf8"));
        ok(startsK.join() === "42,43,44" && rK.ran === 2 && rK.failed === 1 && pK.since === T && JSON.stringify(pK.requeued) === "[42]"
          && [41, 42, 43, 44].every((pr) => pK.finished.includes(pr)) && logsK.some((l) => /1 started head\(s\) never ended \(a process cut off\): requeued once/.test(l)),
          `a head cut off with its process is started again, once, after the heads that ended (starts ${startsK}); the window's start is kept`);
        // (lost again after its requeue: not run a third time, counted as ended with no result)
        const fK2 = write({ ...head, usd_cap: 50, max_runs: 3, lanes: 1 }, [45, 46, 47]);
        const progK2 = join(dR, `replay-progress-${S.readReplay(fK2).sha256}.json`);
        writeFileSync(progK2, JSON.stringify({ since: T, started: [45, 46], finished: [45], requeued: [46] }) + "\n");
        const startsK2 = [];
        const rK2 = await S.runReplay({ out }, { ...dK, replayOne: async (p) => { startsK2.push(p.pr); } }, fK2, { log: () => {}, reapClean: true });
        ok(startsK2.join() === "47" && rK2.ran === 1 && JSON.parse(readFileSync(progK2, "utf8")).finished.includes(46), `a head lost twice isn't started a third time (starts ${startsK2})`);
        // (an old progress file, no "finished": every started head counts as ended, as before)
        const fK3 = write({ ...head, usd_cap: 50, max_runs: 3, lanes: 1 }, [48, 49, 50]);
        writeFileSync(join(dR, `replay-progress-${S.readReplay(fK3).sha256}.json`), JSON.stringify({ since: T, started: [48, 49] }) + "\n");
        const startsK3 = [];
        await S.runReplay({ out }, { ...dK, replayOne: async (p) => { startsK3.push(p.pr); } }, fK3, { log: () => {}, reapClean: true });
        ok(startsK3.join() === "50", `a progress file from before "finished": its started heads aren't run again (starts ${startsK3})`);
        // (Codex on #12059: not after a reap that didn't confirm every earlier worker gone (the old attempt may still run),
        //  and not a head whose result is already in runs.jsonl (killed after the result, before its end was saved))
        const fK4 = write({ ...head, usd_cap: 50, max_runs: 2, lanes: 1 }, [51, 52]);
        writeFileSync(join(dR, `replay-progress-${S.readReplay(fK4).sha256}.json`), JSON.stringify({ since: T, started: [51], finished: [] }) + "\n");
        const startsK4 = [], logsK4 = [];
        await S.runReplay({ out }, { ...dK, replayOne: async (p) => { startsK4.push(p.pr); } }, fK4, { log: (l) => logsK4.push(l) });
        ok(startsK4.join() === "52" && logsK4.some((l) => /aren't confirmed gone: not started again/.test(l)), `a reap not confirmed clean: the cut-off head isn't started again (starts ${startsK4})`);
        const outR = join(dR, "runs-recorded.jsonl");
        const fK5 = write({ ...head, usd_cap: 50, max_runs: 2, lanes: 1 }, [53, 54]);
        const sK5 = S.readReplay(fK5).sha256;
        writeFileSync(join(dR, `replay-progress-${sK5}.json`), JSON.stringify({ since: T, started: [53, 54], finished: [] }) + "\n");
        writeFileSync(outR, JSON.stringify({ v: 1, pr: 53, outcome: "green", replay: { pins_sha256: sK5 } }) + "\n" + JSON.stringify({ v: 1, pr: 54, outcome: "red", replay: { pins_sha256: "e".repeat(64) } }) + "\n");
        const startsK5 = [];
        await S.runReplay({ out: outR }, { ...dK, replayOne: async (p) => { startsK5.push(p.pr); } }, fK5, { log: () => {}, reapClean: true });
        ok(startsK5.join() === "54", `a head whose result is already recorded for this list isn't run again; another list's line doesn't count (starts ${startsK5})`);
        // (a runs file that can't be read, or a torn line naming this list: nothing is started again (Codex on #12059))
        for (const [what, a1, prep] of [["unreadable", 63, (f) => { writeFileSync(f, ""); chmodSync(f, 0o200); }], ["torn", 65, (f, sh) => writeFileSync(f, `{"v":1,"pr":65,"outcome":"gr` + JSON.stringify({ v: 1, pr: 65, outcome: "green", replay: { pins_sha256: sh } }) + "\n")]]) {
          const fT = write({ ...head, usd_cap: 50, max_runs: 2, lanes: 1 }, [a1, a1 + 1]);
          const sT = S.readReplay(fT).sha256, outT = join(dR, `runs-${what}.jsonl`);
          writeFileSync(join(dR, `replay-progress-${sT}.json`), JSON.stringify({ since: T, started: [a1], finished: [] }) + "\n");
          prep(outT, sT);
          const startsT = [], logsT = [];
          try { await S.runReplay({ out: outT }, { ...dK, replayOne: async (p) => { startsT.push(p.pr); } }, fT, { log: (l) => logsT.push(l), reapClean: true }); } finally { chmodSync(outT, 0o644); }
          ok(startsT.join() === String(a1 + 1) && logsT.some((l) => /runs\.jsonl couldn't be read whole: not started again/.test(l)), `a runs file ${what}: the cut-off head isn't started again (starts ${startsT})`);
        }
        // (a list's spend cap already reached: nothing starts, and the requeue log promises no start)
        const fK6 = write({ ...head, usd_cap: 2, max_runs: 1, lanes: 1 }, [55]);
        writeFileSync(join(dR, `replay-progress-${S.readReplay(fK6).sha256}.json`), JSON.stringify({ since: T, started: [55], finished: [] }) + "\n");
        const startsK6 = [], logsK6 = [];
        const rK6 = await S.runReplay({ out }, { ...dK, spentSince: async () => 5, replayOne: async (p) => { startsK6.push(p.pr); } }, fK6, { log: (l) => logsK6.push(l), reapClean: true });
        ok(startsK6.length === 0 && /cap/.test(rK6.stopped ?? "") && !logsK6.some((l) => /started again, once/.test(l)), `requeued at a reached cap: nothing starts, and no log says it did (${rK6.stopped})`);
        // (a head's end that can't be saved (a full disk) never strands the lane waiting on it: both heads run, list done)
        const dF2 = mkdtempSync(join(tmpdir(), "pretest-replay-enospc-"));
        try {
          const outF = join(dF2, "runs.jsonl");
          const fK7 = write({ ...head, usd_cap: 50, max_runs: 2, lanes: 2 }, [56, 57]);
          const startsK7 = [], logsK7 = [];
          // (the day's budget holds one head at a time, so the second lane waits for the first head's end)
          const dK7 = { ...dK, budget: async () => S.RUN_RESERVE_USD * 1.5,
            replayOne: async (p) => { startsK7.push(p.pr); if (p.pr === 56) chmodSync(dF2, 0o555); } };
          const rK7 = await Promise.race([
            S.runReplay({ out: outF }, dK7, fK7, { log: (l) => { logsK7.push(l); if (/its end couldn't be saved/.test(l)) chmodSync(dF2, 0o755); } }),
            new Promise((r) => setTimeout(() => r({ hung: true }), 5000)),
          ]);
          ok(!rK7.hung && startsK7.join() === "56,57" && rK7.ran === 2 && logsK7.some((l) => /PR 56: its end couldn't be saved/.test(l)) && existsSync(join(dF2, S.REPLAY_DONE(S.readReplay(fK7).sha256))),
            `an end that can't be saved: logged, the waiting lane still wakes, both heads run, the list is done (starts ${startsK7}, ${JSON.stringify(rK7)})`);
        } finally { chmodSync(dF2, 0o755); rmSync(dF2, { recursive: true, force: true }); }
      }
      const fC = write({ ...head, usd_cap: 10, max_runs: 2, lanes: 1 }, [3, 4]);
      let spentC = 0, deployC = false;
      const startsC = [];
      const dC = { workers: 64, budget: async () => 1000, newestImage: async () => head.image, spentSince: async () => spentC, deployWaiting: () => deployC,
        replayOne: async (p) => { startsC.push(p.pr); spentC += 12; deployC = true; } };
      // (the second head would start after a deploy pause; the cap is checked first, with the spend so far, so it stops)
      const rC1 = await S.runReplay({ out }, dC, fC, { log: () => {} });
      deployC = false;
      const rC2 = await S.runReplay({ out }, dC, fC, { log: () => {} });
      ok(startsC.join() === "3" && /cap/.test(rC1.stopped ?? "") && rC2.skipped === "done", `the cap counts the spend already made: no second head (starts ${startsC}, ${rC1.stopped})`);
      // (and across a restart before the cap: the persisted start time keeps the earlier spend in the window)
      const fD = write({ ...head, usd_cap: 15, max_runs: 3, lanes: 1 }, [5, 6, 7]);
      let spentD = 0, deployD = false;
      const startsD = [];
      const dD = { workers: 64, budget: async () => 1000, newestImage: async () => head.image, spentSince: async () => spentD, deployWaiting: () => deployD,
        replayOne: async (p) => { startsD.push(p.pr); spentD += 8; deployD = true; } };
      const rD1 = await S.runReplay({ out }, dD, fD, { log: () => {} });
      deployD = false;
      const rD2 = await S.runReplay({ out }, dD, fD, { log: () => {} });
      ok(startsD.join() === "5,6" && /deploy/.test(rD1.stopped ?? "") && /cap/.test(rD2.stopped ?? ""), `restart before the cap: the spend before it still counts, so the third head doesn't start (starts ${startsD}, ${rD2.stopped})`);
      // (a spend read that fails mid-list: no new head, the head in flight finishes before runReplay returns, not done
      //  (the replay review on #9917))
      const fE = write({ ...head, lanes: 2 }, [8, 9, 10]);
      let readsE = 0, inFlightE = 0, finishedE = 0;
      const dE = { workers: 64, budget: async () => 1000, newestImage: async () => head.image, spentSince: async () => { if (++readsE === 3) throw new Error("capacity read failed"); return 0; },
        replayOne: async () => { inFlightE++; await new Promise((r) => setTimeout(r, 20)); inFlightE--; finishedE++; } };
      const rE = await S.runReplay({ out }, dE, fE, { log: () => {} });
      ok(inFlightE === 0 && finishedE === 2 && /read failed/.test(rE.stopped ?? "") && !existsSync(join(dR, S.REPLAY_DONE(S.readReplay(fE).sha256))), `a failed spend read: no new head, the started ones finish before it returns (${finishedE} finished, ${inFlightE} in flight), not done`);
      // (the fan-out order: two lanes' first reads, the second one fails while the first is still awaiting; neither lane
      //  starts a head after the failure (the replay review on #9917))
      const fF = write({ ...head, lanes: 2 }, [11, 12, 13]);
      const events = [];
      let callsF = 0;
      const dF = { workers: 64, budget: async () => 1000, newestImage: async () => head.image,
        spentSince: (t) => { const n = ++callsF; if (n === 2) { events.push("spend-read-failed"); throw new Error("read failed"); } return new Promise((r) => setTimeout(() => r(0), 10)); },
        replayOne: async (p) => { events.push(`start:${p.pr}`); } };
      const rF = await S.runReplay({ out }, dF, fF, { log: () => {} });
      ok(events.join() === "spend-read-failed" && /read failed/.test(rF.stopped ?? ""), `no head starts after another lane's read failed (${events.join(" ")})`);
      const f5 = write(head, [1, 2]);
      const r5 = await S.runReplay({ out }, { workers: 64, budget: async () => 1000, newestImage: async () => head.image, spentSince: async () => 0, deployWaiting: () => true, replayOne: async () => { throw new Error("must not run"); } }, f5, { log: () => {} });
      ok(r5.ran === 0 && /deploy/.test(r5.stopped ?? "") && !existsSync(join(dR, S.REPLAY_DONE(S.readReplay(f5).sha256))), "a deploy waiting: no head starts, and the list isn't marked done");
      const r6 = await S.runReplay({ out }, mk().d, write({ ...head, ci_local: "d".repeat(40) }, [1]), { log: () => {} });
      ok(r6.skipped === "ci_local", "a header whose ci_local isn't the image's own sha: not run");
      ok(S.measured(JSON.stringify({ v: 1, pr: 5, head: "e".repeat(40), outcome: "green", replay: { pins_sha256: "x" } }) + "\n" + JSON.stringify({ v: 1, pr: 6, head: "f".repeat(40), outcome: "green", base_ref: "ci-test-master" })).size === 0, "a replay's or a non-master base's line never counts as the live measurement of its head");
    }
    const dL = join(dR, "lists"); mkdirSync(dL);
    for (const f of ["2026-12-10.jsonl", "2026-12-10.jsonl.exclusions.jsonl", "notes.txt"]) writeFileSync(join(dL, f), "x");
    ok(S.replayLists(dL).map((f) => f.split("/").pop()).join() === "2026-12-10.jsonl", "a list's exclusions file isn't taken as a list");
    ok(S.replayLists().every((f) => !f.endsWith(".exclusions.jsonl")) && S.replayLists().some((f) => f.endsWith("2026-12-10.jsonl")), "the committed list is found, its exclusions aren't");
    ok((() => { try { const r = S.readReplay(S.replayLists().find((f) => f.endsWith("2026-12-10.jsonl"))); return r.header.image === "pretest-img-20261210-67310517" && r.pins.length >= 1 && r.pins.length <= 40; } catch { return false; } })(), "the committed list reads: its header names re-bake 8's image, within max_runs");
  } finally { rmSync(dR, { recursive: true, force: true }); }
}

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
