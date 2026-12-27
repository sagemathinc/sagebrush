// ci: checks.3 order=138 runner=bun
// The site's /deploys.json from the share database (web/deploys-db.ts), and what fills it after a deploy
// (web/cloud/deploy/site-changes.mjs), on a real SQLite with the migration's own tables; GitHub and D1 are local fakes.
//   bun web/cloud/deploy/test-deploys-db.mjs
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleDeploys } from "../../deploys-db.ts";
import { parseDeploys } from "../../deploys.ts";
import { handleChanges } from "../../changes.ts";
import { NOTES_FILE, between, landed, main, makeD1, notesOf, sync } from "./site-changes.mjs";
import { NOTES_FILE as PREPARED, readNotes } from "../../../scripts/change-notes/prepare.mjs";

let checks = 0;
const fails = [];
const ok = (c, what) => { checks++; if (!c) { fails.push(what); console.log("FAIL " + what); } };
const throws = async (f, re, what) => { let m = "nothing thrown"; try { await f(); } catch (e) { m = e.message; } ok(re.test(m), `${what}: ${m}`); };
const sha = (x) => String(x).padStart(40, "0");

const SQL = readFileSync(new URL("../../share/migrations/0024_site_changes.sql", import.meta.url), "utf8");
function database(migrated = true) {
  const raw = new Database(":memory:");
  if (migrated) raw.exec(SQL);
  let reads = 0;
  const all = (sql, v) => { reads++; const s = raw.prepare(sql); return v.length ? s.all(...v) : s.all(); };
  const stmt = (sql, v = []) => ({ bind: (...x) => stmt(sql, x), all: async () => ({ results: all(sql, v) }) });
  return { raw, q: async (sql, v = []) => all(sql, v), db: { prepare: (sql) => stmt(sql) }, reads: () => reads };
}

// commits: master M0 <- M1 (pull request 11, merged) <- M2 (a batch of 12 and 13, squashed) <- M3 (14, squashed) <- M4 (pins)
// (each at its own time, the commits of a branch well before their batch lands)
let clock = 0;
const c = (id, message, ...parents) => ({ sha: sha(id), parents: parents.map((p) => ({ sha: sha(p) })), commit: { message, committer: { date: `2026-12-20T10:${String(clock++).padStart(2, "0")}:00Z` } } });
const COMMITS = [
  c("a1", "Work on #99 (#98)", 100), c(101, "Merge pull request #11 from sagemathinc/some-branch\n\nTitle (#97)", 100, "a1"),
  c("b1", "One thing (#12)", 101), c("b2", "Another (#13)", "b1"), c("b3", "Merge master into the batch", "b2", 101), c(102, "Merge pull request #50 from sagemathinc/batch/auto-1", 101, "b3"),
  c(103, "A squash (#14)\n\nSee (#96)", 102), c(104, "Merge pull request #51 from sagemathinc/pins/x", 103, 103), c(105, "A direct commit, see #95", 104),
  c("d1", "Older base (#15)", 102), c("d2", "Merge pull request #16", "d1"), c("d3", "Merge pull request #17: a title", "d2"), c(106, "Merge pull request #52 from sagemathinc/batch/auto-2", 105, "d3")];
const got = landed(COMMITS, sha(106)), when = (id) => new Date(COMMITS.find((x) => x.sha === sha(id)).commit.committer.date).toISOString();
ok([...got].sort((a, b) => a.number - b.number).map((x) => x.number + "@" + x.merged_at).join() === [[11, 101], [12, 102], [13, 102], [14, 103], [15, 106], [16, 106], [17, 106]].map(([n, id]) => n + "@" + when(id)).join() && got[0].merged_at === when(106) && got.at(-1).number === 11, "each at the time its own batch landed, newest first, what a batch was based on not taken for its content: " + JSON.stringify(got));
ok(landed(COMMITS, sha(105)).map((x) => x.number).sort().join() === "11,12,13,14", "the pull requests that landed: batches followed, not listed; a branch's own commits and mentions left out: " + JSON.stringify(got));
ok(landed(COMMITS, sha(999)).length === 0, "a head outside the range: none");
const LINES = [c("f1", "A long title, and its end\n (#23)\n\nbatch: squash of #23", 250), c("f2", "One (#24)\nand more (#90)", "f1"), c("f3", "No number\n\n(#91)", "f2"), c("f4", "No number\nand (#92) inside\n\n(#93)", "f3"), c(251, "Merge pull request #54 from sagemathinc/batch/auto-4\n(#94)", 250, "f4")];
ok(landed(LINES, sha(251)).map((x) => x.number).sort().join() === "23,24", "a title over two lines in a batch, its number on the second; none from the text below a title: " + JSON.stringify(landed(LINES, sha(251))));
const ENDS = [c("g1", "One (#24)\r\nand more (#90)", 250), c("g2", "Two (#25)  \nand more (#90)", "g1"), c("g3", "\n\nThree, and\r\n(#26)\r\n\r\n(#93)", "g2"), c(251, "Merge pull request #54 from sagemathinc/batch/auto-4", 250, "g3")];
ok(landed(ENDS, sha(251)).map((x) => x.number).sort().join() === "24,25,26", "the first line's number comes first, whatever ends the line: " + JSON.stringify(landed(ENDS, sha(251))));
// (a batch begun from a commit of a branch that landed before it: that commit came with the branch, and isn't the batch's)
const FROM = [c("e1", "Work on a part (#94)", 200), c(201, "Merge pull request #21 from sagemathinc/some-branch", 200, "e1"), c("e2", "A change (#22)", "e1"), c(202, "Merge pull request #53 from sagemathinc/batch/auto-3", 201, "e2")];
ok(landed(FROM, sha(202)).map((x) => x.number).join() === "22,21", "a commit an earlier landing brought isn't listed with a later batch: " + JSON.stringify(landed(FROM, sha(202))));

