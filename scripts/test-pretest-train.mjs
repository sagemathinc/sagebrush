#!/usr/bin/env node
// ci: checks.6 order=38
// Tests for ci/pretest/train.mjs, the train's side of the service (service.mjs) and its check run (github.mjs): the
// request's trailers, the branch list, the rules guard, the plan (Train-Base's, filtered by Train-Jobs), the line,
// the check run (in progress, a lane at a time, then completed with the raw JSON).  No network: the API, the VMs and
// the poster are fakes; git runs over a scratch repository.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import * as T from "../ci/pretest/train.mjs";
import * as S from "../ci/pretest/service.mjs";
import * as G from "../ci/pretest/github.mjs";
import { RUN_ID } from "../ci/pretest/vm.mjs";

let failed = 0;
const ok = (c, what) => { console.log(`${c ? "ok  " : "FAIL"} ${what}`); if (!c) failed++; };
const root = fileURLToPath(new URL("..", import.meta.url));
const sha = (c) => c.repeat(40);
const git = (cwd, ...args) => {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};

// ---- the request's trailers
{
  const t = T.trailers(`Train 12: three PRs\n\nbody\n\nTrain-Base: ${sha("a")}\nTrain-Jobs: web-sync, engine-rust,web-sync\n`);
  ok(t.base === sha("a") && JSON.stringify(t.jobs) === '["web-sync","engine-rust"]', "Train-Base and Train-Jobs are read from the last paragraph, the names trimmed and once each");
  ok(T.trailers(`t\n\nTrain-Base: ${sha("a")}`).jobs === null, "no Train-Jobs: the whole plan");
  ok(JSON.stringify(T.trailers(`t\n\nexample:\nTrain-Base: ${sha("b")}\n---\nmore text\n\nTrain-Base: ${sha("a")}\nTrain-Jobs: good`)) === JSON.stringify({ base: sha("a"), jobs: ["good"] }),
    "a --- line in the message is text: the last paragraph's trailers are read, Train-Jobs and all");
  ok(JSON.stringify(T.trailers(`t\n\nTrain-Jobs : good\nTrain-Base: ${sha("a")}`).jobs) === '["good"]', "a trailer git recognizes with a space before its colon is read as git reads it, never dropped");
  ok(T.trailers(`t\n\nbody`).why === "no Train-Base trailer" && T.trailers(`Train-Base: ${sha("a")}`).why === "no Train-Base trailer",
    "no Train-Base, or one in the subject (not a trailer paragraph), is refused");
  ok(T.trailers(`t\n\nTrain-Base: ${sha("a")}\nTrain-Base: ${sha("b")}`).why === "Train-Base given twice", "Train-Base twice is refused");
  ok(T.trailers(`t\n\nTrain-Base: ${sha("a")}\nTrain-Jobs: a\nTrain-Jobs: b`).why === "Train-Jobs given twice", "Train-Jobs twice is refused");
  ok(T.trailers(`t\n\nTrain-Base: ${"a".repeat(39)}`).why === "Train-Base isn't a full sha", "a short Train-Base is refused");
  ok(T.trailers(`t\n\nTrain-Base: ${sha("a")}\nTrain-Jobs: a b`).why && T.trailers(`t\n\nTrain-Base: ${sha("a")}\nTrain-Jobs: `).why && T.trailers(`t\n\nTrain-Base: ${sha("a")}\nTrain-Jobs: a,,b`).why,
    "Train-Jobs that isn't a list of job names is refused");
  ok(T.trailers(`t\n\nTrain-Base: ${sha("a")}\n\nmore text`).why === "no Train-Base trailer", "a Train-Base line in an earlier paragraph isn't a trailer");
}

// ---- the branch list (git ls-remote's lines) and the guard (the rules API)
{
  const ls = `${sha("a")}\trefs/heads/train/12\n${sha("b")}\trefs/heads/train/12-p1\n${sha("c")}\trefs/heads/train/../x\n${sha("d")}\trefs/heads/train/a/b\nzz\trefs/heads/train/q\n`;
  const got = await T.listTrains(async () => ls);
  ok(JSON.stringify(got) === JSON.stringify([{ id: "12", head: sha("a") }, { id: "12-p1", head: sha("b") }]), "train/<id> and a stack's train/<id>-p<k> are listed; an id out of form, or no sha, isn't");
  const rules = (body, status = 200) => async (url) => ({ ok: status === 200, status, json: async () => body, url });
  ok(await T.guarded("12", rules([{ type: "creation" }, { type: "update" }, { type: "deletion" }])), "creation and update restricted: guarded");
  ok(!(await T.guarded("12", rules([{ type: "creation" }]))) && !(await T.guarded("12", rules([]))) && !(await T.guarded("12", rules({}))), "either one missing, none, or not a list: not guarded");
  let asked = null;
  await T.guarded("12-p1", async (url) => ((asked = url), { ok: true, json: async () => [] }));
  ok(asked === `${T.API}/rules/branches/train%2F12-p1`, "the rules are asked for train/<id> itself, its slash encoded");
  let threw = false;
  try { await T.guarded("12", rules(null, 403)); } catch { threw = true; }
  ok(threw && !(await T.guarded("../x", rules([{ type: "creation" }, { type: "update" }]))), "an API error throws (the service counts it as not guarded); an id out of form is never guarded");
}

