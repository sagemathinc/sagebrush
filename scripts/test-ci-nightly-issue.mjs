// ci: checks.3 order=99
// scripts/ci-nightly-issue.mjs on a fake API: the night's issue is opened with the failed jobs, a second failure the
// same night comments on it, and nothing is written without a repository, a run id and a token
import assert from "node:assert/strict";
import { report, titleFor } from "./ci-nightly-issue.mjs";

const ENV = { GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "42", GH_TOKEN: "t" };
let n = 0;
function api(openIssues) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push([init.method, url.replace("https://api.github.com", ""), init.body ? JSON.parse(init.body) : undefined]);
    const path = url.replace("https://api.github.com", "");
    if (path === "/repos/o/r/actions/runs/42") return new Response(JSON.stringify({ id: 42, created_at: "2026-11-30T23:58:03Z" }));
    if (path.startsWith("/repos/o/r/actions/runs/42/jobs")) return new Response(JSON.stringify({ jobs: [
      { name: "node-tests (1)", conclusion: "success" }, { name: "web-browser (board)", conclusion: "failure" },
      { name: "modes", conclusion: "cancelled" }, { name: "webkit", conclusion: "skipped" }] }));
    if (path.startsWith("/repos/o/r/issues?")) {
      // (openIssues: one page, or a list of pages)
      const pages = Array.isArray(openIssues[0]) ? openIssues : [openIssues];
      const page = Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? 1);
      return new Response(JSON.stringify(pages[page - 1] ?? []));
    }
    if (path === "/repos/o/r/issues") return new Response(JSON.stringify({ number: 7 }), { status: 201 });
    if (/^\/repos\/o\/r\/issues\/\d+\/comments$/.test(path)) return new Response("{}", { status: 201 });
    return new Response("{}", { status: 404 });
  };
  return { fetch, calls };
}

{
  const a = api([{ number: 3, title: "something else" }]);
  assert.deepEqual(await report({ env: ENV, fetch: a.fetch, today: "2026-12-02" }), { action: "opened", number: 7 });
  const [method, path, body] = a.calls.at(-1);
  assert.deepEqual([method, path, body.title], ["POST", "/repos/o/r/issues", titleFor("2026-12-02")]);
  assert.match(body.body, /actions\/runs\/42/);
  assert.match(body.body, /- web-browser \(board\): failure/);
  assert.match(body.body, /- modes: cancelled/);
  assert.doesNotMatch(body.body, /node-tests|webkit/);
  n += 6;
}
{
  const a = api([{ number: 9, title: titleFor("2026-12-02") }]);
  assert.deepEqual(await report({ env: ENV, fetch: a.fetch, today: "2026-12-02" }), { action: "commented", number: 9 });
  assert.equal(a.calls.at(-1)[1], "/repos/o/r/issues/9/comments");
  assert.ok(!a.calls.some(([m, p]) => m === "POST" && p === "/repos/o/r/issues"), "no second issue");
  // (a pull request with that title isn't the issue)
  const b = api([{ number: 9, title: titleFor("2026-12-02"), pull_request: {} }]);
  assert.equal((await report({ env: ENV, fetch: b.fetch, today: "2026-12-02" })).action, "opened");
  n += 4;
}
{
  // (more than 100 open: the night's issue on page 2 is found and commented on, never a second issue)
  const busy = Array.from({ length: 100 }, (_, i) => ({ number: 1000 + i, title: `other ${i}` }));
  const a = api([busy, [{ number: 9, title: titleFor("2026-12-02") }]]);
  assert.deepEqual(await report({ env: ENV, fetch: a.fetch, today: "2026-12-02" }), { action: "commented", number: 9 });
  assert.ok(!a.calls.some(([m, p]) => m === "POST" && p === "/repos/o/r/issues"), "no second issue");
  assert.deepEqual(a.calls.filter(([m, p]) => m === "GET" && p.includes("/issues?")).map(([, p]) => /[?&]page=(\d+)/.exec(p)[1]), ["1", "2"]);
  // (two full pages and then none: opened, after reading all three)
  const b = api([busy, busy.map((x) => ({ ...x, number: x.number + 100 }))]);
  assert.equal((await report({ env: ENV, fetch: b.fetch, today: "2026-12-02" })).action, "opened");
  assert.equal(b.calls.filter(([m, p]) => m === "GET" && p.includes("/issues?")).length, 3);
  n += 5;
}
for (const [env, re] of [[{ ...ENV, GITHUB_REPOSITORY: "" }, /no repository/], [{ ...ENV, GITHUB_RUN_ID: "x" }, /no run id/], [{ ...ENV, GH_TOKEN: "" }, /no token/]]) {
  const a = api([]);
  await assert.rejects(report({ env, fetch: a.fetch }), re);
  assert.equal(a.calls.length, 0);
  n += 2;
}
{
  const a = api([]);
  const failing = async (url, init) => (url.includes("/issues?") ? new Response("{}", { status: 500 }) : a.fetch(url, init));
  await assert.rejects(report({ env: ENV, fetch: failing }), /answered 500/);
  n++;
}
{
  // (a rerun after midnight: the issue is the run's own date, not the clock's; Codex on #3313)
  const a = api([{ number: 9, title: titleFor("2026-11-30") }]);
  assert.deepEqual(await report({ env: ENV, fetch: a.fetch }), { action: "commented", number: 9 });
  n++;
}
console.log(`ci nightly issue: ${n} checks pass`);