// a batch that landed squashed: the pull requests of its own commits, not itself; not all of them read, an error
const sq = (title) => [c(301, title + " (#60)\n\n(#93)", 300), c(302, "A squash (#61)", 301)], one = (m) => ({ sha: sha(m), commit: { message: m } });
const squashedGh = (own, complete = true, SQ = sq("Train auto-1-b: 2 reviewed PRs")) => ({ get: async () => ({ status: "ahead", total_commits: 2, commits: SQ.map((x) => ({ ...x })) }), list: async (p) => { if (p !== "/repos/o/r/pulls/60/commits") throw new Error("unexpected " + p); return { items: own.map(one), complete }; } });
ok(landed(await between(squashedGh(["First (#62)", "Second (#63)\n\n(#92)"]), "o/r", sha(300), sha(302)), sha(302)).map((x) => x.number).join() === "61,62,63", "a squashed batch is followed into its commits, and isn't listed");
const SYNCED = ["First (#62)", "Merge branch 'master' into batch/auto-1-b", "Merge pull request #63 from sagemathinc/part", "wasm/pins.json: the build of x"];
for (const title of ["Train auto-1-b: 2 reviewed PRs", "Train 1b: 2 reviewed test-harness and conformance PRs"]) ok(landed(await between(squashedGh(SYNCED, true, sq(title)), "o/r", sha(300), sha(302)), sha(302)).map((x) => x.number).join() === "61,62,63", "a squashed batch with master merged into it, whatever its title says of its pull requests: " + title);
for (const [own, complete] of [[["First (#62)"], true], [["First (#62)", "Second"], true], [["First (#62)", "Again (#62)"], true], [["First (#62)", "Second (#63)"], false]]) await throws(() => between(squashedGh(own, complete), "o/r", sha(300), sha(302)), /squashed batch #60 weren't read/, "a squashed batch not read whole: " + JSON.stringify([own, complete]));
ok(landed(await between(squashedGh(["First (#62)", "Second, and its end\n (#63)"]), "o/r", sha(300), sha(302)), sha(302)).map((x) => x.number).join() === "61,62,63", "a squashed batch's commit with its title over two lines");
// commits that don't lead from one deploy to the other, whatever their count says
const gone = (...commits) => ({ get: async () => ({ status: "ahead", total_commits: commits.length, commits }) });
for (const [g, what] of [[gone(c(401, "One (#71)", 400), c(403, "Three (#73)", 402)), "a gap"], [gone(c(401, "One (#71)", 400)), "its last commit missing"], [gone(c(403, "Three (#73)", 402)), "its first missing"]]) await throws(() => between(g, "o/r", sha(400), sha(403)), /don't lead from one to the other/, what);
// a commit whose subject names no pull request: GitHub is asked whose it is
{
  const line = [c(501, "One (#81)", 500), c(502, "An edited title (row 5, #10)", 501), c(503, "A direct commit", 502)], asked = [];
  const g = (answer) => ({ get: async (p) => { if (p.includes("/compare/")) return { status: "ahead", total_commits: 3, commits: line.map((x) => ({ ...x })) }; asked.push(p); return answer(p); } });
  const right = (p) => (p === `/repos/o/r/commits/${sha(502)}/pulls?per_page=100` ? [{ number: 83, merge_commit_sha: sha(501), merged_at: "x" }, { number: 82, merge_commit_sha: sha(502), merged_at: "x" }, { number: 84, merge_commit_sha: sha(502), merged_at: null }] : p === `/repos/o/r/commits/${sha(503)}/pulls?per_page=100` ? [] : null);
  ok(landed(await between(g(right), "o/r", sha(500), sha(503)), sha(503)).map((x) => x.number).join() === "82,81" && asked.length === 2, "its pull request is listed, and a direct commit brings none: " + asked.length);
  // (on master's own line a number on a title's second line isn't taken for the commit's: GitHub is still asked)
  line[1] = c(502, "One (#82)\r\nand more (#90)", 501); line[2] = c(503, "Follow up on the previous\nrelease (#23)", 502); asked.length = 0;
  ok(landed(await between(g(right), "o/r", sha(500), sha(503)), sha(503)).map((x) => x.number).join() === "82,81" && asked.length === 2, "titles over two lines on master's own line: " + asked.length);
  // (a batch squashed under a title without its number: followed all the same, known by its title or its branch)
  for (const [title, ref] of [["Train auto-1-b: 2 reviewed PRs", "x"], ["Several things", "batch/auto-1"], ["Several things\n (#90)", "batch/auto-1"]]) {
    const e = (own) => ({ get: async (p) => (p.includes("/compare/") ? { status: "ahead", total_commits: 1, commits: [c(601, title, 600)] } : [{ number: 90, merge_commit_sha: sha(601), merged_at: "x", head: { ref } }]), list: async (p) => { if (p !== "/repos/o/r/pulls/90/commits") throw new Error("unexpected " + p); return { items: own.map(one), complete: true }; } });
    ok(landed(await between(e(["First (#91)", "Second (#92)"]), "o/r", sha(600), sha(601)), sha(601)).map((x) => x.number).join() === "91,92", "an edited batch's pull requests are listed: " + title);
    await throws(() => between(e(["First (#91)", "Second"]), "o/r", sha(600), sha(601)), /squashed batch #90 weren't read/, "one of them not named: " + title);
  }
  await throws(() => between(g(() => ({ message: "x" })), "o/r", sha(500), sha(503)), /the pull request of the commit .* wasn't read/, "an answer that isn't a list");
}
ok((await between(gone(c(401, "One (#71)", 400), c(403, "Three (#73)", 401)), "o/r", sha(400), sha(403))).length === 2, "a whole line is read");

const rec = (id, run, core, n, extra = {}) => ({ id, created_at: `2026-12-20T1${id}:00:00Z`, creator: { login: "github-actions[bot]" }, payload: { run_id: String(run), core: sha(core), n, ...extra } });
function github({ records, states = {}, total = null, status = "ahead" }) {
  const asked = [];
  const gh = {
    asked,
    get: async (p) => {
      asked.push(p);
      const st = /deployments\/(\d+)\/statuses/.exec(p);
      if (st) return [{ state: states[st[1]] ?? "success" }];
      const m = /compare\/([0-9a-f]+)\.\.\.([0-9a-f]+)\?per_page=100&page=(\d+)/.exec(p);
      if (/\/commits\/[0-9a-f]{40}\/pulls\?per_page=100$/.test(p)) return [];
      if (!m) throw new Error("unexpected " + p);
      const upto = (h) => { const s = new Set(); const go = (x) => { const k = COMMITS.find((y) => y.sha === x); if (k && !s.has(x)) { s.add(x); k.parents.forEach((q) => go(q.sha)); } }; go(h); return s; };
      const a = upto(m[1]), b = upto(m[2]), only = COMMITS.filter((x) => b.has(x.sha) && !a.has(x.sha));
      if (!only.length) return { status: "behind", commits: [], total_commits: 0 };
      const size = 2, k = Number(m[3]);
      return { status, commits: only.slice((k - 1) * size, k * size), total_commits: total ?? only.length };
    },
    list: async (p) => { asked.push(p); if (p.includes("/issues") && p !== "/repos/o/r/issues?state=all&labels=no-change-note") throw new Error("unexpected " + p); return p.includes("/issues?") ? { items: gh.labelled.map((number) => ({ number })), complete: gh.whole } : { items: [...records].reverse(), complete: true }; },
    labelled: [], whole: true,
  };
  return gh;
}
const quiet = () => {};
// (as the workflow hands them over: prepared, written, read back)
const prepared = (text) => readNotes(text).notes.map((x) => JSON.stringify(x)).join("\n") + "\n";
const note = (pr, more = {}) => ({ pr, headline: `Change ${pr} for plots`, summary: "It draws faster.", tags: ["plotting"], audience: "user", source: "model", usage: { input_tokens: 5 }, merge_sha: "secret-ish", refused: ["x"], ...more });
const lines = (...xs) => xs.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n") + "\n";

{
  const t = database();
  const records = [rec(1, 900, 100, 1), rec(2, 901, 102, 2), rec(3, 902, 103, 3), { ...rec(4, 903, 103, 3), payload: { run_id: "903", core: sha(103), reason: "stopped" } }, rec(5, 904, 105, 4), { ...rec(6, 905, 105, 9), creator: { login: "someone" } }];
  const gh = github({ records, states: { 1: "inactive", 2: "inactive", 3: "failure" } });
  gh.labelled = [13];
  const r = await sync({ gh, repo: "o/r", mode: "dev", q: t.q, log: quiet, read: () => prepared(lines(note(11), note(12), note(13), note(14, { summary: "Reviewed by Codex." }), "not json", { pr: 15, headline: "Update", summary: "", tags: ["internal"], audience: "internal", source: "fallback" })) });
  ok(r.deploys === 3 && r.notes === 2 && r.removed === 0, "the past filled in, deploys GitHub has since made inactive too; the failed deploy, the stop and another's record left out; a labelled, a gated and a broken note refused, a fallback left out: " + JSON.stringify(r));
  const res = await handleDeploys(new Request("https://x/deploys.json"), t.db);
  const file = await res.json(), d = parseDeploys(file);
  ok(res.status === 200 && file.deploys.length === 3 && d.length === 3 && d.map((x) => x.n).join() === "4,2,1", "/deploys.json is in the page's own format, newest first: " + JSON.stringify(d?.map((x) => x.n)));
  ok(d[0].prs.map((p) => p.number).join() === "14" && d[1].prs.map((p) => p.number).join() === "13,12,11" && d[2].prs.length === 0 && d[2].previous_core === null && d[0].previous_core === sha(102), "each deploy's changes since the deploy before it that succeeded");
  ok(d[0].prs[0].note === null && d[1].prs[0].note === null && d[1].prs[1].note.headline === "Change 12 for plots" && d[0].run === "https://github.com/sagemathinc/sagebrush/actions/runs/904", "a note where there is one, none for the refused and the labelled");
  ok(!/usage|secret-ish|refused|source/.test(JSON.stringify(file)), "nothing of the generator's own is public");
  const brief = await (await handleDeploys(new Request("https://x/deploys.json?brief=1"), t.db)).json();
  ok(brief.deploys.map((x) => x.n).join() === "4,2,1" && brief.deploys.every((x) => x.prs.length === 0) && parseDeploys(brief).length === 3, "?brief=1: every deploy, without its changes");
  const page = await (await handleChanges(new Request("https://x/changes"), () => handleDeploys(new Request("https://x/deploys.json"), t.db))).text();
  ok(page.includes("Change 12 for plots") && page.includes("Description coming"), "/changes shows them");
  const reads = t.reads();
  await handleDeploys(new Request("https://x/deploys.json"), t.db); await handleDeploys(new Request("https://x/deploys.json?brief=1"), t.db);
  ok(t.reads() === reads, "asked again within the minute: the database isn't");
  await handleDeploys(new Request("https://x/deploys.json"), t.db, Date.now() + 61_000);
  ok(t.reads() > reads, "a minute later it is");
  const before = gh.asked.length;
  const again = await sync({ gh, repo: "o/r", mode: "dev", q: t.q, log: quiet, read: () => prepared(lines(note(12, { headline: "Plots, faster" }))) });
  ok(again.deploys === 0 && again.removed === 1 && t.raw.prepare("SELECT headline FROM change_notes").all().map((x) => x.headline).join() === "Plots, faster" && !gh.asked.slice(before).some((p) => p.includes("compare")), "run again: no deploy twice, a changed note changed, those gone from the file removed");
  const N = { number: 1, headline: "A note", summary: "It works.", tags: ["python"], audience: "user" }, L = JSON.stringify(N), run = (text) => sync({ gh, repo: "o/r", mode: "dev", q: t.q, log: quiet, read: () => text });
  ok(notesOf(`${L}\n${JSON.stringify({ ...N, number: 2 })}\n`).length === 2, "a notes file is read whole");
  const shown = (line) => parseDeploys({ format: "sagebrush-deploys-1", deploys: [{ at: "2026-12-20T10:00:00.000Z", env: "dev", core: sha(1), previous_core: null, n: 1, prs: [{ merged_at: "2026-12-20T10:00:00.000Z", ...JSON.parse(line) }] }] })[0].prs[0]?.note ?? null;
  ok(shown(L) !== null, "the page shows a right note");
  // (what the page wouldn't show is refused here, for the whole file)
  for (const [more, what] of [[{ summary: " " }, "a blank summary"], [{ headline: " " }, "a blank headline"], [{ tags: ["python", "python"] }, "a tag twice"], [{ tags: ["internal"] }, "an internal tag for users"], [{ audience: "internal" }, "an internal note without its tag"], [{ audience: "all" }, "another audience"], [{ number: 0 }, "number 0"], [{ headline: "x".repeat(101) }, "too long a headline"], [{ tags: [] }, "no tag"], [{ summary: "x".repeat(451) }, "too long a summary"]]) {
    const line = JSON.stringify({ ...N, ...more });
    ok(shown(line) === null, "the page doesn't show " + what);
    await throws(() => run(line + "\n"), /line 1 isn't a note.*stay as they are/, `${what} is refused`);
  }
  for (const [text, n, what] of [["\n", 1, "a blank line"], [`${L}\n\n`, 2, "a blank line at the end"], [JSON.stringify({ ...N, summary: "a\0b" }) + "\n", 1, "a NUL"], [JSON.stringify({ ...N, summary: "a\x85b" }) + "\n", 1, "a C1 control character"], [`${L}\n${JSON.stringify({ ...N, number: 2, usage: 1 })}\n`, 2, "a field more than the five"], [`${L}\n${L}\n`, 2, "a number twice"], [`${L}\n{"number":2\n`, 2, "a line cut short"], [JSON.stringify({ ...N, summary: "a \ud800 b" }) + "\n", 1, "half a surrogate pair"], [L, 1, "a last line without its end"], [`[${L}]\n`, 1, "a list"], [`${L}\nnull\n`, 2, "a null"],
    [L.replace("{", '{"number":7,') + "\n", 1, "a field twice"], [L.replace("{", '{"pr":7,') + "\n", 1, "a pull request beside the number"], [L.replace(":", ": ") + "\n", 1, "a space more"], ["\ufeff" + L + "\n", 1, "a byte order mark"]]) await throws(() => run(text), new RegExp(`line ${n} isn't a note.*stay as they are`), `${what} is refused`);
  gh.whole = false;
  await throws(() => run(L + "\n"), /stay as they are/, "the labelled pull requests not read to their end: no note is written");
  gh.whole = true;
  gh.labelled = ["x"];
  await throws(() => run(L + "\n"), /stay as they are/, "a labelled pull request without a number: no note is written");
  gh.labelled = [];
  ok((await sync({ gh, repo: "o/r", mode: "dev", q: t.q, log: quiet })).notes === 0 && t.raw.prepare("SELECT count(*) AS k FROM change_notes").get().k === 1, "no notes file: the notes stay");
  const v = database();
  await throws(() => sync({ gh, repo: "o/r", mode: "dev", q: v.q, log: quiet, read: () => "bad" }), /stay as they are/, "a bad notes file with new deploys");
  ok(v.raw.prepare("SELECT count(*) AS k FROM site_deploys").get().k === 3, "costs the list no deploy");
  // the script itself, its requests answered here: the notes come from the file that prepare.mjs writes
  ok(NOTES_FILE === PREPARED, "one notes file");
  const dir = mkdtempSync(join(tmpdir(), "sc-"));
  try {
    const w = database(), file = join(dir, "notes.jsonl"), env = { GITHUB_TOKEN: "g", REPO: "o/r", CLOUDFLARE_API_TOKEN: "c", CLOUDFLARE_ACCOUNT_ID: "a" };
    const fetch = async (url, o) => {
      const u = new URL(url), p = u.pathname + u.search, auth = o.headers.authorization;
      if (u.host === "api.cloudflare.com") { const b = JSON.parse(o.body); ok(auth === "Bearer c", "D1's token to D1 alone"); return Response.json({ success: true, result: [{ results: await w.q(b.sql, b.params) }] }); }
      if (u.host !== "api.github.com" || auth !== "Bearer g") throw new Error("unexpected " + url);
      const paged = /[?&]per_page=100&page=(\d+)$/.exec(p);
      return Response.json(/\/(deployments\?|issues)/.test(p) ? (paged[1] === "1" ? (await gh.list(p.slice(0, paged.index))).items : []) : await gh.get(p));
    };
    ok((await main("dev", env, { fetch, file, log: quiet })).notes === 0, "the script without a notes file: the deploys alone");
    writeFileSync(file, L + "\n");
    const r = await main("dev", env, { fetch, file, log: quiet });
    ok(r.notes === 1 && r.deploys === 0 && w.raw.prepare("SELECT headline FROM change_notes").get().headline === "A note", "and with one: its notes stored");
    writeFileSync(file, Buffer.concat([Buffer.from(L.replace("works.", "works")), Buffer.from([0xff, 10])]));
    await throws(() => main("dev", env, { fetch, file, log: quiet }), /encod|utf-8/i, "a notes file that isn't UTF-8");
    ok(w.raw.prepare("SELECT count(*) AS k FROM change_notes").get().k === 1, "takes no note away");
    // (a path that can't be read as a file: the deploys are written all the same)
    const y = database(), first = w.q; w.q = y.q;
    await throws(() => main("dev", env, { fetch, file: dir, log: quiet }), /EISDIR/, "a notes file that can't be read");
    ok(y.raw.prepare("SELECT count(*) AS k FROM site_deploys").get().k === 3, "costs the list no deploy either");
    w.q = first;
    // (more labelled than one short page: read on until a page has none)
    writeFileSync(file, L + "\n" + JSON.stringify({ ...N, number: 5 }) + "\n");
    const short = async (url, o) => {
      const m = /\/issues\?.*[?&]page=(\d+)$/.exec(url);
      return m ? Response.json(m[1] === "1" ? Array.from({ length: 99 }, (_, i) => ({ number: 100 + i })) : m[1] === "2" ? [{ number: 5 }] : []) : fetch(url, o);
    };
    ok((await main("dev", env, { fetch: short, file, log: quiet })).notes === 1 && w.raw.prepare("SELECT number FROM change_notes").all().map((x) => x.number).join() === "1", "a labelled pull request after a short page has no note");
    writeFileSync(file, "\ufeff" + L + "\n");
    await throws(() => main("dev", env, { fetch, file, log: quiet }), /line 1 isn't a note/, "a notes file that starts with a byte order mark");
    // (more notes than one statement stores)
    writeFileSync(file, Array.from({ length: 450 }, (_, i) => JSON.stringify({ ...N, number: i + 1 }) + "\n").join(""));
    ok((await main("dev", env, { fetch, file, log: quiet })).notes === 450 && w.raw.prepare("SELECT count(*) AS k FROM change_notes").get().k === 450, "every note is stored, however many");
    writeFileSync(file, L + "\n"); await main("dev", env, { fetch, file, log: quiet });
    // (deploy records after a short page: read on)
    const far = database(), at = w.q; w.q = far.q;
    const shortly = async (url, o) => { const m = /\/deployments\?.*[?&]page=(\d+)$/.exec(url); return m ? Response.json([...records].reverse().slice(...(m[1] === "1" ? [0, 3] : m[1] === "2" ? [3] : [99]))) : fetch(url, o); };
    ok((await main("dev", env, { fetch: shortly, file, log: quiet })).deploys === 3, "deploy records after a short page are read");
    w.q = at;
    // (GitHub down for the deploys and the labels both: an empty file needs neither)
    writeFileSync(file, "");
    await throws(() => main("dev", env, { fetch: async (u, o) => (u.includes("api.github.com") ? Response.json({ message: "down" }, { status: 502 }) : fetch(u, o)), file, log: quiet }), /502/, "GitHub down");
    ok(w.raw.prepare("SELECT count(*) AS k FROM change_notes").get().k === 0, "keeps no withdrawn note up");
    writeFileSync(file, L + "\n"); await main("dev", env, { fetch, file, log: quiet });
    writeFileSync(file, "");
    const none = await main("dev", env, { fetch, file, log: quiet });
    ok(none.notes === 0 && none.removed === 1 && w.raw.prepare("SELECT count(*) AS k FROM change_notes").get().k === 0, "an empty file: the last note is taken out too");
    await throws(() => main("dev", { ...env, REPO: "" }, { fetch, file }), /REPO isn't set/, "a variable missing");
  } finally { rmSync(dir, { recursive: true, force: true }); }
  ok(t.raw.prepare("SELECT count(*) AS k FROM change_notes").get().k === 1, "and the notes are still there");
}
// the last note withdrawn, by an empty file or by its label: the page loses the text once its minute is over, and still
// lists the pull request
for (const mode of ["dev", "prod"]) for (const how of ["an empty file", "the label"]) {
  const t = database(), gh = github({ records: [rec(1, 900, 100, 1), rec(2, 901, 101, 2)] }), text = JSON.stringify({ number: 11, headline: "The last note", summary: "It works.", tags: ["python"], audience: "user" }) + "\n";
  const put = (read) => sync({ gh, repo: "o/r", mode, q: t.q, log: quiet, read }), at = Date.now();
  const served = async (later) => { const r = await handleDeploys(new Request("https://x/deploys.json"), t.db, at + later); return { status: r.status, text: await r.text() }; };
  await put(() => text);
  const before = await served(0);
  ok(before.text.includes("The last note") && JSON.parse(before.text).deploys.every((x) => x.env === mode), `${mode}: the last note is shown`);
  if (how === "the label") gh.labelled = [11];
  const r = await put(() => (how === "the label" ? text : ""));
  const after = await served(61_000);
  ok(r.removed === 1 && r.notes === 0 && after.status === 200 && !after.text.includes("The last note") && !after.text.includes("It works.") && parseDeploys(JSON.parse(after.text))[0].prs.map((p) => p.number + ":" + p.note).join() === "11:null", `${mode}, ${how}: a minute later its text is gone and its pull request still listed: ` + after.text);
}
{
  const t = database(false), bare = database(false);
  const r = await sync({ gh: github({ records: [rec(1, 900, 100, 1)] }), repo: "o/r", mode: "dev", q: t.q, log: quiet });
  ok(r.deploys === 0, "a database not migrated yet: nothing written, no error");
  ok((await handleDeploys(new Request("https://x/deploys.json"), t.db)).status === 503 && (await handleDeploys(new Request("https://x/deploys.json"), undefined)).status === 404, "without the tables: a 503; without a database: a 404");
  t.raw.exec(SQL); t.raw.exec(`INSERT INTO site_deploys VALUES (1,'1','dev',5,'${sha(1)}',NULL,1,'[null]'), (2,'2','dev',6,'${sha(2)}',NULL,2,'[]')`);
  const mended = await handleDeploys(new Request("https://x/deploys.json"), t.db);
  ok(mended.status === 200 && (await mended.json()).deploys.map((x) => x.n).join() === "2", "a failure isn't kept: answered once the database can; a row that can't be read left out alone");
  for (const bad of ['["oops"]', "[7]", "[[1]]", '[{"number":"1","merged_at":"x"}]', '[{"number":1}]', '[{"number":1,"merged_at":"x"}]', '[{"number":1,"merged_at":"2026-02-30T00:00:00Z"}]', '[{"number":-3,"merged_at":"2026-12-20T10:00:00Z"}]']) {
    const z = database(); z.raw.exec(`INSERT INTO site_deploys VALUES (1,'1','dev',5,'${sha(1)}',NULL,1,'${bad}'), (2,'2','dev',6,'${sha(2)}',NULL,2,'[]')`);
    const r = await handleDeploys(new Request("https://x/deploys.json"), z.db);
    ok(r.status === 200 && (await r.json()).deploys.map((x) => x.n).join() === "2", "a deploy whose changes can't be read is left out alone: " + bad + " " + r.status);
  }
  ok((await handleDeploys(new Request("https://x/deploys.json"), database().db)).status === 404, "without a deploy: a 404");
  ok((await handleChanges(new Request("https://x/changes"), () => handleDeploys(new Request("https://x/deploys.json"), t.db))).status === 200, "and /changes still answers");
  ok((await handleDeploys(new Request("https://x/deploys.json", { method: "POST" }), t.db)) === null && (await handleDeploys(new Request("https://x/other"), t.db)) === null, "no other request is answered");
  const head = await handleDeploys(new Request("https://x/deploys.json", { method: "HEAD" }), bare.db);
  ok(head.status === 503 && (await head.text()) === "", "HEAD: no body");
}
{
  const t = database(), records = [rec(1, 900, 100, 1), rec(2, 901, 102, 2)];
  await throws(() => sync({ gh: github({ records, status: "diverged" }), repo: "o/r", mode: "dev", q: t.q, log: quiet }), /aren't one line/, "commits that don't follow the deploy before");
  ok(t.raw.prepare("SELECT run_id FROM site_deploys").all().map((x) => x.run_id).join() === "900", "that deploy isn't written, the one before it is");
  const row = (number) => JSON.stringify({ number, headline: "A note", summary: "It works.", tags: ["python"], audience: "user" }) + "\n", kept = () => t.raw.prepare("SELECT number FROM change_notes").all().map((x) => x.number).join(), stuck = github({ records, status: "diverged" });
  for (const [labelled, want] of [[[], "1,2"], [[1], "2"]]) { stuck.labelled = labelled; await throws(() => sync({ gh: stuck, repo: "o/r", mode: "dev", q: t.q, log: quiet, read: () => row(1) + row(2) }), /aren't one line/, "a deploy refused, with notes"); ok(kept() === want, "its notes are stored, or taken back, all the same: " + kept()); }
  await throws(() => sync({ gh: github({ records, total: 7 }), repo: "o/r", mode: "dev", q: t.q, log: quiet }), /of 7 commits read/, "a list of commits not read to its end");
  const short = github({ records }); short.list = async () => ({ items: records, complete: false });
  await throws(() => sync({ gh: short, repo: "o/r", mode: "dev", q: t.q, log: quiet }), /weren't read to their end/, "deploy records not read to their end");
  ok((await sync({ gh: github({ records }), repo: "o/r", mode: "dev", q: t.q, log: quiet })).deploys === 1, "the next good run makes it up");
  // (a run made again has a second record; a record whose success is only seen later changes the list after it)
  const u = database(), late = [rec(1, 900, 100, 1), rec(2, 901, 102, 2), rec(3, 902, 103, 3), rec(4, 900, 105, 4)], seen = () => u.raw.prepare("SELECT id, previous_core p, prs FROM site_deploys ORDER BY at_ms").all().map((r) => `${r.id}:${r.p ? Number(r.p) : "-"}:${JSON.parse(r.prs).map((x) => x.number).sort().join("+")}`).join(" ");
  await sync({ gh: github({ records: late, states: { 2: "in_progress" } }), repo: "o/r", mode: "dev", q: u.q, log: quiet });
  ok(seen() === "1:-: 3:100:11+12+13+14 4:103:", "each record a deploy of its own, one not yet a success left out: " + seen());
  await sync({ gh: github({ records: late }), repo: "o/r", mode: "dev", q: u.q, log: quiet });
  ok(seen() === "1:-: 2:100:11+12+13 3:102:14 4:103:", "seen later, it takes its changes back from the deploy after it: " + seen());
  ok((await between(github({ records }), "o/r", sha(105), sha(102))).length === 0, "an older commit deployed again brings nothing");
}
ok(readNotes(lines(note(1), note(1, { headline: "See @someone" }))).notes.length === 0, "a refused later line takes an earlier one back");
ok(readNotes(lines({ pr: 2, headline: "Update", summary: "", tags: ["internal"], audience: "internal", source: "model" })).notes.length === 0, "an empty summary from a model is refused here too");
{
  const t = database();
  for (const [v, what] of [[["1; x", "dev", 1, sha(1), null, 1, "[]"], "a run id"], [["1", "test", 1, sha(1), null, 1, "[]"], "an env"], [["1", "dev", 1, "abc", null, 1, "[]"], "a commit"], [["1", "dev", 1, sha(1), null, 0, "[]"], "a release"], [["1", "dev", 1, sha(1), null, 1, "{"], "the pull requests"]]) {
    let threw = false;
    try { t.raw.prepare("INSERT INTO site_deploys VALUES (?,?,?,?,?,?,?,?)").run(1, ...v); } catch { threw = true; }
    ok(threw, `the table refuses a row with ${what} that isn't one`);
  }
}
{
  // the newest 100 deploys, and the notes of theirs alone
  const t = database(), put = t.raw.prepare("INSERT INTO site_deploys VALUES (?,?,?,?,?,?,?,?)");
  for (let k = 1; k <= 101; k++) put.run(k, String(k), "dev", k, sha(k), null, k, JSON.stringify([{ number: k, merged_at: "2026-12-20T10:00:00Z" }]));
  t.raw.exec("INSERT INTO change_notes SELECT id, 'Change ' || id, 'It works.', '[\"python\"]', 'user' FROM site_deploys");
  let asked = 0;
  const db = { prepare: (sql) => { const s = t.db.prepare(sql); return { bind: (...v) => { const b = s.bind(...v); return { all: async () => { const r = await b.all(); if (/FROM change_notes/.test(sql)) asked = r.results.length; return r; } }; } }; } };
  const d = (await (await handleDeploys(new Request("https://x/deploys.json"), db)).json()).deploys;
  ok(d.length === 100 && d[0].n === 101 && d.at(-1).n === 2 && d.every((x) => x.prs[0].headline === `Change ${x.n}`), "101 deploys: the newest 100, each with its notes: " + d.length);
  ok(asked === 100, "and no other deploy's notes are read: " + asked);
}
{
  const q = makeD1({ account: "a", id: "d", token: "tok-value", fetch: async () => new Response(JSON.stringify({ success: false, errors: [{ code: 7500, message: "tok-value leaked" }] }), { status: 400 }) });
  await throws(() => q("SELECT 1"), /^D1 answered 400 \(codes 7500\)$/, "a D1 error says its status and code only");
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks` : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