// ---- git ls-remote never blocks the event loop (#6540): a fake git on PATH, slow, failing or hanging
{
  const bin = mkdtempSync(join(tmpdir(), "pretest-lsremote-"));
  const args = join(bin, "args"), kid = join(bin, "kid");
  writeFileSync(join(bin, "git"), `#!/bin/sh\nprintf '%s\\n' "$@" > '${args}'\ncase "$FAKE_LS" in\n  slow) sleep 0.3; printf '%s\\trefs/heads/train/12\\n' ${sha("a")} ;;\n  fail) echo 'fatal: repository not found' >&2; exit 128 ;;\n  hang) exec sleep 30 ;;\n  tree) sleep 30 & echo $! > '${kid}.tmp' && mv '${kid}.tmp' '${kid}'; wait ;;\n  early) sleep 30 & echo $! > '${kid}.tmp' && mv '${kid}.tmp' '${kid}'; kill -TERM $PPID; wait ;;\n  bigout) echo 'warning: a transport warning' >&2; head -c 5000 /dev/zero ;;\n  bigerr) head -c 5000 /dev/zero >&2; sleep 30 ;;\n  quiet) exit 1 ;;\n  killed) kill -9 $$ ;;\nesac\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    process.env.FAKE_LS = "slow";
    const t0 = performance.now();
    let fired = null;
    setTimeout(() => { fired = performance.now() - t0; }, 20);
    const p = T.listTrains(() => T.lsRemote("https://example.invalid/x.git"));
    const returned = performance.now() - t0;
    const got = await p;
    const done = performance.now() - t0;
    ok(returned < 100 && fired !== null && fired < 250 && done >= 290, `a 20 ms timer fires while a slow ls-remote is pending (returned ${Math.round(returned)} ms, timer ${fired === null ? "not fired" : `${Math.round(fired)} ms`}, listed ${Math.round(done)} ms)`);
    ok(JSON.stringify(got) === JSON.stringify([{ id: "12", head: sha("a") }]), "the slow ls-remote's branches are listed");
    ok(readFileSync(args, "utf8").split("\n").slice(-5, -1).join(" ") === "ls-remote --refs https://example.invalid/x.git refs/heads/train/*", "git is asked for the remote's train/* branches");
    process.env.FAKE_LS = "fail";
    let err = null;
    try { await T.lsRemote("https://example.invalid/x.git"); } catch (e) { err = e; }
    ok(err?.message === "ls-remote failed: fatal: repository not found", "a failing ls-remote rejects with git's last line");
    process.env.FAKE_LS = "hang";
    err = null;
    const t1 = performance.now();
    try { await T.lsRemote("https://example.invalid/x.git", { timeoutMs: 200 }); } catch (e) { err = e; }
    ok(err?.message === "ls-remote failed: no answer in 200 ms" && performance.now() - t1 < 5000, "an ls-remote that never answers is killed at its timeout and rejects");
    // (Codex on #11102: the timeout kills git's whole process group, its transport helpers too)
    // (the helper's pid as the fake git wrote it: read once the file holds a whole number, not merely once it exists,
    //  since the shell creates it before it writes it; and its end waited for by its state, up to a deadline, never a
    //  fixed delay: a loaded runner can take longer than a second to reap it.  The ls-remote signal rows failed on a
    //  spot runner, run 49456098694, with nothing wrong in the teardown)
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const kidPid = async (deadline) => {
      while (performance.now() < deadline) {
        const n = Number(existsSync(kid) ? readFileSync(kid, "utf8").trim() : "");
        if (Number.isInteger(n) && n > 0) return n;
        await sleep(20);
      }
      return 0;
    };
    const aliveOf = (p) => { try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${p}/stat`, "utf8")); } catch { return false; } };
    const ended = async (p, deadline) => {
      while (aliveOf(p) && performance.now() < deadline) await sleep(20);
      return !aliveOf(p);
    };
    process.env.FAKE_LS = "tree";
    err = null;
    rmSync(kid, { force: true });
    // (3 s, not 300 ms: under CI load the fake git sometimes hadn't spawned its helper and written its pid by 300 ms, so the
    //  timeout killed git first and the row saw pid 0 -- #9197 run 50102915838.  The row tests the kill, not the delay)
    try { await T.lsRemote("https://example.invalid/x.git", { timeoutMs: 3000 }); } catch (e) { err = e; }
    const pid = await kidPid(performance.now() + 5000);
    const gone = pid > 0 && (await ended(pid, performance.now() + 10_000));
    // (a helper the timeout failed to end is a failed row, and is ended here so it doesn't outlive the test)
    if (pid > 0 && !gone) try { process.kill(pid, "SIGKILL"); } catch { /* (gone) */ }
    ok(err?.message === "ls-remote failed: no answer in 3000 ms" && gone, `at the timeout, git's descendants are killed with it (pid ${pid})`);
    // (an output past the bound is said so, whatever stderr holds)
    process.env.FAKE_LS = "bigout";
    err = null;
    try { await T.lsRemote("https://example.invalid/x.git", { maxBytes: 1000 }); } catch (e) { err = e; }
    ok(err?.message === "ls-remote failed: stdout over 1000 bytes", "a stdout past the bound is reported as such, not as stderr's warning");
    process.env.FAKE_LS = "bigerr";
    err = null;
    try { await T.lsRemote("https://example.invalid/x.git", { maxBytes: 1000, timeoutMs: 5000 }); } catch (e) { err = e; }
    ok(err?.message === "ls-remote failed: stderr over 1000 bytes", "a stderr past the bound is reported as such, never a fragment of it");
    // (a failure with no stderr never names the remote: its URL may hold a credential)
    for (const [mode, why] of [["quiet", "git exited with status 1"], ["killed", "git killed by SIGKILL"]]) {
      process.env.FAKE_LS = mode;
      err = null;
      try { await T.lsRemote("https://user:SECRET-MARKER@example.invalid/x.git"); } catch (e) { err = e; }
      ok(err?.message === `ls-remote failed: ${why}`, `a failure with no stderr (${mode}) is told by git's exit, never by the command line and its URL (${err?.message})`);
    }
    // (Codex on #11102: git's own group is out of the terminal's reach, so a Ctrl-C, a SIGTERM or an exit of the process
    //  while a look is live ends git and its helpers too; with no other listener the process still ends by the signal)
    const train = new URL("../ci/pretest/train.mjs", import.meta.url).href;
    const ending = [
      ["SIGINT", "", (c, s) => s === "SIGINT", "a Ctrl-C (SIGINT) ends the process by it"],
      ["SIGTERM", "", (c, s) => s === "SIGTERM", "a SIGTERM ends the process by it"],
      ["SIGTERM", `process.on("SIGTERM", () => { console.log("own"); setTimeout(() => process.exit(7), 100); });`, (c, s, out) => c === 7 && /own/.test(out), "a SIGTERM the process listens for itself is left to it"],
      // (the exit too only once the helper's pid is there, not after a time: 300 ms after its start a loaded machine's fake
      //  git hadn't written it yet, and the row saw pid 0 (run 51254383135))
      [null, `const { existsSync } = await import("node:fs"); setInterval(() => { if (existsSync(${JSON.stringify(kid)})) process.exit(3); }, 20);`, (c) => c === 3, "process.exit()"],
    ];
    process.env.FAKE_LS = "tree";
    for (const [sig, extra, ended_, what] of ending) {
      rmSync(kid, { force: true });
      const node = spawn(process.execPath, ["--input-type=module", "-e", `import * as T from ${JSON.stringify(train)}; ${extra} T.lsRemote("https://example.invalid/x.git").catch(() => {}); setInterval(() => {}, 1000);`], { stdio: ["ignore", "pipe", "inherit"] });
      let out = "";
      node.stdout.on("data", (b) => { out += b; });
      const exited = new Promise((r) => node.on("exit", (c, s) => r([c, s])));
      // (the signal only once the helper is there: its pid written whole, so the look is live with its helper spawned)
      //  The signal goes even when no pid came, so the process's own teardown still ends git and its helper; the row
      //  fails on the missing pid alone)
      const pid = await kidPid(performance.now() + 10_000);
      if (sig) node.kill(sig);
      let watchdog;
      const [c, s] = await Promise.race([exited, new Promise((r) => { watchdog = setTimeout(() => (node.kill("SIGKILL"), r([null, "timeout"])), 10_000); })]);
      clearTimeout(watchdog);
      // (the helper's end, waited for up to a deadline; one still there after it is a real leak, killed and failed)
      const gone = pid > 0 && (await ended(pid, performance.now() + 10_000));
      if (pid > 0 && !gone) try { process.kill(pid, "SIGKILL"); } catch { /* (gone) */ }
      ok(pid > 0 && ended_(c, s, out) && gone, `${what}, and a live look's git and its helpers end with it (exit ${c}, ${s}, pid ${pid})`);
    }
    // (a signal that comes while spawn() is still returning: git signals its parent as soon as it runs, before the
    //  process can be back from spawn.  Its handlers are installed before git starts, so it still ends git's group, as
    //  a later one does; installed after spawn, the process would end by the signal's default action and leave git's
    //  group running)
    process.env.FAKE_LS = "early";
    for (let k = 0; k < 3; k++) {
      rmSync(kid, { force: true });
      const node = spawn(process.execPath, ["--input-type=module", "-e", `import * as T from ${JSON.stringify(train)}; T.lsRemote("https://example.invalid/x.git").catch(() => {}); setInterval(() => {}, 1000);`], { stdio: ["ignore", "ignore", "inherit"] });
      const exited = new Promise((r) => node.on("exit", (c, s) => r([c, s])));
      let watchdog;
      const [c, s] = await Promise.race([exited, new Promise((r) => { watchdog = setTimeout(() => (node.kill("SIGKILL"), r([null, "timeout"])), 10_000); })]);
      clearTimeout(watchdog);
      const pid = await kidPid(performance.now() + 5000);
      const gone = pid > 0 && (await ended(pid, performance.now() + 10_000));
      if (pid > 0 && !gone) try { process.kill(pid, "SIGKILL"); } catch { /* (gone) */ }
      ok(s === "SIGTERM" && pid > 0 && gone, `a SIGTERM while git is just starting still ends git's group (try ${k + 1}: exit ${c}, ${s}, pid ${pid})`);
    }
    // (looks started together install the handlers once, and the last to end removes them)
    process.env.FAKE_LS = "tree";
    {
      const base = process.listenerCount("SIGTERM");
      const looks = [0, 1, 2].map(() => T.lsRemote("https://example.invalid/x.git", { timeoutMs: 300 }).catch(() => {}));
      const during = process.listenerCount("SIGTERM") - base;
      await Promise.all(looks);
      ok(during === 1 && process.listenerCount("SIGTERM") === base, `three looks at once: one SIGTERM handler while live, none after (${during}, then ${process.listenerCount("SIGTERM") - base})`);
    }
    // (two looks at once: their handlers installed once, so one signal ends both groups and the process by the signal)
    process.env.FAKE_LS = "tree";
    {
      rmSync(kid, { force: true });
      const node = spawn(process.execPath, ["--input-type=module", "-e", `import * as T from ${JSON.stringify(train)}; T.lsRemote("https://example.invalid/x.git").catch(() => {}); T.lsRemote("https://example.invalid/y.git").catch(() => {}); setInterval(() => {}, 1000);`], { stdio: ["ignore", "ignore", "inherit"] });
      const exited = new Promise((r) => node.on("exit", (c, s) => r([c, s])));
      const pid = await kidPid(performance.now() + 10_000);
      await sleep(300);
      const pids = spawnSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8" }).stdout.split("\n").map((l) => l.trim().split(/\s+/)).filter((f) => f[2] === "sleep" && f[3] === "30").map((f) => Number(f[0]));
      // (this test's own helpers: sleep 30s whose environment carries FAKE_LS=tree, read while they live)
      const mine = pids.filter((p) => { try { return readFileSync(`/proc/${p}/environ`, "latin1").includes("FAKE_LS=tree"); } catch { return false; } });
      node.kill("SIGTERM");
      let watchdog;
      const [c, s] = await Promise.race([exited, new Promise((r) => { watchdog = setTimeout(() => (node.kill("SIGKILL"), r([null, "timeout"])), 10_000); })]);
      clearTimeout(watchdog);
      const left = [];
      for (const p of mine) if (!(await ended(p, performance.now() + 10_000))) { left.push(p); try { process.kill(p, "SIGKILL"); } catch { /* (gone) */ } }
      ok(s === "SIGTERM" && pid > 0 && mine.length >= 2 && left.length === 0, `two live looks: one SIGTERM ends both groups and the process by it (exit ${c}, ${s}, helpers ${mine.length}, left ${left.length})`);
    }
  } finally {
    process.env.PATH = path;
    delete process.env.FAKE_LS;
    rmSync(bin, { recursive: true, force: true });
  }
}

// ---- the plan's filter
{
  const plan = { jobs: [{ name: "a", runs: 1, timeout_minutes: 5 }, { name: "b", runs: 1, timeout_minutes: 5 }, { name: "wasm-pins", runs: 1, timeout_minutes: 5 }], skipped: [] };
  ok(T.filterPlan(plan, null) === plan, "no filter: the plan as it is");
  ok(JSON.stringify(T.filterPlan(plan, ["b"]).jobs.map((j) => j.name)) === '["b"]', "Train-Jobs keeps only its names");
  ok(/not in the plan: zz/.test(T.filterPlan(plan, ["b", "zz"]).why) && /wasm-pins/.test(T.filterPlan(plan, ["wasm-pins"]).why), "a name not in the plan, or one the plan never runs here, is refused");
}

// ---- the check run's text and its writes
{
  const line = { v: 1, train: "12", partial: false, master: sha("a"), head: sha("b"), tree: sha("c"), outcome: "red", jobs: { x: "pass", y: "fail" }, wall_seconds: 600, vm_minutes: 20 };
  const p = G.trainCheck("12", null, { done: 1, of: 3 });
  ok(p.title === "train 12: running, 1 of 3 lanes done" && p.text === undefined, "in progress: the lanes done, and no JSON yet");
  const d = G.trainCheck("12", line);
  ok(d.title.startsWith("train 12: measured: red") && /- fail: y/.test(d.summary) && JSON.parse(d.text).outcome === "red" && JSON.parse(d.text).jobs.y === "fail", "done: the summary, and the whole line as JSON in text");
  const big = G.trainCheck("12", { ...line, jobs: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`job-${i}-${"x".repeat(20)}`, "pass"])) });
  ok(big.text.length <= G.TEXT_MAX && JSON.parse(big.text).truncated === true && JSON.parse(big.text).outcome === "red" && JSON.parse(big.text).partial === false, "a line too long for the field drops its jobs' map, never its outcome");
  // (a line still too long without its jobs is cut to the outcome, and stays partial unless it said exactly false)
  const huge = (o) => JSON.parse(G.trainCheck("12", { ...line, ...o, shards: Array.from({ length: 2000 }, (_, i) => ({ jobs: [`job-${i}-${"y".repeat(30)}`], attempts: [] })) }).text);
  ok(huge({ partial: true }).partial === true && huge({ partial: true }).truncated === true && huge({ partial: undefined }).partial === true && huge({ partial: false }).partial === false,
    "the cut-down line fails closed: partial unless the line said exactly false");
  const kept = JSON.parse(big.text);
  ok(kept.tree === sha("c") && kept.vm_minutes === 20 && kept.train === "12" && JSON.stringify(kept.jobs) === "{}",
    "the jobs' map goes first: when the rest then fits, the rest of the line is kept whole");

  const calls = [];
  const f = async (url, o) => {
    calls.push([o?.method ?? "GET", url, o?.body ? JSON.parse(o.body) : null]);
    if (url.endsWith("/installation")) return { status: 200, json: async () => ({ id: 5 }) };
    if (url.endsWith("/access_tokens")) return { status: 201, json: async () => ({ token: "ghs_x" }) };
    if (o.method === "POST") return { status: 201, json: async () => ({ id: 77 }) };
    if (o.method === "PATCH") return { status: 200, json: async () => ({}) };
    return { status: 500 };
  };
  const sign = async () => Buffer.from("sig");
  const id = await G.checkRun(null, { head_sha: sha("b"), status: "in_progress" }, { appId: "1", sign, fetch: f });
  const again = await G.checkRun(77, { status: "completed" }, { appId: "1", sign, fetch: f });
  const posts = calls.filter((c) => c[1].includes("/check-runs"));
  ok(id === 77 && again === 77 && posts[0][0] === "POST" && posts[0][2].name === "pretest" && posts[1][0] === "PATCH" && posts[1][1].endsWith("/check-runs/77"),
    "a new check run is POSTed as pretest and its id kept; an update PATCHes that id");
  const logs = [];
  ok((await G.checkRun(null, {}, { appId: "1", sign, fetch: async (u, o) => (u.includes("/check-runs") ? { status: 422 } : f(u, o)), log: (s) => logs.push(s) })) === null && /HTTP 422/.test(logs[0]),
    "a write GitHub refuses is null, with only its status logged");
}

// ---- one train end to end: a scratch origin, the real masterPlan, a fake VM and a fake poster
const dir = mkdtempSync(join(tmpdir(), "pretest-train-"));
try {
  const origin = join(dir, "origin");
  mkdirSync(join(origin, "scripts"), { recursive: true });
  mkdirSync(join(origin, ".github", "workflows"), { recursive: true });
  copyFileSync(join(root, "scripts", "ci-local.py"), join(origin, "scripts", "ci-local.py"));
  writeFileSync(join(origin, ".github", "workflows", "ci.yml"),
    "name: t\non: push\njobs:\n  good:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: \"true\"\n  other:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: \"true\"\n  third:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: \"true\"\n  export-controls:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: \"true\"\n");
  writeFileSync(join(origin, "a.txt"), "base\n");
  git(origin, "init", "-q", "-b", "master");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "base");
  const base = git(origin, "rev-parse", "HEAD");
  const train = (id, msg, from = base) => {
    git(origin, "checkout", "-q", "-B", `train/${id}`, from);
    writeFileSync(join(origin, "b.txt"), `${id}\n`);
    git(origin, "add", ".");
    git(origin, "commit", "-q", "-m", msg);
    return git(origin, "rev-parse", "HEAD");
  };
  const t1 = train("1", `Train 1\n\nTrain-Base: ${base}`);
  const t2 = train("2", `Train 2\n\nTrain-Base: ${base}\nTrain-Jobs: other`);
  const t3 = train("3", `Train 3\n\nTrain-Base: ${base}\nTrain-Jobs: other,nosuch`);
  const t4 = train("4", "Train 4, no trailer");
  git(origin, "checkout", "-q", "--orphan", "side");
  git(origin, "commit", "-q", "-m", "side");
  const side = git(origin, "rev-parse", "HEAD");
  const t5 = train("5", `Train 5\n\nTrain-Base: ${side}`, side);
  git(origin, "checkout", "-q", "master");
  writeFileSync(join(origin, "a.txt"), "master moved\n");
  git(origin, "commit", "-q", "-am", "master moves on");
  const moved = git(origin, "rev-parse", "HEAD");
  const t7 = train("7", `Train 7\n\nTrain-Base: ${moved}`);
  git(origin, "checkout", "-q", "master");

  const bare = join(dir, "bare.git"), checkout = join(dir, "master"), out = join(dir, "runs.jsonl");
  git(dir, "init", "-q", "--bare", bare);
  git(dir, "init", "-q", checkout);
  const a = { bare, masterCheckout: checkout, out, repo: origin, shards: 2 };
  const execs = [], byName = new Map();
  const runs = [];
  const vm = {
    async create({ run, shard }) { runs.push(run); if (!RUN_ID.test(run) || run.endsWith("-")) throw Object.assign(new Error("bad_form"), { code: "bad_form" }); return { name: `w-${run}-${shard}`, ready: Promise.resolve() }; },
    async check() { return true; },
    async exec(name, argv) { execs.push(argv); byName.set(name, argv); return { code: 0 }; },
    async fetch(name) {
      const argv = byName.get(name);
      const jobs = argv.flatMap((x, i) => (argv[i - 1] === "--jobs" ? x.split(",") : []));
      return Buffer.from(JSON.stringify({ v: 1, tree: argv[argv.indexOf("--tree") + 1], error: null, failed: false, jobs: jobs.map((n) => ({ name: n, ok: n !== "third", seconds: 5 })) }));
    },
    async destroy() {},
  };
  const posts = [];
  // (each write takes less time than the one before: only writes made one after another land in order)
  let slow = 40;
  const check = async (id, body) => { await new Promise((r) => setTimeout(r, Math.max(0, (slow -= 10)))); posts.push([id, body]); return id ?? 900 + posts.length; };
  const opts = { log: () => {}, preflight: async () => true, check, text: G.trainCheck };

  const l1 = await T.measureTrain(a, vm, { id: "1", head: t1 }, opts);
  const tree1 = git(origin, "rev-parse", `${t1}^{tree}`);
  ok(l1.train === "1" && l1.head === t1 && l1.master === base && l1.tree === tree1 && l1.outcome === "red" && l1.jobs.good === "pass" && l1.jobs.third === "fail" && l1.jobs["export-controls"] === "pass" && l1.long === true,
    "a train: measured on Train-Base's plan (the long tier), its own tree, red with the failed job named");
  ok(execs.every((x) => x[x.indexOf("--master") + 1] === base && x[x.indexOf("--head") + 1] === t1 && x.includes("--long")), "each worker gets Train-Base as master, the train's head, and --long");
  ok(posts[0][0] === null && posts[0][1].status === "in_progress" && posts[0][1].head_sha === t1 && posts[0][1].output.title === "train 1: running, 0 of 2 lanes done",
    "its check run starts in progress on the train's head");
  const lanes = posts.filter((p) => p[0] !== null && p[1].status === undefined).map((p) => p[1].output.title);
  ok(JSON.stringify(lanes) === JSON.stringify(["train 1: running, 1 of 2 lanes done", "train 1: running, 2 of 2 lanes done"]), "it's updated as each lane finishes, in order");
  const last = posts[posts.length - 1];
  ok(last[0] === 901 && last[1].status === "completed" && last[1].conclusion === "failure" && JSON.parse(last[1].output.text).outcome === "red" && JSON.parse(last[1].output.text).train === "1",
    "then completed, a red train a failure, with the line as JSON in text, on the same check run");

  {
    // (Codex on #6334 #7: a red train's failing job's tail goes to runs.jsonl as worker_diag, never into its check)
    const vmT = { ...vm, async fetch(name) { const b = JSON.parse((await vm.fetch(name)).toString()); if (b.jobs.some((j) => j.name === "third")) b.job_tails = { third: ["TAIL_MARKER"] }; return Buffer.from(JSON.stringify(b)); } };
    const before = posts.length;
    const lT = await T.measureTrain(a, vmT, { id: "1", head: t1 }, opts);
    const rec = JSON.parse(readFileSync(out, "utf8").trim().split("\n").at(-1));
    ok(lT.outcome === "red" && JSON.stringify(rec.worker_diag ?? []).includes("TAIL_MARKER") && !JSON.stringify(posts.slice(before)).includes("TAIL_MARKER") && !JSON.stringify(lT).includes("TAIL_MARKER"),
      "a train's failing job's tail is kept in runs.jsonl (worker_diag), never in its check run or its line");
  }
  execs.length = 0; posts.length = 0;
  const l2 = await T.measureTrain(a, vm, { id: "2", head: t2 }, opts);
  ok(l2.outcome === "green" && JSON.stringify(Object.keys(l2.jobs)) === '["other"]' && execs.length === 1, "Train-Jobs: only its jobs run");
  const last2 = posts[posts.length - 1][1];
  for (const [partial, outcome, want] of [[false, "green", "success"], [false, "red", "failure"], [true, "green", "failure"], [undefined, "green", "failure"], ["false", "green", "failure"]]) {
    ok(T.trainConclusion({ partial, outcome }, false) === want && T.trainConclusion({ partial, outcome }, true) === "neutral",
      `a train with partial ${JSON.stringify(partial)}, ${outcome}: ${want} (neutral in shadow mode)`);
  }
  ok(l2.outcome === "green" && last2.conclusion === "failure" && !/neutral/.test(last2.output.summary), "a green Train-Jobs (partial) train is never a success: it covers only the jobs it named (F3b)");
  ok(l2.partial === true && JSON.stringify(l2.requested) === '["other"]' && l1.partial === false && !("requested" in l1) && JSON.parse(last2.output.text).partial === true && /partial/.test(last2.output.title),
    "a Train-Jobs run is partial, its jobs named, in the line, the JSON and the title; a whole-plan run isn't");

  {
    // (#4470: shadow mode reaches the completed check run through measureTrain, not only trainConclusion)
    const shadowText = /^Pretest shadow: a measurement only, posted as neutral\./m;
    const gating = /^Pretest: success only when/m;
    const notShadow = !shadowText.test(last[1].output.summary) && !shadowText.test(last2.output.summary) && gating.test(last[1].output.summary) && gating.test(last2.output.summary);
    // (lanes: train 1 runs the whole plan on 2 shards, train 2's Train-Jobs one; train 4 has no Train-Base, so no check opens)
    for (const [id, head, outcome, lanes] of [["1", t1, "red", 2], ["2", t2, "green", 1], ["4", t4, "infra", null]]) {
      posts.length = 0;
      const l = await T.measureTrain({ ...a, shadow: true }, vm, { id, head }, opts);
      const done = posts.filter((p) => p[1].status === "completed");
      const body = done.at(-1)?.[1];
      ok(l.outcome === outcome && done.length === 1 && body.conclusion === "neutral" && shadowText.test(body.output.summary) && !gating.test(body.output.summary) && JSON.parse(body.output.text).outcome === outcome,
        `in shadow mode ${outcome === "infra" ? "an" : "a"} ${outcome} train's completed check run is neutral, with the informational shadow summary`);
      // (shadow mode still shows progress: the check opens in progress, each lane updates it, and the same check completes)
      const progress = lanes === null
        ? posts.length === 1 && posts[0][0] === null && posts[0][1].head_sha === head
        : posts.length === lanes + 2 && posts[0][0] === null && posts[0][1].status === "in_progress" && posts[0][1].head_sha === head
          && posts.slice(1, -1).every((p) => p[0] === 901 && p[1].status === undefined) && posts.at(-1)[0] === 901;
      ok(progress, lanes === null ? `in shadow mode a train with no Train-Base posts one completed check run on its head`
        : `in shadow mode a ${outcome} train's check run opens in progress, updates per lane (${lanes}), and completes on the same check run`);
    }
    ok(notShadow, "out of shadow mode the same trains' summaries are the gating text, never the shadow one");
  }

  {
    // (ids of every form the branch name allows reach the VMs with a run id of the VMs' own form)
    const forms = ["TrainA", "train.a", "train_a", "x".repeat(30), "Z9-p12"];
    for (const id of forms) {
      const h = train(id, `T\n\nTrain-Base: ${base}\nTrain-Jobs: other`);
      git(origin, "checkout", "-q", "master");
      runs.length = 0;
      const l = await T.measureTrain(a, vm, { id, head: h }, opts);
      ok(l.outcome === "green" && runs.length > 0 && runs.every((r) => RUN_ID.test(r)), `train ${id}: its run id fits the VMs' form, and it runs (${l.outcome}, ${runs[0]})`);
    }
    // (a Train-Base that is an annotated tag's own sha, though it points at a master commit, is refused)
    git(origin, "tag", "-a", "-m", "a tag", "base-tag", base);
    const tagSha = git(origin, "rev-parse", "base-tag");
    git(bare, "fetch", "-q", origin, "refs/tags/base-tag:refs/tags/base-tag");
    const tt = train("tag", `T\n\nTrain-Base: ${tagSha}`);
    git(origin, "checkout", "-q", "master");
    execs.length = 0;
    const lt = await T.measureTrain(a, vm, { id: "tag", head: tt }, opts);
    ok(lt.outcome === "infra" && /isn't a commit/.test(lt.why) && execs.length === 0, `a tag object as Train-Base runs nothing (${lt.outcome}, ${lt.why})`);
  }
  {
    // (#6275, Codex on #11097 #3: a green train whose shard ran 30 min, far over its planned weight (2), logs it)
    let t = Date.now();
    const slowVm = { ...vm, async exec(name, argv) { t += 30 * 60_000; return vm.exec(name, argv); } };
    const said = [];
    const lo = await T.measureTrain(a, slowVm, { id: "2", head: t2 }, { ...opts, log: (l) => said.push(l), now: () => t });
    ok(lo.outcome === "green" && JSON.stringify(lo.over_weight) === JSON.stringify([{ shard: 0, weight: 2, minutes: 30 }])
      && said.includes("train 2: shard 0 ran 30 min, over its planned weight of 2 GitHub-min (durations.json may be out of date): other"),
      `a green train's run logs a shard over its plan (${lo.outcome}, ${JSON.stringify(lo.over_weight)}, ${said.filter((l) => l.includes("over")).join(" | ")})`);
  }
  {
    // (a check run GitHub won't complete: tried again, then the line says so and the train isn't done)
    const failing = async (id, body) => (body.status === "completed" ? null : (id ?? 4242));
    const naps = [];
    const lf = await T.measureTrain(a, vm, { id: "2", head: t2 }, { ...opts, check: failing, sleep: async (ms) => naps.push(ms) });
    ok(lf.posted === false && JSON.stringify(naps) === JSON.stringify(T.POST_RETRY_MS), "a completion GitHub refuses is tried again, then the line says posted: false");
    const only = S.measured(JSON.stringify({ ...lf }) + "\n");
    ok(!only.get(`train:2:${t2}`).final && only.get(`train:2:${t2}`).tries === 1, "an unposted green isn't done: a later pass measures the train again");
  }
  for (const [id, head, why] of [["3", t3, /not in the plan: nosuch/], ["4", t4, /no Train-Base/], ["5", t5, /Train-Base isn't on master/], ["7", t7, /isn't built on Train-Base/]]) {
    execs.length = 0; posts.length = 0;
    const l = await T.measureTrain(a, vm, { id, head }, opts);
    ok(l.outcome === "infra" && why.test(l.why) && execs.length === 0 && posts.length === 1 && posts[0][1].status === "completed" && posts[0][1].head_sha === head,
      `a request that can't run as asked (${why.source}) runs nothing: infra, posted once, completed`);
  }
  {
    const t6 = train("6", `Train 6\n\nTrain-Base: ${t1}`, t1);
    git(origin, "checkout", "-q", "master");
    execs.length = 0;
    const l = await T.measureTrain(a, vm, { id: "6", head: t6 }, opts);
    ok(l.outcome === "infra" && /isn't on master/.test(l.why) && execs.length === 0, "a Train-Base that is another train's commit, not master's, never chooses the plan");
  }
  {
    posts.length = 0;
    const l = await T.measureTrain(a, vm, { id: "1", head: sha("e") }, opts);
    ok(l === null && posts.length === 0, "a train whose head moved since it was listed isn't measured or posted");
  }
  {
    posts.length = 0;
    const l = await T.measureTrain(a, vm, { id: "nosuch", head: sha("e") }, opts);
    ok(l.outcome === "error" && l.chosen === true && l.head === sha("e") && posts.length === 0, "a fetch that fails writes its line against the listed head, never posted");
  }
  let refused = false;
  try { await T.measureTrain(a, vm, { id: "1", head: t1 }, { ...opts, preflight: async () => false }); } catch { refused = true; }
  ok(refused, "no train runs without the preflight");

  // ---- the service: which trains a pass runs
  const lines = readFileSync(out, "utf8");
  const done = S.measured(lines);
  ok(done.get(`train:1:${t1}`).final && done.get(`train:3:${t3}`).final && done.get(`train:4:${t4}`).final && !done.get(`train:nosuch:${sha("e")}`).final,
    "a train's red, green or request-refused line makes it done; an error doesn't");
  ok(!done.has(`1:${t1}`) && done.get(`train:nosuch:${sha("e")}`).tries === 1, "a train's line never counts as a PR's");
  const ran = [], logs = [];
  const listed = [{ id: "9", head: sha("9") }, { id: "1", head: t1 }, { id: "10", head: sha("a") }, { id: "nosuch", head: sha("e") }];
  await S.passTrains(done, { trains: async () => listed, guard: async (id) => id !== "9", measureTrain: async (t) => ran.push(t.id), log: (s) => logs.push(s) });
  ok(JSON.stringify(ran) === '["10","nosuch"]', "a pass runs the trains not done (an error's retried), oldest id first");
  ok(logs.some((l) => /train 9: no active rule/.test(l)), "a train whose branch no active rule guards isn't run, and it's logged");
  ran.length = 0;
  await S.passTrains(done, { trains: async () => [{ id: "11", head: sha("b") }], guard: async () => { throw new Error("API 403"); }, measureTrain: async (t) => ran.push(t.id), log: () => {} });
  ok(ran.length === 0, "rules that can't be read: not guarded, not run");
  {
    const order = [];
    const a2 = { out: join(dir, "svc.jsonl"), max: 4 };
    const pr = (n) => ({ number: n, state: "open", draft: false, updated_at: `2026-12-04T10:0${n}:00Z`, base: { ref: "master", repo: { full_name: S.SAME_REPO } }, head: { sha: sha(String(n)), repo: { full_name: S.SAME_REPO } } });
    await S.pass(a2, {
      list: async () => [pr(1), pr(2)], get: async (n) => pr(n), measure: async (n) => (order.push(`pr${n}`), true),
      trains: async () => [{ id: "7", head: sha("7") }], guard: async () => true, measureTrain: async (t) => (order.push(`train${t.id}`), null), log: () => {},
    });
    ok(JSON.stringify(order) === '["train7","pr1","train7","pr2"]', "a pass looks at the trains first and again before each PR after the first (PRs oldest-updated first)");
    const slept = [];
    let looks = 0;
    await S.gapWithTrains(a2, { trains: async () => (looks++, []), guard: async () => true, measureTrain: async () => null }, { sleep: async (ms) => slept.push(ms), gap: S.PASS_GAP_MS, log: () => {} });
    ok(slept.reduce((s, x) => s + x, 0) === S.PASS_GAP_MS && slept.every((x) => x <= S.TRAIN_POLL_MS) && looks === slept.length, "between passes, the trains are looked at every TRAIN_POLL_MS");
    const plain = [];
    await S.gapWithTrains(a2, {}, { sleep: async (ms) => plain.push(ms), gap: 5, log: () => {} });
    // (in the rights cooldown, no train is looked at: one sleep)
    let looked = 0;
    const cool = [];
    await S.gapWithTrains(a2, { trains: async () => (looked++, []), guard: async () => true, measureTrain: async () => null }, { sleep: async (ms) => cool.push(ms), gap: S.RIGHTS_GAP_MS, log: () => {} });
    ok(looked === 0 && JSON.stringify(cool) === JSON.stringify([S.RIGHTS_GAP_MS]), "after a refused right, the cooldown starts no train");
    // (a train found unguarded isn't asked about again for a while: the anonymous API's quota is shared)
    S.resetRulesState();
    let asked = 0, t = 1_000_000;
    const look = () => S.passTrains(new Map(), { trains: async () => [{ id: "ung", head: sha("9") }], guard: async () => (asked++, false), measureTrain: async () => null, log: () => {}, now: () => t });
    await look(); t += 2 * 60_000; await look(); t += S.UNGUARDED_TTL_MS; await look();
    ok(asked === 2, `an unguarded train's rules are asked again only after UNGUARDED_TTL_MS (${asked} asks)`);
    // (however many train branches there are, the rules API is asked at most RULES_PER_HOUR times an hour)
    S.resetRulesState();
    let many = 0;
    const stack = Array.from({ length: 25 }, (_, i) => ({ id: `stack-p${i}`, head: sha("8") }));
    const lookAll = () => S.passTrains(new Map(), { trains: async () => stack, guard: async () => (many++, false), measureTrain: async () => null, log: () => {}, now: () => t });
    for (let k = 0; k < 30; k++) { await lookAll(); t += 2 * 60_000; }
    ok(many <= S.RULES_PER_HOUR, `25 unguarded stack branches over an hour: ${many} rules reads, within the budget of ${S.RULES_PER_HOUR}`);
    t += 60 * 60_000;
    const before = many;
    await lookAll();
    ok(many > before && many <= 2 * S.RULES_PER_HOUR, `an hour later the budget is there again (${before} -> ${many})`);
    // (ten unguarded branches sorting first never starve a guarded one: a branch not yet asked goes before them)
    S.resetRulesState();
    const ten = Array.from({ length: 10 }, (_, i) => ({ id: `a-${i}`, head: sha("7") }));
    const ran = [];
    const lookTen = (extra) => S.passTrains(new Map(), { trains: async () => [...ten, ...extra], guard: async (id) => id === "z-guarded", measureTrain: async (tr) => (ran.push(tr.id), null), log: () => {}, now: () => t });
    for (let k = 0; k < 30; k++) { await lookTen([]); t += 2 * 60_000; }
    t += 30 * 60_000;
    for (let k = 0; k < 60 && !ran.includes("z-guarded"); k++) { await lookTen([{ id: "z-guarded", head: sha("6") }]); t += 2 * 60_000; }
    ok(ran.includes("z-guarded"), "a guarded train that sorts after ten unguarded ones gets its turn and runs within two hours");
    // (a train whose rules read failed once isn't starved by new branches arriving every hour: oldest turn first)
    S.resetRulesState();
    ran.length = 0;
    let fails = 1, hour = 0;
    const arrivals = () => Array.from({ length: 10 }, (_, i) => ({ id: `n${hour}-${i}`, head: sha("5") }));
    const guardOnce = async (id) => { if (id === "0-first" && fails-- > 0) throw new Error("503"); return id === "0-first"; };
    const nine = Array.from({ length: 9 }, (_, i) => ({ id: `b-${i}`, head: sha("4") }));
    for (let k = 0; k < 150 && !ran.includes("0-first"); k++) {
      hour = Math.floor(k / 30);
      await S.passTrains(new Map(), { trains: async () => [{ id: "0-first", head: sha("3") }, ...nine, ...(hour ? arrivals() : [])], guard: guardOnce, measureTrain: async (tr) => (ran.push(tr.id), null), log: () => {}, now: () => t });
      t += 2 * 60_000;
    }
    ok(ran.includes("0-first"), "a train whose rules read failed once still runs, though ten new branches arrive every hour");
    S.resetRulesState();
    // (a failure listing the trains never ends the PRs' pass)
    const done2 = [];
    await S.pass({ out: join(dir, "svc2.jsonl"), max: 4 }, {
      list: async () => [pr(1), pr(2)], get: async (n) => pr(n), measure: async (n) => (done2.push(n), true),
      trains: async () => { throw new Error("ls-remote failed"); }, guard: async () => true, measureTrain: async () => null, log: () => {},
    });
    ok(JSON.stringify(done2) === "[1,2]", "a failure listing the trains is logged, and every PR of the pass is still measured");
    ok(JSON.stringify(plain) === "[5]", "with no trains wired, the gap is one sleep");
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failed ? `${failed} failed` : "all passed");
process.exitCode = failed ? 1 : 0;
