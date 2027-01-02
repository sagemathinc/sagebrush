// ci: checks.6 order=34
// ci/pretest: the worker's run (worker-run.mjs) and the controller's logic (controller.mjs), against a fake vm.mjs
// with the real one's signatures (create, exec, fetch, destroy).  The git rows use scratch repositories; the end-to-end
// rows have the fake VM run the real worker-run.mjs locally, over a scratch repository with a copy of ci-local.py and
// a two-job workflow, so a whole run (fetch, M, the shard's jobs, result.json, the controller's reading of it) is
// tested without GCP or SSH.
//   node scripts/test-pretest.mjs
import { spawnSync } from "node:child_process";
import fs, { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as C from "../ci/pretest/controller.mjs";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { clean, gcpWhy, ownImage, pretestVm, safeWord } from "../ci/pretest/vm.mjs";
import { opWhy, preflight } from "../ci/pretest/preflight.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const workerPath = join(root, "ci", "pretest", "worker-run.mjs");
let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const sh = (cwd, cmd, args) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const git = (cwd, ...args) => sh(cwd, "git", args);

// ---- planShards, on this repository's own plan
{
  const r = spawnSync("python3", ["scripts/ci-local.py", "--list-json"], { cwd: root, encoding: "utf8" });
  const plan = JSON.parse(r.stdout);
  const names = plan.jobs.map((j) => j.name).filter((n) => !C.EXCLUDE.includes(n));
  for (const k of [1, 3, 4, 8]) {
    const shards = C.planShards(plan, k);
    const all = shards.flatMap((s) => s.jobs);
    ok(shards.length <= k && all.length === names.length && new Set(all).size === all.length && names.every((n) => all.includes(n)), `K=${k}: every planned job is in exactly one of ${shards.length} shards, wasm-pins in none`);
    const eng = shards.find((s) => s.jobs.includes("engine-wasm"));
    ok(eng && C.ENGINE_ORDER.filter((n) => names.includes(n)).join(",") === eng.jobs.filter((n) => C.ENGINE_ORDER.includes(n)).join(","), `K=${k}: the engine jobs are in one shard, in their order`);
    ok(shards.every((s) => s.jobs.join(",") === names.filter((n) => s.jobs.includes(n)).join(",")), `K=${k}: each shard keeps the plan's order`);
    ok(shards.every((s) => s.jobs.every((n) => s.runs[n] === plan.jobs.find((j) => j.name === n).runs)), `K=${k}: each shard carries its jobs' planned runs`);
  }
  const four = C.planShards(plan, 4).map((s) => s.weight);
  const units = plan.jobs.filter((j) => !C.EXCLUDE.includes(j.name));
  const heaviest = Math.max(...units.filter((j) => !C.ENGINE_ORDER.includes(j.name)).map((j) => j.runs * Math.min(j.timeout_minutes, 45)),
    units.filter((j) => C.ENGINE_ORDER.includes(j.name)).reduce((t, j) => t + j.runs * Math.min(j.timeout_minutes, 45), 0));
  ok(Math.max(...four) - Math.min(...four) <= heaviest, `K=4: the shards' weights are within one unit of each other (${four.join(", ")})`);
  let threw = false;
  try { C.planShards(plan, 0); } catch { threw = true; }
  ok(threw, "a shard count below 1 is refused");
  let oddThrew = null;
  try { C.planShards({ jobs: [...plan.jobs, { name: "unit_test", runs: 1, timeout_minutes: 5 }], skipped: [] }, 4); } catch (e) { oddThrew = e.message; }
  ok(oddThrew && /unit_test/.test(oddThrew), "a job id a worker can't be given (unit_test) is refused by name, never silently left out");
  ok(["wasm-pins", "wasm-publish", "core-api-stamp"].every((n) => C.EXCLUDE.includes(n)) && C.planShards({ jobs: [{ name: "core-api-stamp", runs: 1, timeout_minutes: 5 }, { name: "checks", runs: 1, timeout_minutes: 5 }] }, 2).flatMap((s) => s.jobs).join() === "checks",
    "master's own write jobs (pins, publishing, the Core API stamp) are never planned");
  // (the master checkout is cleaned before each plan, so the measurements can't live in it)
  const args = (out, bare = "/tmp/b.git") => ["--prs", "1", "--bare", bare, "--master-checkout", "/var/lib/pretest-ctl/master", "--out", out];
  const refused = (argv) => { try { C.parseArgs(argv); return false; } catch { return true; } };
  ok(refused(args("/var/lib/pretest-ctl/master/runs.jsonl")) && refused(args("/var/lib/pretest-ctl/master/x/../runs.jsonl")) && refused(args("/tmp/o.jsonl", "/var/lib/pretest-ctl/master/b.git")) && !refused(args("/var/lib/pretest-ctl/runs.jsonl")) && !refused(args("/var/lib/pretest-ctl/master2/runs.jsonl")),
    "--out or --bare inside the master checkout is refused (it's cleaned before each plan); a sibling path is fine");
  {
    // (a "..name" entry inside is inside, the checkout itself is refused, and a link into it is seen through)
    const t = mkdtempSync(join(tmpdir(), "pretest-inside-"));
    try {
      const co = join(t, "master");
      mkdirSync(join(co, "..runs"), { recursive: true });
      symlinkSync(co, join(t, "link"));
      const a2 = (out) => ["--prs", "1", "--bare", join(t, "b.git"), "--master-checkout", co, "--out", out];
      ok(refused(a2(join(co, "..runs", "o.jsonl"))) && refused(a2(co)) && refused(a2(join(t, "link", "o.jsonl"))) && !refused(a2(join(t, "o.jsonl"))),
        "a '..name' entry inside the checkout, the checkout itself and a path through a link into it are all refused");
      // (a link inside the checkout to an outside file, a link outside to a file not made yet inside, and a directory
      // link followed by .. that lands inside: git clean would take each, so each is refused. The last path is written
      // as a string: join() would take its ".." lexically, as the guard must not)
      writeFileSync(join(t, "ext.jsonl"), "");
      symlinkSync(join(t, "ext.jsonl"), join(co, "linked.jsonl"));
      symlinkSync(join(co, "future.jsonl"), join(t, "to-future.jsonl"));
      mkdirSync(join(co, "sub"));
      symlinkSync(join(co, "sub"), join(t, "dirlink"));
      ok(refused(a2(join(co, "linked.jsonl"))) && refused(a2(join(t, "to-future.jsonl"))) && refused(a2(`${t}/dirlink/../o.jsonl`)) && !refused(a2(join(t, "ext.jsonl"))),
        "a link inside to a file outside, a link outside to a file not yet made inside, and a link's .. landing inside are refused; the outside file itself is fine");
    } finally {
      rmSync(t, { recursive: true, force: true });
    }
  }
}

// ---- readResult: a worker's result is believed only about its own shard
{
  const shard = { jobs: ["a", "b", "c"], runs: { a: 1, b: 2, c: 1 } };
  const tree = "1".repeat(40);
  const res = (o) => Buffer.from(JSON.stringify({ v: 1, tree, error: null, failed: false, jobs: [], ...o }));
  const good = C.readResult(res({ jobs: [{ name: "a", ok: true, seconds: 10 }, { name: "b", ok: true, seconds: 5 }, { name: "b", ok: true, seconds: 6 }, { name: "c", ok: true, seconds: 1 }] }), { tree, shard });
  ok(good.ok && good.jobs.a === "pass" && good.jobs.b === "pass" && good.jobs.c === "pass" && good.seconds.b === 11, "every run passed: each job passes, its runs' seconds summed");
  const mixed = C.readResult(res({ jobs: [{ name: "a", ok: false, seconds: 1 }, { name: "b", ok: true, seconds: 1 }, { name: "zz", ok: true, seconds: 1 }, { name: "__proto__", ok: true }] }), { tree, shard });
  ok(mixed.ok && mixed.jobs.a === "fail" && mixed.jobs.b === "pass" && mixed.jobs.c === "missing" && !("zz" in mixed.jobs) && Object.keys(mixed.jobs).length === 3,
    "a failed run fails its job; a job with runs, none failed, passes (a PR may change its matrix); none is missing; names not in the shard are ignored");
  // (a worker can't fail another shard's job: measurePr merges the shards' jobs, so a foreign name would land there)
  const foreign = C.readResult(res({ jobs: [{ name: "a", ok: true, seconds: 1 }, { name: "b", ok: true }, { name: "c", ok: true }, { name: "other-shard-job", ok: false }, { name: "constructor", ok: false }] }), { tree, shard });
  ok(foreign.ok && Object.keys(foreign.jobs).sort().join() === "a,b,c" && Object.values(foreign.jobs).every((v) => v === "pass"), "a failing job named outside the shard is ignored: a worker can't make another shard red");
  // (a job named like an Object member counts like any other)
  const oddNames = { jobs: ["constructor", "toString"], runs: { constructor: 1, toString: 1 } };
  const named = C.readResult(Buffer.from(JSON.stringify({ v: 1, tree, error: null, failed: false, jobs: [{ name: "constructor", ok: true, seconds: 3 }, { name: "toString", ok: true, seconds: 4 }] })), { tree, shard: oddNames });
  ok(named.ok && named.jobs.constructor === "pass" && named.jobs.toString === "pass" && named.seconds.constructor === 3, "jobs named constructor or toString pass like any other, with their seconds");
  ok(C.readResult(res({ tree: "2".repeat(40) }), { tree, shard }).why === "tree_mismatch", "a result for another tree is refused");
  ok(C.readResult(Buffer.from("{\"v\":1,"), { tree, shard }).why === "not_json", "a result that doesn't parse is refused");
  ok(C.readResult(Buffer.alloc(C.MAX_RESULT + 1, 32), { tree, shard }).why === "too_large", "a result over 1 MB is refused unread");
  ok(C.readResult(null, { tree, shard }).why === "no_result" && C.readResult(res({ v: 2 }), { tree, shard }).why === "bad_version", "no result, or another version, is refused");
  ok(C.readResult(res({ error: "fetch" }), { tree, shard }).why === "worker_error: fetch", "a worker that didn't reach its jobs says so, and where it stopped");
  ok(C.readResult(res({ error: "a\nlong <text> from the PR" }), { tree, shard }).why === "worker_error: other" && C.readResult(res({ error: { x: 1 } }), { tree, shard }).why === "worker_error: other",
    "... a stop outside worker-run's own list is only \"other\": no text from the worker is kept");
  {
    const W = await import("../ci/pretest/worker-run.mjs");
    ok(JSON.stringify(C.WORKER_ERRORS) === JSON.stringify(W.ERRORS), "the controller's list of worker stops is worker-run's own");
    ok(W.ERRORS.includes("fetch") && W.ERRORS.includes("merge"), "the git fetch and the merge-tree are separate stops (sec2's D1)");
    // (the detail: the last line only, controls and escapes stripped, credential-shaped text redacted, at most 2 KB)
    const tok = "ghp_" + "A".repeat(36), hex = "f".repeat(40);
    const d = W.redact(`first line\n\x1b[31mfatal:\x07 unable to access 'https://user:pw@github.com/x/' token=abc Authorization: Bearer xyz ${tok} ${hex}\x85end\n\n`);
    // (an Authorization header's whole value goes, to the line's end, whatever its scheme: Codex on #6334)
    ok(d === "fatal:  unable to access 'https://[redacted]@github.com/x/' token=[redacted] Authorization: [redacted]",
      `the detail is the last line, stripped and redacted (${d})`);
    // (a compound name hides nothing: api_key=, client_secret=, x_token=, PASSWORD= with a short value (the security review, the sync client review))
    const cd = W.redact("fatal: api_key=sk-short1 client_secret=abc x_token=t1 DB_PASSWORD=pw");
    ok(cd === "fatal: api_key=[redacted] client_secret=[redacted] x_token=[redacted] DB_PASSWORD=[redacted]", `a compound key= name is redacted too (${cd})`);
    ok(Buffer.byteLength(W.redact("é".repeat(5000))) <= W.DETAIL_MAX && W.redact(null) === "" && W.redact({ x: 1 }) === "", "... at most 2 KB, whole characters; nothing for a non-string");
    // (a real worker run whose fetch fails: the stop is "fetch", its detail the redacted last line)
    const dir = mkdtempSync(join(tmpdir(), "pretest-detail-"));
    try {
      spawnSync("git", ["init", "-q", dir]);
      const r = W.run({ repo: join(dir, "no-such-repo"), master: "1".repeat(40), head: "2".repeat(40), tree: "1".repeat(40), jobs: ["x"], dir, env: null }, () => {});
      ok(r.error === "fetch" && typeof r.detail === "string" && r.detail.length > 0 && !/[\x00-\x1f]/.test(r.detail), `a failed fetch stops as "fetch" with a one-line detail (${r.detail})`);
      // (no git on the image's PATH: git can't start, so there's no stderr; still the stop "fetch" with the spawn's
      //  error as its detail, not a TypeError out of run and no result (#5656))
      const envFile = join(dir, "image-env.json");
      writeFileSync(envFile, JSON.stringify({ PATH: "" }));
      let r2, thrown = null;
      try { r2 = W.run({ repo: dir, master: "1".repeat(40), head: "2".repeat(40), tree: "1".repeat(40), jobs: ["x"], dir, env: envFile }, () => {}); } catch (e) { thrown = e; }
      ok(!thrown && r2.error === "fetch" && /ENOENT/.test(r2.detail) && !/[\x00-\x1f]/.test(r2.detail),
        `no git on PATH stops as "fetch" with the spawn's error as its detail (${thrown?.message ?? r2.detail})`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    // (fetched, but no merge: two unrelated roots, so merge-tree refuses: the stop is "merge", not "fetch")
    const src = mkdtempSync(join(tmpdir(), "pretest-merge-src-")), dst = mkdtempSync(join(tmpdir(), "pretest-merge-dst-"));
    try {
      const g = (cwd, ...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
      g(src, "init", "-q"); g(src, "config", "uploadpack.allowAnySHA1InWant", "true");
      writeFileSync(join(src, "a"), "1"); g(src, "add", "a"); g(src, "commit", "-qm", "a");
      const A = g(src, "rev-parse", "HEAD").stdout.trim();
      g(src, "checkout", "-q", "--orphan", "other"); writeFileSync(join(src, "a"), "2"); g(src, "add", "a"); g(src, "commit", "-qm", "b");
      const B = g(src, "rev-parse", "HEAD").stdout.trim();
      g(dst, "init", "-q");
      const r = W.run({ repo: src, master: A, head: B, tree: A, jobs: ["x"], dir: dst, env: null }, () => {});
      ok(r.error === "merge" && typeof r.detail === "string" && r.detail.length > 0, `fetched, then a merge-tree failure stops as "merge" (${r.error}: ${r.detail})`);
    } finally { rmSync(src, { recursive: true, force: true }); rmSync(dst, { recursive: true, force: true }); }
    // (#5655: a failed step's message is redacted in the worker's log too, every line of it, not only in its detail: a
    //  ci-local.py --list-json that writes a secret to stderr, and a fetch whose stderr names one)
    const pl = mkdtempSync(join(tmpdir(), "pretest-redact-log-"));
    try {
      const g = (cwd, ...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
      const src = join(pl, "src"), dst = join(pl, "dst"), wasm = join(pl, "wasm");
      mkdirSync(join(src, "scripts"), { recursive: true }); mkdirSync(wasm);
      writeFileSync(join(wasm, "sagebrush-engine.wasm"), "built");
      writeFileSync(join(src, "scripts", "ci-local.py"), "import sys\nsys.stderr.write('token=first\\npassword=sample\\n')\nsys.exit(1)\n");
      writeFileSync(join(src, ".gitignore"), "wasm/\n");
      g(src, "init", "-q"); g(src, "config", "uploadpack.allowAnySHA1InWant", "true"); g(src, "add", "."); g(src, "commit", "-qm", "a");
      const A = g(src, "rev-parse", "HEAD").stdout.trim(), T = g(src, "rev-parse", "HEAD^{tree}").stdout.trim();
      g(pl, "init", "-q", dst);
      const logged = [];
      const r = W.run({ repo: src, master: A, head: A, tree: T, jobs: ["x"], dir: dst, wasmDir: wasm, env: null }, (s) => logged.push(s));
      ok(r.error === "no_plan" && r.detail === "ci-local.py --list-json failed: password=[redacted]" && logged.some((s) => s.includes("password=[redacted]")) && !logged.some((s) => s.includes("sample")),
        `a failed --list-json's stderr is redacted in the worker's log as in its detail (${r.error}: ${JSON.stringify(logged)})`);
      const lf = [];
      g(pl, "init", "-q", join(pl, "dst2"));
      const f = W.run({ repo: join(pl, "password=sample"), master: "1".repeat(40), head: "2".repeat(40), tree: "1".repeat(40), jobs: ["x"], dir: join(pl, "dst2"), env: null }, (s) => lf.push(s));
      ok(f.error === "fetch" && lf.length === 1 && lf[0].includes("[redacted]") && !lf[0].includes("sample") && lf[0].split("\n").length > 1, `a failed fetch's stderr is logged redacted, every line kept (${JSON.stringify(lf)})`);
      ok(W.redactLines("a token=x\n\n b password=y \n") === "a token=[redacted]\nb password=[redacted]" && W.redactLines(null) === "", "redactLines: every line redacted, empty ones dropped; nothing for a non-string");
      // (Codex on #10209: a line past redactLine's 4 KB keeps its ending in the log: a --list-json stderr line of 4,228
      //  characters with nothing to redact is logged whole, "expected a mapping" included, a KeyError's name before it
      //  too (an exception's name is no key: Codex's final round))
      const long = "KeyError: " + "bad input ".repeat(420) + "expected a mapping";
      writeFileSync(join(src, "scripts", "ci-local.py"), `import sys\nsys.stderr.write(${JSON.stringify(long)} + '\\n')\nsys.exit(1)\n`);
      g(src, "commit", "-qam", "b");
      const B = g(src, "rev-parse", "HEAD").stdout.trim(), TB = g(src, "rev-parse", "HEAD^{tree}").stdout.trim();
      g(pl, "init", "-q", join(pl, "dst3"));
      const ll = [];
      const lr = W.run({ repo: src, master: B, head: B, tree: TB, jobs: ["x"], dir: join(pl, "dst3"), wasmDir: wasm, env: null }, (s) => ll.push(s));
      ok(lr.error === "no_plan" && ll.length === 1 && ll[0] === `ci-local.py --list-json failed: ${long}`, `a long failed --list-json line is logged whole, its ending kept (${lr.error}: ${ll[0]?.length} characters, ...${JSON.stringify(ll[0]?.slice(-30))})`);
      // (... in pieces cut at whitespace, each redacted: a key late in a long line is still redacted; once a piece names a
      //  key the rest of the line (its value may run to the end) is only counted; a piece with no whitespace likewise;
      //  escapes are out before the key is looked for)
      const pad = "bad input ".repeat(500);
      ok(W.redactLines(pad + "password: two words") === pad + "password: [redacted]", "a key: value past the first 4 KB is redacted");
      ok(W.redactLines("password: x " + pad + "y z") === "password: [redacted] [1179 more characters not logged]", `a piece that names a key ends the logged line (${W.redactLines("password: x " + pad + "y z").slice(0, 80)})`);
      ok(W.redactLines("x".repeat(5000) + " tail") === "[redacted] [1166 more characters not logged]", `a piece with no whitespace ends it (${W.redactLines("x".repeat(5000) + " tail")})`);
      ok(W.redactLines("a\x1b[31m b ".repeat(600) + "pass\x1b[0mword=sample") === "a b ".repeat(600).trim() + " password=[redacted]", "escapes go before the pieces are cut and keys looked for");
      ok(W.redactLines(pad.repeat(400) + "end").endsWith(" end"), "a 2 MB line is logged whole");
      // (Codex's final round on #10209: a rule that reaches across a cut ends the logged line there, whatever the cut
      //  splits: PRIVATE | KEY (two words), a key: value, an Authorization header, key = value, an open quoted value)
      const split = "x ".repeat(2027) + "xx PRIVATE KEY synthetic material";
      ok(!W.redactLines(split).includes("synthetic") && /PRIVATE( KEY \[redacted\]| \[\d+ more characters not logged\])$/.test(W.redactLines(split)), `PRIVATE KEY split across pieces stays masked (...${W.redactLines(split).slice(-50)})`);
      for (const [a, b] of [["PRIVATE", "KEY LEAK1"], ["password:", "LEAK1 x"], ["Authorization:", "Bearer LEAK1"], ["token", "= LEAK1"], ["token =", "LEAK1"], ['"password": "a', 'LEAK1"'], ["password", ": LEAK1"], ["Authorization", ": Bearer LEAK1"]]) {
        const l = "y ".repeat((W.LOG_PIECE - a.length - 1) / 2 | 0) + a + " " + b + " " + "z ".repeat(1000);
        const o = W.redactLines(l);
        ok(l.indexOf(" " + b) <= W.LOG_PIECE && l.indexOf(" " + b) > W.LOG_PIECE - 3 && !o.includes("LEAK1") && / more characters not logged\]$/.test(o), `"${a}" | "${b}" across a cut: the rest isn't logged (...${o.slice(-60)})`);
      }
      // (Codex's narrow check on #10209: password : LEAK1, a spaced colon, wherever the cut falls)
      const leaks = [];
      for (let k = 1850; k < 1950; k++) for (const sp of [" : ", " :", "  :  "]) if (W.redactLines("x ".repeat(k) + "password" + sp + "LEAK1 tail").includes("LEAK1")) leaks.push(k);
      ok(leaks.length === 0 && !W.redactLines("p".repeat(31) + " " + "x ".repeat(1899) + "password : LEAK1").includes("LEAK1"), `a spaced colon across a cut stays redacted (${leaks.slice(0, 5)})`);
    } finally { rmSync(pl, { recursive: true, force: true }); }
  }
  // (the controller redacts again, and keeps a worker's detail out of the posted line and the log: runs.jsonl only)
  {
    const raw = res({ error: "merge", detail: "merge-tree failed: https://u:p@h/ " + "Z".repeat(50) });
    const rr = C.readResult(raw, { tree, shard });
    ok(rr.why === "worker_error: merge" && rr.workerDetail === "merge-tree failed: https://[redacted]@h/ [redacted]", `the controller keeps the stop and a re-redacted detail (${rr.workerDetail})`);
  }
  // (the controller decided the merge is clean; a worker's "conflict" is an error, not the PR's outcome)
  ok(C.readResult(res({ error: "conflict" }), { tree, shard }).why === "worker_error: conflict", "a worker's own conflict against the controller's clean merge is an error, not a conflict");
  // (a row with no boolean ok is a failure, never a pass)
  const odd = C.readResult(res({ jobs: [{ name: "a", ok: "yes", seconds: 1 }, { name: "b", seconds: 1 }, { name: "c", ok: true, seconds: 1 }] }), { tree, shard });
  ok(odd.jobs.a === "fail" && odd.jobs.b === "fail" && odd.jobs.c === "pass", "a report row whose ok isn't true is a failure");
  ok(C.readResult(res({ failed: true, jobs: [{ name: "a", ok: true }, { name: "b", ok: true }, { name: "c", ok: true }] }), { tree, shard }).runFailed === true && good.runFailed === false && C.readResult(res({ failed: undefined }), { tree, shard }).runFailed === true,
    "the run's own failure is read (failed must be exactly false for none)");
}

// ---- the fake vm.mjs: the real one's signatures, scripted per call
function fakeVm(script = {}) {
  const calls = [];
  let n = 0;
  const live = new Set();
  return {
    calls, live,
    async create({ run, shard }) {
      calls.push(["create", run, shard]);
      if (script.create) await script.create({ run, shard });
      const name = `pretest-w-${run}-${shard}`;
      live.add(name);
      n++;
      return { name, ready: Promise.resolve() };
    },
    async check(name) {
      calls.push(["check", name]);
      return script.check ? script.check(name) : true;
    },
    async exec(name, argv, opts) {
      calls.push(["exec", name, argv, opts]);
      return script.exec ? script.exec(name, argv, opts, n) : { code: 0 };
    },
    async fetch(name, path, max) {
      calls.push(["fetch", name, path, max]);
      return script.fetch ? script.fetch(name, path, max) : null;
    },
    async destroy(name) {
      calls.push(["destroy", name]);
      live.delete(name);
    },
  };
}
const vmError = (code) => Object.assign(new Error(`${code}: x`), { code });
const M = "a".repeat(40), H = "b".repeat(40), T = "c".repeat(40);
const shard = { jobs: ["x", "y"], runs: { x: 1, y: 1 }, minutes: 30, weight: 30 };
const greenResult = Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: false, jobs: [{ name: "x", ok: true, seconds: 60 }, { name: "y", ok: true, seconds: 30 }] }));
const base = { run: "7-r", index: 0, shard, repo: C.REPO, master: M, head: H, tree: T, long: false };

{
  const vm = fakeVm({ fetch: () => greenResult });
  const r = await C.runShard(vm, base);
  const execs = vm.calls.filter((c) => c[0] === "exec");
  const order = vm.calls.map((c) => c[0]).join(",");
  ok(r.final.outcome === "green" && r.attempts.length === 1 && r.final.jobs.x === "pass", "a green shard: one attempt, its jobs pass");
  ok(order === "create,check,exec,fetch,destroy", `the rules check runs first, before any PR code (${order})`);
  ok(JSON.stringify(execs[0][2]) === JSON.stringify(["--repo", C.REPO, "--master", M, "--head", H, "--tree", T, "--jobs", "x,y", "--out", C.RESULT]),
    "the worker's arguments only (vm.mjs's forced command adds the sudo), with the controller's own shas, tree and jobs");
  ok(execs[0][3].timeoutMs === (30 + 20) * 60_000, "the worker's time limit is the shard's job timeouts plus 20 minutes");
  ok(vm.calls.find((c) => c[0] === "fetch")[2] === "result.json" && vm.calls.find((c) => c[0] === "fetch")[3] === C.MAX_RESULT, "the result is fetched by its bare name, capped at 1 MB");
  // (vm.mjs's limit: each word at most 200 characters, at most 64 words)
  const many = Array.from({ length: 40 }, (_, i) => `a-rather-long-job-name-${i}`);
  const argv = C.workerArgv({ repo: C.REPO, master: M, head: H, tree: T, jobs: many, long: true });
  const lists = argv.filter((w, i) => argv[i - 1] === "--jobs");
  ok(argv.every((w) => /^[A-Za-z0-9._:\/=,@+-]{1,200}$/.test(w)) && argv.length <= 64 && lists.join(",") === many.join(",") && lists.length > 1 && argv.at(-1) === "--long",
    `a long job list is split across repeated --jobs, each word within vm.mjs's form (${lists.length} lists)`);
  ok(vm.calls.some((c) => c[0] === "create" && c[1] === "7-r" && c[2] === "0") && vm.live.size === 0, "the VM is created for its run and shard, and destroyed after");
}
{
  // preempted once: retried on a fresh VM, and the retry's result counts
  let k = 0;
  const vm = fakeVm({ exec: () => (k++ === 0 ? { code: null, preempted: true } : { code: 0 }), fetch: () => greenResult });
  const r = await C.runShard(vm, base);
  const creates = vm.calls.filter((c) => c[0] === "create").map((c) => c[2]);
  ok(r.attempts.length === 2 && r.attempts[0].outcome === "infra" && r.attempts[0].why === "preempted" && r.final.outcome === "green" && creates.join() === "0,0r" && vm.live.size === 0,
    "a preempted shard is retried once on a fresh VM, and both VMs are destroyed");
}
{
  // (F4: a run past its timeout on a live VM is the PR's hang: red and final, its jobs missing, no second VM)
  const vm = fakeVm({ exec: () => ({ code: null, timedOut: true }) });
  const r = await C.runShard(vm, base);
  ok(r.attempts.length === 1 && r.final.outcome === "red" && r.final.why === "timeout" && Object.values(r.final.jobs).length > 0 && Object.values(r.final.jobs).every((s) => s === "missing")
    && vm.calls.filter((c) => c[0] === "create").length === 1 && vm.live.size === 0, "a timeout on a live VM is red and final: never retried on a second VM");
}
{
  const vm = fakeVm({ exec: () => ({ code: null, timedOut: false, infra: true }) });
  const r = await C.runShard(vm, base);
  ok(r.attempts.length === 2 && r.final.outcome === "infra" && vm.live.size === 0, "an infrastructure failure twice is infra, never red, and not retried a third time");
}
{
  for (const [what, v] of [["false (failed or timed out)", false], ["anything but true", "yes"]]) {
    const vm = fakeVm({ check: () => v });
    const r = await C.runShard(vm, base);
    ok(r.final.outcome === "infra" && r.attempts.length === 2 && r.attempts.every((a) => a.why === "check_rules") && !vm.calls.some((c) => c[0] === "exec") && vm.live.size === 0,
      `a VM whose rules check is ${what} runs no PR code, is destroyed, and is retried once on a fresh VM`);
  }
  {
    // (ci-local's own failure, its cleanup or the engine's restore, with every job passed: never green)
    const vm = fakeVm({ fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [{ name: "x", ok: true, seconds: 1 }, { name: "y", ok: true, seconds: 1 }] })) });
    const r = await C.runShard(vm, base);
    ok(r.final.outcome === "infra" && r.final.why === "runner_failed" && r.attempts.length === 2, "a run that failed with every job passed is infra (retried once), never green");
  }
}
{
  // no capacity, or a quota: waited out with backoff, not a failure, and the retry isn't used up
  const slept = [];
  const sleep = async (ms) => { slept.push(ms / 60_000); };
  let k = 0;
  const vm = fakeVm({ create: () => { if (k++ < 3) throw vmError("capacity"); }, fetch: () => greenResult });
  const r = await C.runShard(vm, base, Date.now, sleep);
  ok(r.final.outcome === "green" && slept.join() === "1,2,4" && r.attempts.filter((a) => a.outcome === "capacity").length === 3 && vm.calls.filter((c) => c[0] === "create").every((c) => c[2] === "0"),
    "no capacity (workers, budget, quota or spot) is waited out with backoff (1, 2, 4 min), then the shard runs, its retry unused");
  const slept2 = [];
  const never = fakeVm({ create: () => { throw vmError("capacity"); } });
  const r2 = await C.runShard(never, base, Date.now, async (ms) => { slept2.push(ms); });
  ok(r2.final.outcome === "capacity" && slept2.length === C.BACKOFF_MIN.length && !never.calls.some((c) => c[0] === "destroy"), "capacity that never comes ends as capacity (infra for the PR) after the backoff, with no VM to destroy");
}
{
  // a refusal of rights: not retried, not waited out
  const slept = [];
  const vm = fakeVm({ create: () => { throw vmError("rights"); } });
  const r = await C.runShard(vm, base, Date.now, async (ms) => { slept.push(ms); });
  ok(r.final.outcome === "rights" && r.attempts.length === 1 && slept.length === 0, "a refusal of rights is neither retried nor waited out");
  const m = fakeVm({ create: () => { throw vmError("mismatch"); } });
  const r2 = await C.runShard(m, base);
  ok(r2.final.outcome === "infra" && r2.attempts.length === 2 && r2.attempts[0].why === "mismatch", "a VM that wasn't as asked (vm.mjs deleted it) is infra, retried once");
}
{
  // (a planned job the worker didn't report is red, never green)
  const vm = fakeVm({ fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: false, jobs: [{ name: "x", ok: true, seconds: 1 }] })) });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "red" && r.final.jobs.x === "pass" && r.final.jobs.y === "missing", "a planned job missing from the report makes the shard red");
}
{
  const vm = fakeVm({ fetch: () => greenResult });
  vm.destroy = async () => { throw new Error("gone wrong"); };
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "green" && r.final.destroy_failed === "pretest-w-7-r-0", "a VM that couldn't be destroyed is recorded by name, never ignored");
}
{
  const vm = fakeVm({ fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [{ name: "x", ok: true, seconds: 1 }, { name: "y", ok: false, seconds: 1 }] })) });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "red" && r.attempts.length === 1 && r.final.jobs.y === "fail", "a failing job is red, and red isn't retried");
}
{
  const vm = fakeVm({ fetch: () => Buffer.from("not json") });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "infra" && r.attempts.length === 2, "an unreadable result is infra, never red (a worker can't make itself red or green by garbling it)");
}
{
  const vm = fakeVm({ exec: () => { throw new Error("boom"); } });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "infra" && vm.live.size === 0, "an exception mid-run still destroys the VM");
}
{
  let t = 0;
  const now = () => (t += 60_000);
  const vm = fakeVm({ fetch: (name) => (name.endsWith("-1") ? Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [{ name: "z", ok: false, seconds: 3 }] })) : greenResult) });
  const line = await C.measurePr(vm, { pr: 7, master: M, head: H, tree: T, shards: [shard, { jobs: ["z"], runs: { z: 1 }, minutes: 10, weight: 10 }], repo: C.REPO, long: false, run: "7-r" }, now);
  ok(line.outcome === "red" && line.jobs.x === "pass" && line.jobs.z === "fail" && line.shards.length === 2 && line.vm_minutes > 0 && line.wall_seconds > 0 && line.master === M && line.head === H && line.tree === T,
    "a PR's line: the shards' jobs together, red if any is, with its wall time, VM-minutes and the controller's own shas");
}

const G0 = await import("../ci/pretest/github.mjs");
// ---- a shard's measured minutes against its planned weight (#6275): a job grown past durations.json's median, which the
//  review-time guards can't see, is flagged by the run itself
{
  let t = 0;
  const now = () => t;
  const took = (min) => fakeVm({ exec: () => { t += min * 60_000; return { code: 0 }; }, fetch: () => greenResult });
  const at = async (vm, shards) => { t = 0; return C.measurePr(vm, { pr: 7, master: M, head: H, tree: T, shards, repo: C.REPO, long: false, run: "7-r" }, now); };
  // (weight 30: 30 * 1.25 + 10 = 47.5 minutes is the most a shard may run before it's over its plan)
  const fine = await at(took(45), [shard]);
  ok(fine.outcome === "green" && fine.shards[0].weight === 30 && fine.shards[0].minutes === 45 && !("over_weight" in fine),
    `a shard within its plan: its weight and minutes on the line, nothing flagged (${JSON.stringify(fine.shards[0])})`);
  const slow = await at(took(60), [shard]);
  ok(slow.outcome === "green" && JSON.stringify(slow.over_weight) === JSON.stringify([{ shard: 0, weight: 30, minutes: 60 }]),
    `a green shard that ran 60 min against a weight of 30 is over its plan (${JSON.stringify(slow.over_weight)})`);
  const said = C.overLines(slow, "PR 7");
  ok(said.length === 1 && said[0] === "PR 7: shard 0 ran 60 min, over its planned weight of 30 GitHub-min (durations.json may be out of date): x y", `... and the log says so (${said[0]})`);
  // (the repro: the checks job grown by 75 minutes, its median unchanged)
  const grown = await at(fakeVm({ exec: () => { t += (30 + 75) * 60_000; return { code: 0 }; }, fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [{ name: "x", ok: false, seconds: 1 }, { name: "y", ok: true, seconds: 1 }] })) }), [shard]);
  ok(grown.outcome === "red" && grown.over_weight?.[0]?.minutes === 105, "a red shard that ran its jobs is measured too");
  // (an attempt that didn't run the shard's jobs (infra) isn't measured; the other shard keeps its own index)
  const mixed = await at(fakeVm({ create: ({ shard: s }) => { if (String(s).startsWith("0")) throw vmError("boom"); }, exec: () => { t += 90 * 60_000; return { code: 0 }; }, fetch: () => greenResult }), [{ ...shard, weight: 12.5 }, shard]);
  ok(mixed.outcome === "infra" && !("minutes" in mixed.shards[0]) && mixed.shards[0].weight === 12.5 && JSON.stringify(mixed.over_weight) === JSON.stringify([{ shard: 1, weight: 30, minutes: 90 }]),
    `an infra shard has no minutes; the over-plan shard is named by its own index (${JSON.stringify(mixed.over_weight)})`);
  const timedOut = await at(fakeVm({ exec: () => { t += 50 * 60_000; return { code: null, timedOut: true }; } }), [{ ...shard, weight: 5 }]);
  ok(timedOut.outcome === "red" && timedOut.over_weight?.[0]?.minutes === 50, "a shard that hit its own timeout far past its weight is over its plan");
  ok(C.overWeight(0, 10) === false && C.overWeight(0, 10.1) === true && C.overWeight(30, 47.5) === false && C.overWeight(30, 47.6) === true && C.overWeight(undefined, 99) === false && C.overWeight(30, null) === false,
    "the bound: weight * 1.25 + 10 minutes, and nothing without both numbers");
  // (Codex on #11097 #1: the bound is checked on the unrounded minutes, never on the line's one-decimal rounding)
  const tookS = (sec) => fakeVm({ exec: () => { t += sec * 1000; return { code: 0 }; }, fetch: () => greenResult });
  const past = await at(tookS(2851), [shard]);
  ok(JSON.stringify(past.over_weight) === JSON.stringify([{ shard: 0, weight: 30, minutes: 47.5 }]), `2851 s against weight 30 is one second past 47.5 min: over, though the line rounds it to 47.5 (${JSON.stringify(past.over_weight)})`);
  const edge = await at(tookS(4845), [{ ...shard, weight: 56.6 }]);
  ok(edge.shards[0].minutes === 80.8 && !("over_weight" in edge), `4845 s against weight 56.6 is exactly the bound, 80.75 min: not over, though the line rounds it to 80.8 (${JSON.stringify(edge.over_weight)})`);
  // (Codex on #11097 #2: a red whose jobs are all missing (its setup or engine build failed, no planned job ran) isn't measured)
  const setup = await at(fakeVm({ exec: () => { t += 40 * 60_000; return { code: 1 }; }, fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [] })) }), [{ ...shard, weight: 17.1 }]);
  ok(setup.outcome === "red" && Object.values(setup.jobs).every((x) => x === "missing") && !("minutes" in setup.shards[0]) && !("over_weight" in setup) && !G0.checkText(setup).summary.includes("over plan"),
    `a red shard with no planned job run (failed setup, 40 min against weight 17.1): no minutes, nothing flagged (${JSON.stringify(setup.shards[0])})`);
  // (Codex on #11097 round 2: units passed only as beyond M's matrix, or dropped by M (absent), never ran: not measured,
  //  red or green)
  const gone = { jobs: ["m.1", "removed"], runs: { "m.1": 1, removed: 1 }, minutes: 10, weight: 2.2 };
  const notRun = (extra) => fakeVm({ exec: () => { t += 20 * 60_000; return { code: 1 }; }, fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [], beyond: ["m.1"], ...extra })) });
  const shrunk = await at(notRun({ absent: ["removed"] }), [gone]);
  ok(shrunk.outcome === "red" && shrunk.jobs["m.1"] === "pass" && shrunk.jobs.removed === "missing" && !("minutes" in shrunk.shards[0]) && !("over_weight" in shrunk) && !G0.checkText(shrunk).summary.includes("over plan"),
    `a red shard whose units are beyond M's matrix or dropped by it, none run (20 min against weight 2.2): no minutes, nothing flagged (${JSON.stringify(shrunk.over_weight)})`);
  const allBeyond = await at(fakeVm({ exec: () => { t += 20 * 60_000; return { code: 0 }; }, fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: false, jobs: [], beyond: ["m.1"] })) }), [{ ...gone, jobs: ["m.1"], runs: { "m.1": 1 } }]);
  ok(allBeyond.outcome === "green" && !("minutes" in allBeyond.shards[0]) && !("over_weight" in allBeyond), `... and a green shard whose only unit is beyond M's matrix, nothing run, isn't measured either (${JSON.stringify(allBeyond.over_weight)})`);
  const G = await import("../ci/pretest/github.mjs");
  const sum = G.checkText(slow).summary;
  ok(sum.includes("- over plan: shard 0 60 min vs weight 30 GitHub-min (durations.json may be out of date)") && !G.checkText(fine).summary.includes("over plan"), `the check's summary names a shard over its plan, and only then`);
  ok(!G.checkText({ ...slow, over_weight: [{ shard: "<b>", weight: 1, minutes: 99 }, { shard: 1, weight: "x", minutes: 2 }] }).summary.includes("over plan"), "... from the controller's numbers only");
}

// ---- the run's budget (RUN_BUDGET_MIN): the service's limit, not the PR's: infra, never red, and the VM destroyed
{
  ok(C.RUN_BUDGET_MIN === 120, "the run's budget is 120 minutes");
  let t = 0;
  const now = () => t;
  // (a shard whose own limit (its job timeouts + 20) is past the run's budget: the exec gets what's left, and its timeout is the budget's)
  const big = { jobs: ["x", "y"], runs: { x: 1, y: 1 }, minutes: 200, weight: 200 };
  const vm = fakeVm({ exec: () => { t += 90 * 60_000; return { code: null, timedOut: true }; } });
  t = 30 * 60_000;
  const r = await C.runShard(vm, { ...base, shard: big, deadline: 120 * 60_000 }, now);
  const ex = vm.calls.filter((c) => c[0] === "exec");
  ok(ex.length === 1 && ex[0][3].timeoutMs === 90 * 60_000, `the exec's limit is what's left of the run's budget when that's sooner (${ex[0]?.[3]?.timeoutMs})`);
  ok(r.final.outcome === "infra" && r.final.why === "run_budget" && r.attempts.length === 1 && vm.live.size === 0 && vm.calls.filter((c) => c[0] === "create").length === 1,
    "... a timeout then is infra (run_budget), never red, not retried on a second VM, and its VM destroyed");
  // (the shard's own limit sooner than the budget: its timeout is still the PR's, red)
  t = 0;
  const vm2 = fakeVm({ exec: () => ({ code: null, timedOut: true }) });
  const r2 = await C.runShard(vm2, { ...base, deadline: 120 * 60_000 }, now);
  ok(r2.final.outcome === "red" && r2.final.why === "timeout" && vm2.calls.find((c) => c[0] === "exec")[3].timeoutMs === 50 * 60_000, "a shard's own limit inside the budget: its timeout is red, as before");
  // (an infra failure at the budget's end isn't retried; nothing starts past it)
  t = 0;
  const vm3 = fakeVm({ check: () => { t = 121 * 60_000; return false; } });
  const r3 = await C.runShard(vm3, { ...base, deadline: 120 * 60_000 }, now);
  // (the rules check that answers only past the budget is the budget's now: the attempt ends run_budget, none follows)
  ok(r3.final.why === "run_budget" && vm3.calls.filter((c) => c[0] === "create").length === 1,
    "an attempt that failed past the budget isn't retried: no second VM");
  // (capacity's backoff stops at the budget)
  t = 0;
  const slept = [];
  const never = fakeVm({ create: () => { throw vmError("capacity"); } });
  const r4 = await C.runShard(never, { ...base, deadline: 10 * 60_000 }, now, async (ms) => { slept.push(ms / 60_000); t += ms; });
  ok(slept.join() === "1,2,4,3" && r4.final.why === "run_budget" && never.calls.filter((c) => c[0] === "create").length === 4, `waiting out capacity stops at the budget (${slept.join()})`);
  // (left nothing by the time the VM is ready: no exec)
  t = 0;
  const vm5 = fakeVm({ check: () => { t = 120 * 60_000; return true; } });
  const r5 = await C.runShard(vm5, { ...base, deadline: 120 * 60_000 }, now);
  ok(r5.final.why === "run_budget" && !vm5.calls.some((c) => c[0] === "exec") && vm5.live.size === 0, "no time left when the VM is ready: nothing runs, the VM destroyed");
  // (the PR's line: infra, saying so, with the budget)
  t = 0;
  const vm6 = fakeVm({ exec: (name) => { if (name.endsWith("-1")) { t += 125 * 60_000; return { code: null, timedOut: true }; } return { code: 0 }; }, fetch: () => greenResult });
  const line = await C.measurePr(vm6, { pr: 7, master: M, head: H, tree: T, shards: [shard, big], repo: C.REPO, long: false, run: "7-r" }, now);
  ok(line.outcome === "infra" && line.why === "run_budget" && line.budget_minutes === 120 && line.shards[1].attempts[0].why === "run_budget" && vm6.live.size === 0,
    "a run its budget stopped is infra on its line, with why run_budget and the budget, every VM destroyed");
  const ok7 = await C.measurePr(fakeVm({ fetch: () => greenResult }), { pr: 7, master: M, head: H, tree: T, shards: [shard], repo: C.REPO, long: false, run: "7-r" }, () => 0);
  ok(ok7.outcome === "green" && !("why" in ok7) && !("budget_minutes" in ok7), "... and a run within it says nothing of the budget");
}

// ---- Codex round 1 on #6070: every phase stops at the run's budget, which counts from the run's start
{
  let t = 0;
  const now = () => t;
  const D = 120 * 60_000;
  // (#3: a VM ready only past the budget runs nothing, not even its check; it's destroyed)
  const v1 = fakeVm({ create: () => { t = D + 120_000; } });
  t = 0;
  const r1 = await C.runShard(v1, { ...base, deadline: D }, now);
  ok(r1.final.why === "run_budget" && !v1.calls.some((c) => c[0] === "check") && v1.live.size === 0, "a VM ready only past the budget: no check, no run, infra run_budget, destroyed");
  // (#3: a result whose fetch finishes past the budget isn't believed)
  t = 0;
  const v2 = fakeVm({ exec: () => { t = D - 1000; return { code: 0 }; }, fetch: () => { t = D + 59_000; return greenResult; } });
  const r2 = await C.runShard(v2, { ...base, deadline: D }, now);
  ok(r2.final.outcome === "infra" && r2.final.why === "run_budget", `a result fetched only past the budget isn't believed: infra run_budget, never green (${r2.final.outcome})`);
  // (#3: no VM is asked for past the budget: a refusal that came back late gets no second insert)
  t = 0;
  let creates = 0;
  const v3 = fakeVm({ create: () => { creates++; t = D + 5000; throw vmError("mismatch"); } });
  const r3 = await C.runShard(v3, { ...base, deadline: D }, now);
  ok(creates === 1 && r3.final.why === "run_budget", `an insert refused past the budget isn't followed by another (${creates} inserts)`);
  // (#4: a shard limit that falls exactly at the budget's end is the budget's: infra, with the budget on the line)
  t = 20 * 60_000;
  const s80 = { ...shard, minutes: 80 };
  const v4 = fakeVm({ exec: (n, a, o) => { t += o.timeoutMs; return { code: null, timedOut: true }; } });
  const r4 = await C.runShard(v4, { ...base, shard: s80, deadline: D }, now);
  ok(r4.final.outcome === "infra" && r4.final.why === "run_budget", `a timeout exactly at the budget's end is infra run_budget, not red (${r4.final.outcome} ${r4.final.why})`);
  // (#1: the budget counts from the run's start (the service's busy-since), not the shards': 4 minutes of preflight and plan
  //  come out of the same 120)
  t = 4 * 60_000;
  const v5 = fakeVm({ exec: (n, a, o) => ({ code: 0, seen: o.timeoutMs }), fetch: () => greenResult });
  const big5 = { jobs: ["x", "y"], runs: { x: 1, y: 1 }, minutes: 200, weight: 200 };
  await C.measurePr(v5, { pr: 7, master: M, head: H, tree: T, shards: [big5], repo: C.REPO, long: false, run: "7-r", started: 0 }, now);
  const ex5 = v5.calls.find((c) => c[0] === "exec");
  ok(ex5[3].timeoutMs === 116 * 60_000, `with the run started 4 minutes before its shards, the exec gets 116 minutes, so the budget ends where the deploy counts from (${ex5[3].timeoutMs / 60_000})`);
  t = 4 * 60_000;
  const v6 = fakeVm({ fetch: () => greenResult });
  await C.measurePr(v6, { pr: 7, master: M, head: H, tree: T, shards: [big5], repo: C.REPO, long: false, run: "7-r", started: 10 * 60_000 }, now);
  ok(v6.calls.find((c) => c[0] === "exec")[3].timeoutMs === 120 * 60_000, "a start in the future isn't believed: the budget counts from the shards' start");
  ok(/started: a\.runStarted/.test(readFileSync(join(root, "ci", "pretest", "controller.mjs"), "utf8")) && /started: a\.runStarted/.test(readFileSync(join(root, "ci", "pretest", "train.mjs"), "utf8")),
    "both a PR's and a train's measurement pass the run's start to the budget");
}

// ---- #6070's fix-forward (the coordinator's ruling on its final Codex round): cleanup at the deadline, no insert past it,
// a budget on a clock that doesn't step, and a listing that can't be read is never "no VMs"
{
  let t = 0;
  const now = () => t;
  const D = 120 * 60_000;
  const never = new Promise(() => {});
  // (a VM that never gets ready: the wait ends at the budget, and the VM is cleaned up then)
  const slept = [];
  const v1 = fakeVm({});
  v1.create = async ({ run, shard }) => { v1.calls.push(["create", run, shard]); v1.live.add(`pretest-w-${run}-${shard}`); return { name: `pretest-w-${run}-${shard}`, ready: never }; };
  t = D - 1000;
  const r1 = await Promise.race([C.runShard(v1, { ...base, deadline: D }, now, async (ms) => { slept.push(ms); t += ms; }), new Promise((r) => setTimeout(() => r({ final: { why: "hung" } }), 5000))]);
  ok(r1.final.why === "run_budget" && slept[0] === 1000 && !v1.calls.some((c) => c[0] === "check") && v1.live.size === 0, `a readiness still pending at the budget's end: waited 1000 ms (the budget left), then infra run_budget and the VM destroyed (${slept})`);
  // (a fetch that never answers: the same)
  t = 0;
  // (the test's sleep moves the clock only once the fetch is under way, so the earlier readiness wait stays at its time)
  let fetching = false;
  const v2 = fakeVm({ exec: () => { t = D - 500; return { code: 0 }; }, fetch: () => { fetching = true; return never; } });
  const r2 = await Promise.race([C.runShard(v2, { ...base, deadline: D }, now, async (ms) => { if (fetching) t += ms; }), new Promise((r) => setTimeout(() => r({ final: { why: "hung" } }), 5000))]);
  ok(r2.final.why === "run_budget" && v2.live.size === 0, "a fetch still pending at the budget's end: infra run_budget, the VM destroyed then");
  // (untilDeadline on the real timer: p's value when it's first, and the timer cleared)
  ok((await C.untilDeadline(Promise.resolve(7), Date.now() + 60_000, Date.now)) === 7, "untilDeadline: a value that comes first is returned");
  ok((await C.untilDeadline(never, Date.now() + 30, Date.now)) === C.LATE, "untilDeadline: past the deadline, LATE");
  ok((await C.untilDeadline(never, Date.now() - 1, Date.now)) === C.LATE, "untilDeadline: a deadline already past is LATE at once");
  ok((await C.untilDeadline(Promise.resolve(3), Infinity, Date.now)) === 3, "untilDeadline: no deadline, no wait");
  // (the steady clock: a wall clock stepped back 10 minutes doesn't move it)
  let wall = 1_000_000, mono = 0;
  const st = C.steadyClock(() => wall, () => mono);
  mono += 60 * 60_000; wall += 60 * 60_000 - 10 * 60_000;
  ok(st() === 1_000_000 + 60 * 60_000, `the budget's clock follows the monotonic clock, not a wall clock stepped back (${st() - 1_000_000})`);
  ok(/C\.steadyNow/.test(readFileSync(join(root, "ci", "pretest", "service.mjs"), "utf8")), "the service measures on the steady clock");
  let seenNow = 1;
  C.makeVm({ pretestVm: (o) => { seenNow = o.now; return {}; } }, { ledger: "/x/l.jsonl" });
  ok(seenNow === undefined, "the VM layer keeps the wall clock (the ledger's day and spend); its deadline check is the caller's expired(), on the budget's clock (Codex on #6305)");
  {
    // (Codex on #6305: a fractional time left is passed to the worker as whole milliseconds)
    let tf = 0;
    const vF = fakeVm({ check: () => { tf = 120 * 60_000 - 700.25; return true; }, fetch: () => greenResult });
    await C.runShard(vF, { ...base, shard: { ...shard, minutes: 200 }, deadline: 120 * 60_000 }, () => tf);
    const exF = vF.calls.find((c) => c[0] === "exec");
    ok(exF && Number.isInteger(exF[3].timeoutMs) && exF[3].timeoutMs === 700, `a fractional budget left is passed as whole milliseconds (${exF?.[3]?.timeoutMs})`);
    // (Codex backlog on #6305: a rules check still pending at the budget's end: cleanup then)
    let tc = 120 * 60_000 - 1000;
    // (the test's sleep moves the clock only once the check is under way, so the readiness wait before it isn't what ends it)
    let checking = false;
    const vC = fakeVm({ check: () => { checking = true; return new Promise(() => {}); } });
    const rC = await Promise.race([C.runShard(vC, { ...base, deadline: 120 * 60_000 }, () => tc, async (ms) => { if (checking) tc += ms; }), new Promise((r) => setTimeout(() => r({ final: { why: "hung" } }), 5000))]);
    ok(rC.attempts?.[0]?.why === "run_budget" && rC.final.why === "run_budget" && vC.live.size === 0, `a rules check still pending at the budget's end: that attempt is infra run_budget (not check_rules), the VM destroyed then (${rC.attempts?.[0]?.why})`);
  }
  ok(/budgetNow: a\.budgetNow/.test(readFileSync(join(root, "ci", "pretest", "train.mjs"), "utf8")), "a train's budget runs on the budget clock too");
  ok(Number.isInteger(C.steadyNow()) && Number.isInteger(C.steadyClock(() => 1000, () => 0.75)()), "the budget's clock is whole milliseconds (Codex on #6305: fractional times broke run ids and timeouts)");
  // (Codex on #6305: the budget on budgetNow, run ids and times on the wall clock: a wall clock stepped forward before the
  //  run neither shortens the budget nor changes the run id's form)
  {
    let wall = 1_796_700_000_000, steady = 5_000_000;
    const vS = fakeVm({ fetch: () => greenResult });
    const bigS = { jobs: ["x", "y"], runs: { x: 1, y: 1 }, minutes: 200, weight: 200 };
    await C.measurePr(vS, { pr: 7, master: M, head: H, tree: T, shards: [bigS], repo: C.REPO, long: false, run: "7-r", started: wall - 4 * 60_000, budgetNow: () => steady }, () => wall);
    ok(vS.calls.find((c) => c[0] === "exec")[3].timeoutMs === 116 * 60_000, "the budget's origin carries over to the budget clock: 4 wall minutes spent leave 116");
    // (Codex on #6305, final round: 12 minutes of preflight, the wall clock stepped back 10 minutes before the shards:
    //  with the start read on the budget's clock, the worker gets 108 minutes, as the deadline is 120 from the start)
    {
      const vB = fakeVm({ fetch: () => greenResult });
      const w0 = 1_796_700_000_000;
      await C.measurePr(vB, { pr: 7, master: M, head: H, tree: T, shards: [bigS], repo: C.REPO, long: false, run: "7-s", started: w0, budgetNow: () => 5_000_000 + 12 * 60_000, budgetStart: 5_000_000 }, () => w0 + 2 * 60_000);
      ok(vB.calls.find((c) => c[0] === "exec")[3].timeoutMs === 108 * 60_000, `a wall-clock step during preflight doesn't move the deadline: 108 minutes left after 12 (${vB.calls.find((c) => c[0] === "exec")[3].timeoutMs / 60_000})`);
      ok(/budgetStart: a\.budgetStart/.test(readFileSync(join(root, "ci", "pretest", "controller.mjs"), "utf8")) && /budgetStart: a\.budgetStart/.test(readFileSync(join(root, "ci", "pretest", "train.mjs"), "utf8")), "... the start on the budget's clock passed on by main and the train path");
    }
    ok(/budgetNow: C\.steadyNow/.test(readFileSync(join(root, "ci", "pretest", "service.mjs"), "utf8")) && /console\.log, Date\.now,/.test(readFileSync(join(root, "ci", "pretest", "service.mjs"), "utf8")), "the service: wall clock for main (run ids, busy-since), steady clock only for the budget");
  }
}

// ---- node-tests' wider tail (the security review, Dec 8): 200 lines / 8 KB for node-tests units only, chosen by the plan's unit
{
  const W = await import("../ci/pretest/worker-run.mjs");
  const many = Array.from({ length: 300 }, (_, i) => `line ${i} ` + "x".repeat(30));
  const wide = W.boundTail(many, "node-tests.1"), narrow = W.boundTail(many, "web-sync.0"), none = W.boundTail(many);
  ok(wide.length > 40 && wide.length <= 200 && Buffer.byteLength(wide.join("\n")) <= 8192 && wide.at(-1).startsWith("line 299"), `node-tests.1: up to 200 lines and 8 KB, the newest kept (${wide.length} lines)`);
  ok(narrow.length <= 40 && Buffer.byteLength(narrow.join("\n")) <= 2048 && none.length === narrow.length, `any other unit, or none: 40 lines and 2 KB as before (${narrow.length})`);
  ok(JSON.stringify([W.tailBounds("node-tests"), W.tailBounds("node-tests.3+"), W.tailBounds("node-tests-x"), W.tailBounds("xnode-tests.1"), W.tailBounds("node-tests.1;rm")].map((b) => b.lines)) === "[200,200,40,40,40]",
    "the wide bound only for node-tests and its combination units, nothing that merely contains the name");
  // (the worker: the unit comes from the plan's units (unitOf), not from the output's own job name)
  const acc = W.addTails({}, [{ name: "node-tests", index: 0, lines: many }, { name: "web-sync", index: 0, lines: many }], ["node-tests.0", "web-sync.0"]);
  ok(acc["node-tests.0"].length > 40 && acc["web-sync.0"].length <= 40 && Buffer.byteLength(Object.values(acc).flat().join("\n")) <= 16384, `addTails: node-tests.0 wide, web-sync.0 narrow, within the 16 KB total (${acc["node-tests.0"].length}, ${acc["web-sync.0"].length})`);
  const evil = W.addTails({}, [{ name: "node-tests", index: 0, lines: many }], ["web-sync.0"]);
  ok(Object.keys(evil).length === 0, "a job run named node-tests that isn't a unit of the plan gets no tail, wide or narrow");
  // (the controller: by the plan's unit; a non-node-tests unit sending more than 2 KB is still dropped)
  const sh = { jobs: ["node-tests.1", "web-sync.0"], runs: { "node-tests.1": 1, "web-sync.0": 1 } };
  const big = Array.from({ length: 150 }, (_, i) => `l${i} ` + "y".repeat(40));
  const okWide = C.readTails({ "node-tests.1": big }, sh);
  ok(okWide != null && okWide["node-tests.1"].length > 40, `readTails: node-tests.1 with 150 lines (about 6.6 KB) is kept (${okWide?.["node-tests.1"]?.length})`);
  ok(C.readTails({ "web-sync.0": Array.from({ length: 40 }, (_, i) => `l${i} ` + "y".repeat(60)) }, sh) === null, "readTails: web-sync.0 sending more than 2 KB (40 lines, about 2.6 KB) is dropped, as before");
  ok(C.readTails({ "node-tests.1": Array.from({ length: 201 }, () => "z") }, sh) === null && C.readTails({ "node-tests.1": ["w".repeat(8200)] }, sh) === null, "readTails: node-tests.1 over 200 lines or 8 KB is dropped");
  // (Codex on #6514 #1: every kept line at most 4 KB by bytes, wide characters too, on the worker and the controller)
  const wideChars = "界".repeat(2500);
  const wl = W.boundTail([wideChars], "node-tests.1+");
  const cl = C.readTails({ "node-tests.1": [wideChars.slice(0, 2700)] }, sh);
  ok(wl.length === 1 && Buffer.byteLength(wl[0]) <= 4096 && cl && Buffer.byteLength(cl["node-tests.1"][0]) <= 4096, `a 7.5 KB line of wide characters is clipped to 4 KB by bytes (${Buffer.byteLength(wl[0] ?? "")}, ${cl ? Buffer.byteLength(cl["node-tests.1"][0]) : "null"})`);
  // (#2: the 16 KB total holds for what the worker sent, before trimming: 16 KB + 1 is refused)
  const sh3 = { jobs: ["node-tests.1", "node-tests.2", "web-sync.0"], runs: { "node-tests.1": 1, "node-tests.2": 1, "web-sync.0": 1 } };
  const eightK = (end) => Array.from({ length: 128 }, (_, i) => (i === 127 ? "q".repeat(63) + end : "q".repeat(63))).join("\n").split("\n");
  const a8 = eightK(" "), b8 = eightK("q");
  const sizes = [a8, b8].map((x) => Buffer.byteLength(x.join("\n")));
  ok(C.readTails({ "node-tests.1": a8, "node-tests.2": b8, "web-sync.0": ["z"] }, sh3) === null, `readTails: a sent total over 16 KB is refused even if trimming would bring it under (${sizes.join("+")}+1)`);
  // (#3: wide tails never crowd out another failure's tail: two 190-line node-tests and a 10-line language-node, all kept)
  const diag = (tag) => Array.from({ length: 190 }, (_, i) => `${tag} diagnostic ${i} ` + "d ".repeat(20));
  const acc3 = W.addTails({}, [{ name: "node-tests", index: 0, lines: diag("A") }, { name: "node-tests", index: 1, lines: diag("B") }, { name: "language-node", index: 0, lines: Array.from({ length: 10 }, (_, i) => `ln ${i} ` + "e ".repeat(40)) }], ["node-tests.0", "node-tests.1", "language-node"]);
  const tot = Buffer.byteLength(Object.values(acc3).map((l) => l.join("\n")).join(""));
  ok(acc3["language-node"]?.length === 10 && acc3["node-tests.0"]?.length > 40 && acc3["node-tests.1"]?.length > 0 && tot <= 16384, `wide tails leave room for another failure's: language-node keeps its 10 lines (${Object.entries(acc3).map(([k, v]) => k + ":" + v.length).join(" ")}, ${tot} B)`);
  // (#4: the worker's capture window is the wide one: an error 101 lines before the end of a node-tests run is kept)
  ok(W.TAILER_KEEP >= W.TAIL_WIDE_LINES && /String\(TAILER_KEEP\), String\(TAIL_JOBS\)/.test(readFileSync(join(root, "ci", "pretest", "worker-run.mjs"), "utf8")), "the worker runs TAILER with the wide window (TAILER_KEEP)");
  {
    const dK = mkdtempSync(join(tmpdir(), "pretest-keep-"));
    try {
      const script = join(dK, "fake.py");
      writeFileSync(script, ["print('::ci-local-job:: start node-tests 1')", "print('THE-EARLY-ERROR')", "[print('diag', i) for i in range(101)]", "print('::ci-local-job:: end node-tests 1 fail')", ""].join("\n"));
      const outF = join(dK, "t.json");
      spawnSync("python3", ["-I", "-c", W.TAILER, outF, String(W.TAILER_KEEP), String(W.TAIL_JOBS), "python3", script], { encoding: "utf8" });
      const kept = JSON.parse(readFileSync(outF, "utf8"));
      const acc4 = W.addTails({}, kept, ["node-tests.0", "node-tests.1+"]);
      ok((acc4["node-tests.1+"] ?? []).includes("THE-EARLY-ERROR"), `an error 101 lines before the end of a node-tests run survives the worker's capture and bounds (${(acc4["node-tests.1+"] ?? []).length} lines)`);
    } finally { rmSync(dK, { recursive: true, force: true }); }
  }
  // (the engine-rust flake: a test runner's result line from anywhere in the run (MARK_RE) is kept first, within the
  //  unit's same bounds, so a FAIL line hundreds of lines before the end survives the always() steps' output)
  {
    const dM = mkdtempSync(join(tmpdir(), "pretest-marks-"));
    try {
      const script = join(dM, "fake.py");
      writeFileSync(script, ["print('::ci-local-job:: start engine-rust 0')", "print('        FAIL [   1.234s] sagebrush-poly some::path::mul_big_works')",
        "print('     SIGSEGV [  12.500s] sagebrush-nd gemm::tests::seg api_key=sk-SECRETSECRETSECRET')", "print('  PASS [ 0.1s] x y::z')",
        "[print('always-step', i, 'x' * 60) for i in range(300)]", "print('::ci-local-job:: end engine-rust 0 fail')", ""].join("\n"));
      const outF = join(dM, "t.json");
      spawnSync("python3", ["-I", "-c", W.TAILER, outF, String(W.TAILER_KEEP), String(W.TAIL_JOBS), "python3", script], { encoding: "utf8" });
      const kept = JSON.parse(readFileSync(outF, "utf8"));
      ok(kept.length === 1 && kept[0].marks.length === 2 && kept[0].lines.every((l) => !l.includes("FAIL [")), `TAILER keeps the run's result lines from anywhere as marks (${kept[0]?.marks?.length}), outside its 200-line window`);
      const acc = W.addTails({}, kept, ["engine-rust"]);
      const t = acc["engine-rust"] ?? [];
      ok(t[0] === "FAIL [   1.234s] sagebrush-poly some::path::mul_big_works" && /^SIGSEGV \[/.test(t[1]) && !t.join("\n").includes("sk-SECRET") && !t.some((l) => l.startsWith("PASS")),
        `the marks go first in the unit's tail, redacted; a PASS line isn't one (${JSON.stringify(t.slice(0, 2))})`);
      ok(t.length <= 40 && Buffer.byteLength(t.join("\n")) <= W.TAIL_JOB_MAX && /always-step 299/.test(t[t.length - 1]), `within the unit's own 40-line/2 KB bound, the tail's newest lines kept (${t.length} lines, ${Buffer.byteLength(t.join("\n"))} B)`);
      // (the controller takes them as any tail: its readTails, unchanged, keeps the marks)
      const C = await import(join(root, "ci", "pretest", "controller.mjs"));
      const read = C.readTails(acc, { runs: { "engine-rust": {} } }, new Set(["engine-rust"]));
      ok(read && read["engine-rust"][0] === t[0], "the controller's unchanged readTails accepts the marked tail and keeps the marks first");
      // (at most MARK_KEEP marks and MARK_MAX bytes of them; never more than the unit's bounds)
      const many = Array.from({ length: 30 }, (_, i) => `FAIL [ ${i}.0s] crate t::case_${i} ` + "y".repeat(200));
      const bt = W.boundTail(Array.from({ length: 60 }, (_, i) => "line " + i), "engine-rust", Infinity, many);
      const nm = bt.filter((l) => l.startsWith("FAIL [")).length;
      ok(nm >= 1 && nm <= W.MARK_KEEP && Buffer.byteLength(bt.filter((l) => l.startsWith("FAIL [")).join("\n")) <= W.MARK_MAX && bt.length <= 40 && Buffer.byteLength(bt.join("\n")) <= W.TAIL_JOB_MAX, `marks bounded: ${nm} of 30, within MARK_MAX, the unit's bounds kept`);
      // (a line that only mentions FAIL isn't a mark; marks that aren't strings or don't match are ignored)
      ok(W.boundTail(["a"], "engine-rust", Infinity, ["test result: FAILED. 1 failed", 7, "FAILED [x]", "FAIL[1s] x"]).join() === "a", "only a line starting with a result word and ' [' is a mark");
      // (Codex on #12752: a mark already in the tail still goes first and is never trimmed; a long one isn't doubled;
      //  every SIG* status; a long line's continuation is no mark; a result right before the end marker is; the controller's
      //  re-redaction keeps it; nextest's --color always)
      const F = "FAIL [   0.123s] fixture tests::fails";
      ok(W.boundTail(["setup", F, "cleanup"], "engine-rust", Infinity, [F]).join("|") === `${F}|setup|cleanup`, "a mark inside the tail goes first, once");
      const c39 = Array.from({ length: 39 }, (_, i) => `cleanup ${String(i).padStart(2, "0")} ` + "z ".repeat(29));
      const bt39 = W.boundTail([F, ...c39], "engine-rust", Infinity, [F]);
      ok(bt39[0] === F && bt39.filter((l) => l === F).length === 1 && Buffer.byteLength(bt39.join("\n")) <= W.TAIL_JOB_MAX, `with 39 long cleanup lines the mark stays first (${bt39.length} lines)`);
      const long = "FAIL [   0.123s] fixture tests::" + "x_".repeat(300);
      const btl = W.boundTail([long, "cleanup"], "engine-rust", Infinity, [long]);
      ok(btl.filter((l) => l.startsWith("FAIL [")).length === 1 && Buffer.byteLength(btl[0]) <= W.MARK_LINE_MAX, `a long result line isn't doubled (${btl.map((l) => Buffer.byteLength(l)).join(",")})`);
      for (const sig of ["SIGFPE", "SIGTERM", "SIGSEGV", "SIGABRT", "SIGKILL"]) ok(W.MARK_RE.test(`  ${sig} [   1.000s] c t::x`), `${sig} is a mark`);
      // (Codex's exact input: a 514-B FAIL line ending ::key::fails, 205 cleanup lines and a 1,535-B last line, worker ->
      //  controller: the mark first, byte-identical after the controller's own redaction)
      const sk = ("FAIL [   0.123s] fixture tests::" + "ab::".repeat(200)).slice(0, 514 - "::key::fails".length) + "::key::fails";
      ok(Buffer.byteLength(sk) === 514, "the 514-byte input");
      const cl = [...Array.from({ length: 205 }, (_, i) => "cleanup " + i), "L".repeat(10) + " " + "w ".repeat(762)];
      ok(Buffer.byteLength(cl[cl.length - 1]) === 1535, "the 1,535-byte last line");
      const accK = W.addTails({}, [{ name: "engine-rust", index: 0, lines: [sk, ...cl], marks: [sk] }], ["engine-rust"]);
      const readK = C.readTails(accK, { runs: { "engine-rust": {} } }, new Set(["engine-rust"]));
      ok(Buffer.byteLength(accK["engine-rust"][0]) > 400, `the mark reaches the 512-byte cut (${Buffer.byteLength(accK["engine-rust"][0])} B)`);
      ok(readK && /^FAIL \[/.test(readK["engine-rust"][0]) && readK["engine-rust"][0] === accK["engine-rust"][0], `through the controller the mark stays first, byte-identical (${JSON.stringify(readK?.["engine-rust"]?.[0]?.slice(-30))})`);
      for (const l of accK["engine-rust"]) ok(W.redactLine(l) === l, `every kept line is a fixpoint of redaction (${Buffer.byteLength(l)} B)`);
      // (two failures sharing a 550-byte prefix stay distinct, each with its test name (Codex's final round, TESTS))
      const pre = "FAIL [   0.200s] fixture " + "md::".repeat(132);
      const two = [pre + "::first_case", pre + "::second_case"];
      const bt2 = W.boundTail([...two, "cleanup"], "engine-rust", Infinity, two);
      ok(bt2.filter((l) => l.startsWith("FAIL [")).length === 2 && /first_case$/.test(bt2[0]) && /second_case$/.test(bt2[1]), `two long failures with a shared prefix: both kept, names intact (${bt2.map((l) => l.slice(-14)).join(", ")})`);
      // (a cut that would land inside a redaction (the head's 160-byte cut through "password=[redacted]"): the kept mark is
      //  still a fixpoint, so the controller's redaction can't grow it, at every offset around the cut)
      for (let k = 120; k <= 170; k++) {
        const raw = "FAIL [   0.300s] fx " + "q ".repeat(k / 2 | 0) + "password=hunter2 " + "z ".repeat(250) + "tests::the_name";
        const mk = W.markOf(raw);
        if (!(W.redactLine(mk) === mk && !mk.includes("hunter2") && /the_name$/.test(mk))) { ok(false, `offset ${k}: ${JSON.stringify(mk.slice(140, 200))}`); break; }
        if (k === 170) ok(true, "a mark cut near a redaction is a fixpoint at every offset 120-170, with its name and no secret");
      }
      ok(W.markOf(pre + "::first_case").startsWith("FAIL [   0.200s]") && Buffer.byteLength(W.markOf(pre + "::first_case")) <= W.MARK_LINE_MAX, "a long mark keeps its head and its name, within 512 B");
      writeFileSync(script, ["import sys", "print('::ci-local-job:: start engine-rust 0')", "print('setup')",
        "sys.stdout.write('Z' * 65536 + '" + F + "\\n')", "print('\\x1b[1;31m    FAIL\\x1b[0m [   2.000s] crate tests::colored')",
        "[print('cleanup', i) for i in range(300)]", "sys.stdout.write('" + F.replace("fails", "last") + "')", "print('::ci-local-job:: end engine-rust 0 fail')", ""].join("\n"));
      spawnSync("python3", ["-I", "-c", W.TAILER, outF, String(W.TAILER_KEEP), String(W.TAIL_JOBS), "python3", script], { encoding: "utf8" });
      const k2 = JSON.parse(readFileSync(outF, "utf8"));
      const mk = k2[0]?.marks ?? [];
      ok(mk.length === 2 && /colored/.test(mk[0]) && /tests::last/.test(mk[1]) && !mk.some((l) => l.startsWith("Z")), `TAILER: no mark from a long line's continuation; a colored result and one right before the end marker are marks (${JSON.stringify(mk.map((l) => l.slice(0, 40)))})`);
      const t2 = W.addTails({}, k2, ["engine-rust"])["engine-rust"];
      ok(/^FAIL \[\s+2\.000s\] crate tests::colored$/.test(t2[0]), `the colored mark is kept, escapes stripped, first (${t2[0]})`);
    } finally { rmSync(dM, { recursive: true, force: true }); }
  }
  // (Codex on #6514 round 2: a blank first run doesn't take its unit; a later run of the same unit keeps its diagnostic)
  const blank = W.addTails({}, [{ name: "node-tests", index: 0, lines: Array.from({ length: 205 }, () => "") }, { name: "node-tests", index: 1, lines: ["USEFUL-FAILURE"] }, { name: "node-tests", index: 2, lines: ["third"] }], ["node-tests.0+"]);
  ok(JSON.stringify(blank["node-tests.0+"]) === '["USEFUL-FAILURE"]', `a blank first run under node-tests.0+ doesn't hide the next one's failure (${JSON.stringify(blank)})`);
  // (and a malformed tail is dropped, never thrown: the shard stays red, not infra)
  let threwT = null, gotT;
  try { gotT = C.readTails({ "web-sync.0": [{ toString: null }] }, sh); } catch (e) { threwT = e; }
  ok(threwT === null && gotT === null, `a malformed tail (an object with toString: null) is dropped, not thrown (${threwT ? threwT.name : "no throw"})`);
  ok(W.tailBounds("node-tests.1000+").lines === 200 && W.tailBounds("node-tests.10000").lines === 40, "four-digit node-tests units are wide too; five digits aren't (Codex's backlog)");
}

// ---- check_rules: which checks failed is recorded (check-rules.sh's fixed names only), and the worker's first boot
// runs the full check before it publishes its host key (the security review's terms: ordering first, never a softer check)
{
  const { CHECK_ITEMS, checkItems } = await import("../ci/pretest/vm.mjs");
  ok(JSON.stringify(checkItems("check-rules: v4 reject missing\ncheck-rules: a link's DNS is the metadata address\nsomething else\ncheck-rules: v4 reject missing\ncheck-rules: rm -rf /")) === JSON.stringify(["v4 reject missing", "a link's DNS is the metadata address"]),
    "the check's failed items: only check-rules.sh's own names, once each; anything else is dropped");
  const rules = readFileSync(join(root, "ci", "pretest", "image", "check-rules.sh"), "utf8");
  const said = [...rules.matchAll(/\bno "([^"]+)"/g)].map((m) => m[1]).sort();
  const entry = readFileSync(join(root, "ci", "pretest", "image", "ssh-entry.py"), "utf8");
  const block = entry.slice(entry.indexOf("CHECK_ITEMS = {"), entry.indexOf(")}", entry.indexOf("CHECK_ITEMS = {")));
  const relay = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((x) => x !== "check-rules: ").sort();
  ok(JSON.stringify(said) === JSON.stringify([...CHECK_ITEMS].sort()) && JSON.stringify(relay) === JSON.stringify([...CHECK_ITEMS].sort()), `check-rules.sh's names, ssh-entry.py's relay set and vm.mjs's CHECK_ITEMS are the same (${said.length}, ${relay.length}, ${CHECK_ITEMS.length})`);
  // (the security review: the real vm.check answers the PRIMITIVE false on a failure (an object would be truthy), the names to onItems)
  {
    const dK = mkdtempSync(join(tmpdir(), "pretest-check-"));
    try {
      const sshFake = (cmd, args) => { const c = new EventEmitter(); c.stdout = new PassThrough(); c.stderr = new PassThrough(); c.kill = () => {};
        setImmediate(() => { c.stdout.end("check-rules: v4 reject missing\nnot an item\n"); c.emit("close", 1); }); return c; };
      const vmC = pretestVm({ api: async () => ({ status: 404, json: {} }), spawn: sshFake, sleep: async () => {}, tmp: join(dK, "k"), ledger: join(dK, "l.jsonl") });
      let got = null;
      const r = await vmC.check("pretest-w-9-c-0", { onItems: (x) => { got = x; } });
      ok(r === false && typeof r === "boolean", `vm.check with no such VM is the primitive false (${typeof r})`);
      ok(/return false;\n  \}/.test(readFileSync(join(root, "ci", "pretest", "vm.mjs"), "utf8").slice(readFileSync(join(root, "ci", "pretest", "vm.mjs"), "utf8").indexOf("async function check(name"))) && !/new Boolean/.test(readFileSync(join(root, "ci", "pretest", "vm.mjs"), "utf8")),
        "vm.check returns only the primitives true and false (no Boolean object anywhere in vm.mjs)");
    } finally { rmSync(dK, { recursive: true, force: true }); }
  }
  // (ssh-entry.py itself, its sudo call replaced: on a failed check it relays exactly the allowlisted names, nothing else)
  {
    const wrap = `import subprocess, runpy, sys
class R: returncode = int(sys.argv[2]); stderr = sys.argv[3].encode()
subprocess.run = lambda *a, **k: R()
sys.argv = ["ssh-entry.py"]
runpy.run_path(sys.argv_path if False else ${JSON.stringify(join(root, "ci", "pretest", "image", "ssh-entry.py"))}, run_name="__main__")`;
    const go = (rc, err) => spawnSync("python3", ["-I", "-c", wrap, "x", String(rc), err], { encoding: "utf8", env: { SSH_ORIGINAL_COMMAND: "check" } });
    const bad = go(1, "check-rules: v4 reject missing\nPWNED token=abc\ncheck-rules: a link's DNS is the metadata address\ncheck-rules: not a real item");
    const good = go(0, "check-rules: v4 reject missing");
    ok(bad.status === 1 && bad.stdout === "check-rules: v4 reject missing\ncheck-rules: a link's DNS is the metadata address\n" && good.status === 0 && good.stdout === "",
      `ssh-entry.py relays only check-rules.sh's own names, and only on a failed check (${JSON.stringify(bad.stdout)}, ${bad.status}/${good.status})`);
  }
  const vmK = fakeVm({ check: () => false });
  const realCheck = vmK.check;
  vmK.check = async (name, o) => { o?.onItems?.(["a link's DNS is the metadata address"]); return realCheck.call(vmK, name, o); };
  const rK = await C.runShard(vmK, { run: "7-k", index: 0, shard: { jobs: ["a"], runs: { a: 1 }, minutes: 5 }, repo: C.REPO, master: M, head: H, tree: T, long: false, deadline: Date.now() + 3_600_000 }, Date.now, () => new Promise(() => {}));
  ok(rK.attempts.every((a) => a.why === "check_rules" && a.detail === "a link's DNS is the metadata address") && rK.final.outcome === "infra" && !vmK.calls.some((c) => c[0] === "exec"),
    `a failed check records which checks failed, runs nothing, and is infra as before (${JSON.stringify(rK.attempts)})`);
  // (Codex on #6509: boot.sh's gate, run for real with a stub check: a pass after the deadline, or a check that stalls
  //  past it, is a refusal; a prompt pass is a pass)
  {
    const bootSrc = readFileSync(join(root, "ci", "pretest", "image", "boot.sh"), "utf8");
    const gate = bootSrc.slice(bootSrc.indexOf("first=\"\" t0="), bootSrc.indexOf("\n", bootSrc.indexOf('echo "pretest-boot: check-rules passed after')) + 1);
    const dG = mkdtempSync(join(tmpdir(), "pretest-gate-"));
    try {
      const go = (stub, secs) => {
        const sh = join(dG, "check.sh");
        writeFileSync(sh, `#!/bin/sh\n${stub}\n`, { mode: 0o755 });
        const script = `set -euo pipefail\ndeadline=$(( $(date +%s) + ${secs} ))\n` + gate.replaceAll("/opt/pretest/check-rules.sh", sh).replaceAll("/run/pretest-check.out", join(dG, "out"));
        const t0 = Date.now();
        const r = spawnSync("bash", ["-c", script], { encoding: "utf8", timeout: 20_000 });
        return { status: r.status, ms: Date.now() - t0, err: r.stderr };
      };
      const quick = go("exit 0", 3), late = go("sleep 4; exit 0", 2), never = go("echo 'check-rules: v4 reject missing' >&2; exit 1", 2);
      ok(quick.status === 0, `boot gate: a check that passes at once passes (${quick.status})`);
      ok(late.status === 1 && late.ms < 3500 && /didn't pass in 90 s/.test(late.err), `boot gate: a check still running at the deadline is cut off there and refused, no host key (${late.status}, ${late.ms} ms)`);
      ok(never.status === 1 && /v4 reject missing/.test(never.err), `boot gate: a check that keeps failing is refused, naming what failed first (${never.status})`);
    } finally { rmSync(dG, { recursive: true, force: true }); }
  }
  // (Codex on #6509: the failed checks' names reach the saved record, per attempt)
  {
    const vmR = fakeVm({ check: () => false, fetch: () => greenResult });
    const real = vmR.check;
    let k = 0;
    vmR.check = async (name, o) => { o?.onItems?.([k++ === 0 ? "v4 reject missing" : "v6 reject missing"]); return real.call(vmR, name, o); };
    const line = await C.measurePr(vmR, { pr: 7, master: M, head: H, tree: T, shards: [{ jobs: ["a"], runs: { a: 1 }, minutes: 5, weight: 5 }], repo: C.REPO, long: false, run: "7-q" }, Date.now, () => new Promise(() => {}));
    const saved = JSON.parse(JSON.stringify(C.recorded(line)));
    ok(JSON.stringify(saved.shards[0].attempts.map((a) => a.checks_failed)) === JSON.stringify([["v4 reject missing"], ["v6 reject missing"]]), `the saved record names each attempt's failed checks (${JSON.stringify(saved.shards[0].attempts)})`);
  }
  // (check-rules.sh: a resolver query that fails is itself a failure, named (Codex's backlog on #6509))
  ok(/if dns=\$\(resolvectl dns 2>\/dev\/null\); then[\s\S]*else\n  no "resolver query failed"\nfi/.test(readFileSync(join(root, "ci", "pretest", "image", "check-rules.sh"), "utf8")), "check-rules.sh: a resolver that can't be queried fails the check");
  const boot = readFileSync(join(root, "ci", "pretest", "image", "boot.sh"), "utf8");
  const gateAt = boot.indexOf('timeout -k 2 "$left" /opt/pretest/check-rules.sh'), keyAt = boot.indexOf("guest-attributes/pretest/hostkey");
  ok(gateAt > 0 && keyAt > gateAt && /\[ "\$passed" = 1 \] \|\| \{.*no host key" >&2; exit 1; \}/.test(boot) && /&& \[ "\$\(date \+%s\)" -lt "\$deadline" \]; then passed=1/.test(boot),
    "boot.sh runs the full rule check before it publishes the host key, within the 90 s, and publishes nothing when it doesn't pass");
}

// ---- the preflight as an awaited child (#6430): ok, a failure, a missing file, and one past its bound killed
{
  const dF = mkdtempSync(join(tmpdir(), "pretest-pf-"));
  try {
    const f = (name, text) => { writeFileSync(join(dF, name), text); return join(dF, name); };
    const logs = [];
    const okF = await C.runPreflight((l) => logs.push(l), { file: f("ok.mjs", "console.log('PASS 1. fine')") });
    const bad = await C.runPreflight((l) => logs.push(l), { file: f("bad.mjs", "console.log('FAIL 2. no'); process.exit(3)") });
    const none = await C.runPreflight(() => {}, { file: join(dF, "missing.mjs") });
    const marker = join(dF, "alive");
    const t0 = Date.now();
    const slow = await C.runPreflight(() => {}, { file: f("slow.mjs", `import fs from "node:fs"; setTimeout(() => fs.writeFileSync(${JSON.stringify(marker)}, "x"), 1500);`), timeoutMs: 300 });
    const took = Date.now() - t0;
    await new Promise((r) => setTimeout(r, 1700));
    ok(okF === true && bad === false && none === false && logs.join("|") === "preflight: PASS 1. fine|preflight: FAIL 2. no", `the preflight: ok true, a failure false, a missing file false, its lines logged (${logs.join("|")})`);
    // (Codex's final round on #6430: the preflight never blocks the event loop: timers keep firing while it runs)
    let ticks = 0;
    const iv = setInterval(() => { ticks++; }, 20);
    await C.runPreflight(() => {}, { file: f("busy.mjs", "setTimeout(() => {}, 400)") });
    clearInterval(iv);
    ok(ticks >= 10, `the event loop runs while a 400 ms preflight does (${ticks} timer ticks)`);
    ok(slow === false && took >= 250 && took < 1000 && !existsSync(marker), `a preflight past its bound is false at once and its process is killed (${took} ms, marker ${existsSync(marker)})`);
  } finally { rmSync(dF, { recursive: true, force: true }); }
}

// ---- lanes (#6430): main() runs the preflight and each PR's fetch, merge and plan under a.prep, so two runs at once
// never share those steps (TESTS: a main() that ignored a.prep passed every suite)
{
  const { lock } = await import("../ci/pretest/service.mjs");
  const dP = mkdtempSync(join(tmpdir(), "pretest-prep-"));
  try {
    const L = lock();
    let inside = 0, peak = 0;
    const kinds = [];
    const prep = (fn) => L(async () => { inside++; peak = Math.max(peak, inside); try { return await fn(); } finally { inside--; } });
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const pre = async () => { kinds.push("preflight"); await tick(); return true; };
    spawnSync("git", ["init", "-q", "--bare", join(dP, "bare.git")]);
    const base = { prs: [7], bare: join(dP, "bare.git"), masterCheckout: join(dP, "m"), repo: join(dP, "no-such-origin"), expect: new Map([[7, "f".repeat(40)]]), prep };
    const vmP = fakeVm({ fetch: () => greenResult });
    await Promise.all([C.main({ ...base, out: join(dP, "a.jsonl") }, vmP, () => {}, Date.now, undefined, pre), C.main({ ...base, out: join(dP, "b.jsonl") }, vmP, () => {}, Date.now, undefined, pre)]);
    const lines = ["a.jsonl", "b.jsonl"].map((f) => JSON.parse(readFileSync(join(dP, f), "utf8").trim()));
    ok(kinds.length === 2 && peak === 1 && lines.every((l) => l.outcome === "error" && /fetch of PR 7 failed/.test(l.detail)) && vmP.calls.length === 0,
      `two main() at once: both preflights and both fetches ran under prep, one at a time (peak ${peak}, ${kinds.length} preflights, ${lines.map((l) => `${l.outcome}: ${String(l.detail).slice(0, 40)}`)}, ${vmP.calls.length} VM calls)`);
    let calls = 0;
    const counting = (fn) => { calls++; return fn(); };
    await C.main({ ...base, out: join(dP, "c.jsonl"), prep: counting }, vmP, () => {}, Date.now, undefined, async () => true);
    ok(calls === 2, `main() puts the preflight and the PR's fetch/merge/plan each under prep (${calls} calls)`);
  } finally { rmSync(dP, { recursive: true, force: true }); }
}

// ---- worker diagnostics (the security review's D2 terms T1-T4, the heartbeat's closed form) and nightly-red out of the plan
{
  const W = await import("../ci/pretest/worker-run.mjs");
  ok(C.EXCLUDE.includes("nightly-red"), "nightly-red is never planned (GitHub runs it only on the schedule after ci failed)");
  // (T4: every line of a tail is redacted, not only the last)
  const raw = ["--- web-sync {'part': 1}: test", "fetch https://user:pass@h.example/x", "TOKEN=abc123 api_key=zzz", "Authorization: Bearer abc.def",
    "blob " + "A".repeat(48), "the last line"];
  const t = W.boundTail(raw);
  const joined = t.join("\n");
  ok(!/user:pass|abc123|zzz|Bearer abc|AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/.test(joined) && /\[redacted\]@/.test(joined) && t.at(-1) === "the last line", `every line of a tail is redacted (${JSON.stringify(t).slice(0, 160)})`);
  ok(W.redact("first TOKEN=x\nlast token=y") === "last token=[redacted]", "redact keeps its one-line form (the last line), on the shared rules");
  // (T1 bounds: 40 lines, 2 KB per job (oldest dropped), 8 jobs, 16 KB in all)
  const many = Array.from({ length: 100 }, (_, i) => `line ${i} ` + "x ".repeat(45));
  const b = W.boundTail(many);
  ok(b.length <= 40 && Buffer.byteLength(b.join("\n")) <= 2048 && b.at(-1).startsWith("line 99"), `a tail keeps its newest lines within 40 and 2 KB (${b.length} lines)`);
  // (the kept runs, as TAILER writes them, under their units: at most 8, each its own)
  const kept = Array.from({ length: 12 }, (_, k) => ({ name: `j${k}`, index: 0, lines: [`out ${k}`, `error ${k}`] }));
  const acc = W.addTails({}, kept, Array.from({ length: 12 }, (_, k) => `j${k}`));
  ok(Object.keys(acc).length === 8 && acc.j0.at(-1) === "error 0" && acc.j7.at(-1) === "error 7", `tails for at most 8 failing jobs, each its own (${Object.keys(acc).length})`);
  const acc2 = W.addTails({}, [{ name: "b", index: 0, lines: ["bad b"] }, { name: "b", index: 2, lines: ["bad b2"] }], ["a", "b.0", "b.1+"]);
  ok(acc2["b.0"].at(-1) === "bad b" && acc2["b.1+"].at(-1) === "bad b2" && !("a" in acc2), "each combination's tail goes to its own unit (i, or the i+ it falls under)");
  // (Codex #8: Digest, JSON-quoted keys and authorization values are redacted)
  for (const [what, l, leak] of [["a Digest header", 'Authorization: Digest username="u", response="0123456789abcdef0123456789abcdef"', "0123456789abcdef"],
    ["a JSON api key", '{"api_key": "sk-live-123", "x": 1}', "sk-live-123"], ["a JSON authorization", '{"authorization": "Basic dXNlcjpwYXNz"}', "dXNlcjpwYXNz"],
    ["a single-quoted secret", "{'client_secret': 'shh-123'}", "shh-123"],
    ["an escaped quote in a JSON value (Codex r2)", '{"api_key": "abc\\"SUFFIX-LEAK", "x": 1}', "SUFFIX-LEAK"],
    ["an unterminated JSON value", '{"api_key": "abc SUFFIX-LEAK', "SUFFIX-LEAK"]]) {
    const r = W.redactLine(l);
    ok(!r.includes(leak), `${what} is redacted (${r})`);
  }
  // (#6356, the security review: the three forms TESTS found left as they were, as T4 rows: through a worker's tail and again on the
  //  controller's side (readTails), never leaking; an exception's name and message (KeyError: 3) stay readable)
  {
    const gaps = [["an unquoted YAML password", "  password: hunter2-LEAK", "hunter2-LEAK"], ["an unquoted db_password", "db_password:s3cr3t-LEAK", "s3cr3t-LEAK"],
      ["an X-Api-Key header", "X-Api-Key: abc123-LEAK", "abc123-LEAK"], ["a bare PRIVATE KEY", "PRIVATE KEY MIIEvQ-LEAK", "MIIEvQ-LEAK"],
      ["PEM armour", "-----BEGIN RSA PRIVATE KEY----- MIIEvQ-LEAK", "MIIEvQ-LEAK"], ["a client_secret in a mapping", "{client_secret: shh-LEAK}", "shh-LEAK"],
      // (the security review's round 1 on #6379: an exception's message has the rule applied too; a key after any non-key character)
      ["a secret in an exception's message", "KeyError: password: hunter2-LEAK", "hunter2-LEAK"], ["a token in a token exception's message", "TokenExpiredError: token: abc123-LEAK", "abc123-LEAK"],
      ["a key in brackets", "[api_key: abc123-LEAK]", "abc123-LEAK"], ["a password in double quotes", '"password: hunter2-LEAK"', "hunter2-LEAK"],
      ["a secret in an exception's quoted message", "KeyError: 'password: x-LEAK'", "x-LEAK"],
      // (TESTS on #6379: spaces around =, and a quoted key with an unquoted value)
      ["password = x", "password = pw-LEAK", "pw-LEAK"], ["PASSWORD= x", "PASSWORD= pw-LEAK", "pw-LEAK"], ["a quoted key, unquoted value", '{"password": pw-LEAK}', "pw-LEAK"],
      // (Codex on #6379, round 1: a header named like an exception, a header token's +, a key that isn't a valid URL
      //  scheme, Unicode line separators)
      ["a header named like an exception", "X-Api-KeyError: demo-LEAK", "demo-LEAK"], ["... with a quoted value", "X-Api-KeyError: 'demo-LEAK'", "demo-LEAK"],
      ["a header token's +", "X-Api-Key+V2: demo-LEAK", "demo-LEAK"], ["a key that isn't a URL scheme", "db_password://demo-LEAK", "demo-LEAK"],
      ["a key: value before U+2028", "password: demo-LEAK\u2028continued", "demo-LEAK"], ["PRIVATE KEY before U+2029", "PRIVATE KEY demo-LEAK\u2029continued", "demo-LEAK"],
      ["a camelCase key", "apiKeyValue: demo-LEAK", "demo-LEAK"], ["a plural key", "passwords: demo-LEAK", "demo-LEAK"],
      // (TESTS on #6379: a quoted key and value in an exception's message)
      ["a quoted key in an exception's message", 'KeyError: "password": "sec-LEAK"', "sec-LEAK"],
      // (the security review on #6379 round 3: a key after a URL whose scheme looks like a key)
      ["a key after token://", "token://x password: hunter2-LEAK", "hunter2-LEAK"], ["a key after keyvault://", "keyvault://v secret: s3cr3t-LEAK", "s3cr3t-LEAK"],
      // (Codex final round on #6379: a numeric value with no path after it is a value, not a port)
      ["a numeric value with no space", "password:1234", "1234"], ["a numeric value", "password: 1234", "1234"],
      // (the coordinator's and the security review's checks of 775b5065: base64 padding after spaces, and digits and a slash outside a URL)
      ["base64 with == after a space", "token= dGVzdA-LEAK==", "dGVzdA-LEAK"], ["base64 with = after a space", "token= dGVzdGE-LEAK=", "dGVzdGE-LEAK"],
      ["base64 after spaces around =", "secret = c2VjcmV0-LEAK=", "c2VjcmV0-LEAK"],
      ["digits and a slash, no URL", "password:1234/abc-LEAK", "abc-LEAK"], ["a port-like value, no URL", "api_key:8443/xYz9-LEAK", "xYz9-LEAK"]];
    // (each form on its own, so a leak is named by its own row)
    for (const [what, line, leak] of gaps) {
      const tail = W.boundTail([line, "the last line"]);
      ok(!tail.join("\n").includes(leak), `${what} is redacted in a worker's tail (${tail[0]})`);
      const ctl = C.readTails({ a: [line] }, { jobs: ["a"], runs: { a: 1 } });
      ok(ctl != null && !JSON.stringify(ctl).includes(leak), `... and on the controller's side (${what}: ${ctl ? ctl.a[0] : "null"})`);
    }
    ok(W.redactLine("KeyError: 3") === "KeyError: 3" && W.redactLine("KeyError: 'monkey'") === "KeyError: 'monkey'" && W.redactLine("TokenizerWarning: x") === "TokenizerWarning: x", "an exception's name and message are no secret: they stay (KeyError: 3, KeyError: 'monkey')");
    ok(W.redactLine('"KeyError": "abc"') === '"KeyError": "[redacted]"', "... but a quoted key, as in JSON, is a key whatever its name");
    // (Codex final round on #6379: a field after a key's empty value stays, as on master; a quoted key keeps its quote)
    ok(W.redactLine('"password": fixture') === '"password": [redacted]', `a quoted key keeps its closing quote (${W.redactLine('"password": fixture')})`);
    // (Codex on #6379, round 1: a keyword inside a word is no key: master kept these, and so does this)
    for (const l of ["keyboard: disconnected", "KEYBOARD: us", "tokenizer: loaded", "url: https://h/key://x", "key://x", "git+ssh://host/key", "see https://h/keys:443/path"]) ok(W.redactLine(l) === l, `"${l}" stays as it is (${W.redactLine(l)})`);
    // (TESTS on #6379: no rule backtracks badly: 4 KB lines of repeated key words each redact in well under a second)
    for (const [what, l] of [["token", "token".repeat(820)], ["password", "password".repeat(512)], ["key:", "key:".repeat(1024)], ["mixed", ("_token-key.secret").repeat(240)]]) {
      const t0 = Date.now();
      W.redactLine(l);
      ok(Date.now() - t0 < 1000, `a 4 KB line of ${what} redacts in under 1 s (${Date.now() - t0} ms)`);
    }
    // (the security review on #6379: a line of thousands of keys through boundTail and redact() doesn't throw (the recursion's depth))
    for (const k of ["keyError:", "keyboard:", "KeyError: "]) {
      let thrown = "";
      try { W.boundTail([k.repeat(8000)]); W.redact(k.repeat(50000)); } catch (e) { thrown = e.name; }
      ok(thrown === "", `an 8000-repeat "${k}" line through boundTail, and 50000 through redact(), doesn't throw (${thrown || "ok"})`);
    }
    // (Codex on #6379, round 1: a redaction that lengthens a line clipped at 2 KB costs that tail's oldest lines on the
    //  controller's side, never every job's tail)
    {
      const long = W.boundTail(["older line", "ok ".repeat(679) + "password: x"]);
      const two = C.readTails({ a: long, b: ["independent failure"] }, { jobs: ["a", "b"], runs: { a: 1, b: 1 } });
      ok(two != null && JSON.stringify(two.b) === '["independent failure"]' && Buffer.byteLength(two.a.join("\n")) <= 2048 && !JSON.stringify(two.a).includes("password: x"),
        `a tail lengthened by redaction is bounded again, the other job's kept (${two ? Object.keys(two).join(",") : "null"})`);
    }
    ok(W.redactLine("url: https://h/key://x") === "url: https://h/key://x" && W.redactLine('api_key: "abc"') === 'api_key: "[redacted]"', "a URL isn't a key: value, and a quoted value keeps its quoted form");
  }
  // (Codex #3/#4: TAILER, for real: each failing job's own lines by the markers, a skipped job's nothing, the summary not)
  {
    const dT = mkdtempSync(join(tmpdir(), "pretest-tailer-"));
    try {
      const script = join(dT, "fake.py");
      writeFileSync(script, ["print('::ci-local-job:: start a 0'); print('A_SKIPPED'); print('::ci-local-job:: end a 0 ok')",
        "print('::ci-local-job:: start b 0'); print('BAD_MARKER'); print('::ci-local-job:: end b 0 fail')",
        "print('::ci-local-job:: start c 0'); print('PASS_MARKER'); print('::ci-local-job:: end c 0 ok')",
        "print('::ci-local-job:: start d 1'); [print('noise', i) for i in range(100)]; print('FAILURE_MARKER'); print('::ci-local-job:: end d 1 fail')",
        "print('SUMMARY 1'); print('SUMMARY 2')", "import sys; sys.exit(3)", ""].join("\n"));
      const out = join(dT, "tails.json");
      const r = spawnSync("python3", ["-I", "-c", W.TAILER, out, "40", "8", "python3", script], { encoding: "utf8" });
      const k = JSON.parse(readFileSync(out, "utf8"));
      ok(r.status === 3 && r.stdout.includes("BAD_MARKER") && r.stdout.includes("SUMMARY 2"), "TAILER passes the output straight through and keeps the command's exit code (oneshot's lanes still see it)");
      ok(k.length === 2 && k[0].name === "b" && JSON.stringify(k[0].lines) === '["BAD_MARKER"]' && k[1].name === "d" && k[1].index === 1 && k[1].lines.length === 40 && k[1].lines.at(-1) === "FAILURE_MARKER" && !JSON.stringify(k).includes("SUMMARY") && !JSON.stringify(k).includes("PASS_MARKER"),
        `TAILER keeps only failing runs' own lines, the last 40, never another job's or the summary (${JSON.stringify(k).slice(0, 140)})`);
    // (Codex r2: output with no newline before the end marker stays the job's; a huge line streams in pieces within a memory cap)
    {
      const s2 = join(dT, "nonl.py");
      writeFileSync(s2, ["import sys", "print('::ci-local-job:: start b 0')", "sys.stdout.write('FAILURE_MARKER'); sys.stdout.flush()", "print('::ci-local-job:: end b 0 fail')", ""].join("\n"));
      const o2 = join(dT, "t2.json");
      spawnSync("python3", ["-I", "-c", W.TAILER, o2, "40", "8", "python3", s2], { encoding: "utf8" });
      const k2 = JSON.parse(readFileSync(o2, "utf8"));
      ok(k2.length === 1 && JSON.stringify(k2[0].lines) === '["FAILURE_MARKER"]', `output with no newline before the end marker is kept as the job's (${JSON.stringify(k2)})`);
      ok((statSync(o2).mode & 0o777) === 0o600, "the tailer's file is 0600 (its lines aren't redacted yet)");
      const s3 = join(dT, "huge.py");
      writeFileSync(s3, ["import sys", "print('::ci-local-job:: start c 0')", "chunk = 'x' * (1 << 20)", "for _ in range(256): sys.stdout.write(chunk)", "sys.stdout.write('\\n'); print('::ci-local-job:: end c 0 ok')", ""].join("\n"));
      const o3 = join(dT, "t3.json");
      const r3 = spawnSync("bash", ["-c", `ulimit -v 200000; exec python3 -I -c "$1" "${o3}" 40 8 python3 "${s3}" > /dev/null`, "x", W.TAILER], { encoding: "utf8" });
      ok(r3.status === 0 && existsSync(o3), `a 256 MB line passes through under a 200 MB address-space cap, the command's exit kept (${r3.status} ${String(r3.stderr).slice(-120)})`);
    }
    } finally { rmSync(dT, { recursive: true, force: true }); }
  }
  // (T2: the controller believes tails only in shape, re-redacts, drops all on anything off)
  const sh = { jobs: ["a", "b.0"], runs: { a: 1, "b.0": 1 } };
  ok(JSON.stringify(C.readTails({ a: ["x token=1"] }, sh)) === JSON.stringify({ a: ["x token=[redacted]"] }), "the controller re-redacts each tail line");
  ok(C.readTails({ a: ["Z".repeat(3000)] }, sh) === null, "a tail over 2 KB as sent is dropped, even if redaction would shrink it");
  ok(C.readTails({ a: ["x"] }, sh, new Set(["b.0"])) === null, "a tail for a unit that passed is dropped");
  for (const [what, v] of [["a foreign unit", { zz: ["x"] }], ["a non-array", { a: "x" }], ["a non-string line", { a: [1] }], ["too many lines", { a: Array(41).fill("x") }], ["an array", [["x"]]], ["over 2 KB", { a: ["y ".repeat(1500)] }]]) {
    ok(C.readTails(v, sh) === null, `tails with ${what} are dropped whole`);
  }
  // (heartbeat: integers only, at most 10 samples)
  const hb = (o) => Buffer.from(JSON.stringify(o));
  const good = { v: 1, min_avail_kb: 100, samples: [{ t: 1, avail_kb: 100, total_kb: 16000000, load100: 350, up_s: 60 }] };
  ok(JSON.stringify(C.readHeartbeat(hb(good))) === JSON.stringify({ min_avail_kb: 100, samples: good.samples }), "a heartbeat in its closed form is read");
  for (const [what, v] of [["a float", { ...good, min_avail_kb: 1.5 }], ["a string field", { ...good, samples: [{ ...good.samples[0], t: "1" }] }], ["11 samples", { ...good, samples: Array(11).fill(good.samples[0]) }], ["no version", { ...good, v: 2 }]]) {
    ok(C.readHeartbeat(hb(v)) === null, `a heartbeat with ${what} is dropped`);
  }
  ok(C.readHeartbeat(Buffer.from("not json")) === null && C.readHeartbeat(null) === null, "an unreadable heartbeat is none");
  ok(JSON.stringify(Object.keys(C.readHeartbeat(hb({ ...good, samples: [{ ...good.samples[0], extra: "x" }] })).samples[0])) === JSON.stringify(["t", "avail_kb", "total_kb", "load100", "up_s"]), "a sample's other fields are dropped");
  // (an exec that dies: the heartbeat fetched once, bounded, the type kept; the VM destroyed after; both in runs.jsonl only)
  let t2 = 0;
  const fetched = [];
  const vH = fakeVm({ exec: () => ({ code: null, timedOut: false }), fetch: (name, file) => { fetched.push(file); return file === "heartbeat.json" ? hb(good) : null; } });
  const lineH = await C.measurePr(vH, { pr: 7, master: M, head: H, tree: T, shards: [shard], repo: C.REPO, long: false, run: "7-r" }, () => t2);
  const rec = C.recorded(lineH);
  ok(fetched.filter((f) => f === "heartbeat.json").length === 2 && rec.worker_diag?.[0]?.heartbeat?.min_avail_kb === 100 && vH.live.size === 0, `an exec death fetches the heartbeat (each attempt), records it, and the VM is destroyed (${JSON.stringify(rec.worker_diag?.[0]).slice(0, 120)})`);
  ok(!("worker_diag" in lineH) && !JSON.stringify(lineH).includes("min_avail_kb"), "the line itself (what a check may post) carries no diagnostics");
  // (a heartbeat fetch that never answers ends within its bound, the VM destroyed)
  let t3 = 0;
  // (the test's clock moves only while the heartbeat is being fetched, by what each wait asks for)
  let fetchingHb = false;
  const waits = [];
  const vN = fakeVm({ exec: () => ({ code: null, timedOut: false }), fetch: () => { fetchingHb = true; return new Promise(() => {}); } });
  const rN = await Promise.race([C.runShard(vN, { ...base, deadline: 10 * 3600_000 }, () => t3, async (ms) => { if (fetchingHb) { waits.push(ms); t3 += Math.min(ms, C.HEARTBEAT_FETCH_MS); } }), new Promise((r) => setTimeout(() => r(null), 5000))]);
  ok(rN && rN.final.why === "exec" && vN.live.size === 0 && waits.includes(C.HEARTBEAT_FETCH_MS), `a heartbeat fetch that never answers is given up after its 20 s bound; the VM is destroyed (${rN?.final?.why}, waits ${waits.slice(0, 3)})`);
  // (Codex on #6334 #5: a worker killed (no result) has its heartbeat read too; #6: none is fetched past the budget)
  {
    const fetchedK = [];
    const vK = fakeVm({ exec: () => ({ code: 137 }), fetch: (name, file) => { fetchedK.push(file); return file === "heartbeat.json" ? hb(good) : null; } });
    const lK = await C.measurePr(vK, { pr: 7, master: M, head: H, tree: T, shards: [shard], repo: C.REPO, long: false, run: "7-r" }, () => 0);
    ok(fetchedK.includes("heartbeat.json") && JSON.stringify(C.recorded(lK).worker_diag ?? []).includes("min_avail_kb"), "a worker killed without a result: its heartbeat is read and recorded");
    let tD = 0;
    const fetchedD = [];
    const vD = fakeVm({ exec: () => { tD = 101; return { code: null, timedOut: false }; }, fetch: (name, file) => { fetchedD.push(file); return null; } });
    await C.runShard(vD, { ...base, deadline: 100 }, () => tD);
    ok(!fetchedD.includes("heartbeat.json") && vD.live.size === 0, `no heartbeat fetch is started past the budget; the VM is destroyed (${fetchedD})`);
  }
  // (the sampler: closed form, written as it runs, gone with its parent)
  const dH = mkdtempSync(join(tmpdir(), "pretest-hb-"));
  try {
    const path = join(dH, "heartbeat.json");
    const h = W.startHeartbeat(path, { every: 100, keep: 3 });
    await new Promise((r) => setTimeout(r, 700));
    h.stop();
    const got = C.readHeartbeat(readFileSync(path));
    ok(got && got.samples.length >= 1 && got.samples.length <= 3 && got.min_avail_kb > 0, `the sampler writes closed-form heartbeats, at most keep of them (${got?.samples.length})`);
  } finally { rmSync(dH, { recursive: true, force: true }); }
}

// ---- git: M in a bare repo, and the whole run end to end (the fake VM runs the real worker-run.mjs locally)
const dir = mkdtempSync(join(tmpdir(), "pretest-"));
try {
  const origin = join(dir, "origin");
  mkdirSync(join(origin, "scripts"), { recursive: true });
  mkdirSync(join(origin, ".github", "workflows"), { recursive: true });
  copyFileSync(join(root, "scripts", "ci-local.py"), join(origin, "scripts", "ci-local.py"));
  // (M's own wasm-fetch: here it records that it ran, with --force, in M's checkout)
  writeFileSync(join(origin, "scripts", "wasm-fetch.mjs"), "import { writeFileSync } from 'node:fs';\nif (process.env.PRETEST_WASM_FAIL) process.exit(3);\nwriteFileSync('fetched.txt', process.argv.slice(2).join(' '));\n");
  writeFileSync(join(origin, ".github", "workflows", "ci.yml"),
    "name: t\non: push\njobs:\n  good:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: test -f a.txt && test -f b.txt && test \"$PRETEST_MARK\" = from-image\n  bad:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: \"false\"\n  mac:\n    runs-on: macos-15\n    steps:\n      - run: \"false\"\n  gone:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: \"true\"\n  wasm-pins:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: \"false\"\n");
  writeFileSync(join(origin, "a.txt"), "base\n");
  writeFileSync(join(origin, "c.txt"), "base\n");
  git(origin, "init", "-q", "-b", "master");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "base");
  git(origin, "checkout", "-q", "-b", "pr");
  writeFileSync(join(origin, "b.txt"), "pr\n");
  // (the PR removes a job master's plan has: it's missing in the result, not an error)
  const wfPath = join(origin, ".github", "workflows", "ci.yml");
  writeFileSync(wfPath, readFileSync(wfPath, "utf8").replace(/  gone:\n(    .*\n|      .*\n)*/, ""));
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "pr");
  const head = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "-b", "conflicting", "master");
  writeFileSync(join(origin, "c.txt"), "theirs\n");
  git(origin, "commit", "-q", "-am", "c theirs");
  const conflicting = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "master");
  writeFileSync(join(origin, "c.txt"), "ours\n");
  git(origin, "commit", "-q", "-am", "c ours");
  const master = git(origin, "rev-parse", "HEAD");
  git(origin, "update-ref", "refs/pull/7/head", head);
  git(origin, "update-ref", "refs/pull/8/head", conflicting);

  const bare = join(dir, "bare.git");
  git(dir, "init", "-q", "--bare", bare);
  const f = C.fetchPr(bare, origin, 7);
  ok(f.master === master && f.head === head, "the bare repo fetches master and the PR's head by the PR's ref");
  const m = C.mergeTree(bare, master, head);
  const files = git(bare, "ls-tree", "--name-only", m.tree ?? "HEAD").split("\n");
  ok(m.tree && files.includes("a.txt") && files.includes("b.txt") && git(bare, "show", `${m.tree}:c.txt`) === "ours", "M is master plus the PR's change, as a tree, with nothing checked out");
  const f8 = C.fetchPr(bare, origin, 8);
  ok(C.mergeTree(bare, f8.master, f8.head).conflict === true, "a conflicting PR is a conflict, not an error");
  let threw = false;
  try { C.mergeTree(bare, "master", head); } catch { threw = true; }
  ok(threw, "M is computed only from full shas");
  // (Codex on #6431: with lanes the fetch, merge and plan run in a worker thread, the same functions, so this thread's
  //  timers (another lane's deadlines and cleanup) keep running; the answers are the same as on this thread)
  {
    const conflictT = await C.prepareInThread({ bare, repo: origin, masterCheckout: join(dir, "no-checkout"), long: false, shards: null, pr: 8, expect: null });
    ok(conflictT.m?.conflict === true && conflictT.shards === null && conflictT.got?.head === f8.head, `in the thread: a conflicting PR is a conflict, as on this thread (${JSON.stringify(conflictT.m)})`);
    const movedT = await C.prepareInThread({ bare, repo: origin, masterCheckout: join(dir, "no-checkout"), long: false, shards: null, pr: 7, expect: "f".repeat(40) });
    ok(movedT.moved === true && movedT.got?.head === head, "in the thread: a head that isn't the one chosen is reported moved");
    let ticks = 0;
    const iv = setInterval(() => { ticks++; }, 2);
    const errT = await C.prepareInThread({ bare, repo: join(dir, "no-such-origin"), masterCheckout: join(dir, "no-checkout"), long: false, shards: null, pr: 7, expect: null });
    clearInterval(iv);
    ok(/fetch of PR 7 failed/.test(errT.error ?? "") && ticks >= 3, `in the thread: a failed fetch is an error, and this thread's timers ran meanwhile (${ticks} ticks)`);
    const src = readFileSync(join(root, "ci", "pretest", "controller.mjs"), "utf8");
    ok(/if \(typeof a\.prep === "function"\) \{\s*const r = await prepareInThread\(/.test(src) && /new Worker\(PREP_THREAD, \{ eval: true/.test(src), "main() runs a lane's prep in the worker thread");
  }

  // (a replay, --pins: the head and base GitHub tested, fetched by their own shas even after the PR and master moved on;
  //  the merge must give GitHub's tree; record only, never posted; each line carries the list's sha256: the security review and the Codex review's
  //  conditions, Dec 10)
  {
    const oldBase = git(origin, "rev-parse", "master~1"), oldHead = head;
    const pf = C.fetchPr(bare, origin, 7, { head: oldHead, base: oldBase });
    ok(pf.master === oldBase && pf.head === oldHead, "a pinned PR is fetched at its pinned head and base, not master's current sha");
    let pthrew = "";
    try { C.fetchPr(bare, origin, 7, { head: "a".repeat(40), base: oldBase }); } catch (e) { pthrew = String(e.message); }
    ok(/pinned head and base failed|came back different/.test(pthrew), `a pin naming a sha the repository doesn't have is an error (${pthrew.slice(0, 80)})`);
    const goodTree = C.mergeTree(bare, oldBase, oldHead).tree;
    const pinsF = join(dir, "pins.jsonl");
    writeFileSync(pinsF, JSON.stringify({ pr: 7, head: oldHead, base: oldBase, tree: goodTree }) + "\n" + JSON.stringify({ pr: 9, head: oldHead, base: oldBase, tree: "b".repeat(40) }) + "\n");
    const rp = C.readPins(pinsF);
    ok(rp.pins.size === 2 && rp.pins.get(7).tree === goodTree && /^[0-9a-f]{64}$/.test(rp.sha256), "the replay list: each PR's head, base and tree, and the file's sha256");
    const bad = (body) => { const f = join(dir, "pins-bad.jsonl"); writeFileSync(f, body); try { C.readPins(f); return false; } catch { return true; } };
    ok(bad("") && bad("{}\n") && bad(JSON.stringify({ pr: 7, head: oldHead, base: oldBase }) + "\n") && bad([7, 7].map((pr) => JSON.stringify({ pr, head: oldHead, base: oldBase, tree: goodTree })).join("\n")), "an empty list, a line without a tree, or a PR twice is refused");
    const base3 = ["--bare", "b", "--master-checkout", "m", "--out", "o"];
    const pa = C.parseArgs(["--pins", pinsF, ...base3]);
    ok(pa.prs.join() === "7,9" && pa.pinsSha256 === rp.sha256 && pa.pinned.get(9).tree === "b".repeat(40), "--pins gives the PRs, in the list's order");
    const refuses = (extra) => { try { C.parseArgs(["--pins", pinsF, ...base3, ...extra]); return false; } catch { return true; } };
    ok(refuses(["--prs", "7"]) && refuses(["--post", "--app-id", "123456"]), "--pins takes no --prs, and is record only: no --post");
    // (through main: PR 9's tree isn't the merge's, so it's an error line, never run; PR 7 is measured; neither posted)
    const outR = join(dir, "replay.jsonl");
    let posted = 0;
    const rvm = fakeVm({ create: () => { throw new Error("no VMs in this test"); } });
    await C.main({ prs: [7, 9], pinned: rp.pins, pinsSha256: rp.sha256, bare, masterCheckout: join(dir, "replay-checkout"), out: outR, shards: 1, repo: origin, long: false }, rvm, () => {}, Date.now, undefined, () => true, async () => { posted++; });
    const lines = readFileSync(outR, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const l9 = lines.find((l) => l.pr === 9), l7 = lines.find((l) => l.pr === 7);
    ok(l9?.outcome === "error" && /isn't the tree GitHub tested/.test(l9.detail) && l9.replay?.pins_sha256 === rp.sha256, `a replay whose merge isn't GitHub's tree is an error line, not measured (${JSON.stringify(l9).slice(0, 160)})`);
    ok(l7 && l7.head === oldHead && l7.master === oldBase && l7.replay?.pins_sha256 === rp.sha256, `a replay's line names its pinned head and base and its list (${JSON.stringify(l7).slice(0, 160)})`);
    ok(posted === 0, "a replay posts nothing");
    // (the same through the lanes' path, a prep function: the fetch, merge and tree check run in PREP_THREAD (the test review on
    //  #9917): PR 9's wrong tree is an error line there too, with no VM made)
    const outT = join(dir, "replay-thread.jsonl");
    const rvmT = fakeVm({ create: () => { throw new Error("no VMs in this test"); } });
    await C.main({ prs: [9], pinned: rp.pins, pinsSha256: rp.sha256, bare, masterCheckout: join(dir, "replay-checkout"), out: outT, shards: 1, repo: origin, long: false, prep: (fn) => fn() }, rvmT, () => {}, Date.now, undefined, () => true, null);
    const lT = JSON.parse(readFileSync(outT, "utf8").trim().split("\n").pop());
    ok(lT.outcome === "error" && /isn't the tree GitHub tested/.test(lT.detail) && lT.replay?.pins_sha256 === rp.sha256 && rvmT.calls.length === 0, `in the prep thread too: a replay whose merge isn't GitHub's tree is an error line, no VM (${JSON.stringify(lT).slice(0, 140)})`);
  }
  // (--base: any run's base is a parameter, master by default: another branch or an exact sha (William, Dec 9))
  {
    const older = git(origin, "rev-parse", "master~1");
    git(origin, "update-ref", "refs/heads/ci-test-master", older);
    const fb = C.fetchPr(bare, origin, 7, null, "ci-test-master");
    ok(fb.master === older && fb.head === head, "--base a branch: the PR is merged onto that branch's commit");
    const fs = C.fetchPr(bare, origin, 7, null, older);
    ok(fs.master === older, "--base an exact sha: fetched as itself");
    ok(C.fetchPr(bare, origin, 7).master === master, "no --base: master, as before");
    const badBase = (b) => { try { C.baseRefspec(b); return false; } catch { return true; } };
    ok(["-x", "refs/heads/master", "a..b", "a//b", "x/", "", "a b", ".hidden", "HEAD"].every(badBase) && !badBase("ci-test-master") && !badBase("feature+ci") && !badBase(older), "--base takes a full sha or a branch name exactly as git accepts one (feature+ci yes, .hidden no), nothing else");
    const b3 = ["--prs", "7", "--bare", "b", "--master-checkout", "m", "--out", "o"];
    ok(C.parseArgs(b3).base === "master" && C.parseArgs([...b3, "--base", "ci-test-master"]).base === "ci-test-master", "--base defaults to master");
    const refusesB = (extra) => { try { C.parseArgs([...b3, ...extra]); return false; } catch { return true; } };
    ok(refusesB(["--base", "-rf"]) && refusesB(["--base", "ci-test-master", "--post", "--app-id", "123456"]), "a bad --base is refused before anything runs; a non-master base is record only (no --post)");
  }

  // the warm clone a worker's image has, at an older master, with an untracked file in it; each fake VM gets its own
  // copy of it, and its own result.json (VMs share nothing), and runs worker-run here
  const image = join(dir, "image");
  git(dir, "clone", "-q", origin, image);
  git(image, "checkout", "-q", "--detach", `${master}~1`);
  writeFileSync(join(image, "stray.txt"), "left by the image\n");
  const disk = (name) => join(dir, "vms", name);
  const envFile = join(dir, "env.json");
  writeFileSync(envFile, JSON.stringify({ PRETEST_MARK: "from-image" }));
  const localVm = () => fakeVm({
    exec: (name, argv) => {
      if (!existsSync(disk(name))) {
        mkdirSync(disk(name), { recursive: true });
        spawnSync("cp", ["-a", image, join(disk(name), "repo")]);
      }
      const args = argv.map((x) => (x === C.RESULT ? join(disk(name), "result.json") : x));
      return { code: spawnSync("node", [workerPath, ...args, "--dir", join(disk(name), "repo"), "--env", envFile], { encoding: "utf8" }).status };
    },
    fetch: (name, file) => (existsSync(join(disk(name), file)) ? readFileSync(join(disk(name), file)) : null),
  });

  const out = join(dir, "runs.jsonl");

  const checkout = join(dir, "master-checkout");
  git(dir, "clone", "-q", origin, checkout);
  writeFileSync(join(checkout, "stray.py"), "# left from an earlier checkout\n");
  const vm = localVm();
  const args = { prs: [7, 8], bare, masterCheckout: checkout, out, shards: 2, repo: origin, long: false };
  for (const [what, pf] of [["a failed preflight", () => false], ["a preflight that answers anything but true", () => 1], ["a preflight that throws", () => { throw new Error("x"); }]]) {
    let refused = false;
    try { await C.main(args, vm, () => {}, Date.now, undefined, pf); } catch { refused = true; }
    ok(refused && vm.calls.length === 0 && !existsSync(out), `${what}: the controller refuses to start, and no VM is made`);
  }
  let preflights = 0;
  await C.main(args, vm, () => {}, Date.now, undefined, () => (preflights++, true));
  ok(preflights === 1, "the preflight runs once, at the start");
  {
    // (#6275, Codex on #11097 #3: a green PR whose shards each ran 100 min, far over their planned weights (at most 45),
    //  logs each shard over its plan, by main() itself)
    const start = Date.now();
    let t = start;
    const byName = new Map();
    const gv = fakeVm({
      exec: (name, argv) => { byName.set(name, argv); t = Math.max(t, start + 100 * 60_000); return { code: 0 }; },
      fetch: (name) => {
        const argv = byName.get(name);
        const jobs = argv.flatMap((x, i) => (argv[i - 1] === "--jobs" ? x.split(",") : []));
        return Buffer.from(JSON.stringify({ v: 1, tree: argv[argv.indexOf("--tree") + 1], error: null, failed: false, jobs: jobs.map((n) => ({ name: n, ok: true, seconds: 5 })) }));
      },
    });
    const said = [];
    const outG = join(dir, "runs-over.jsonl");
    await C.main({ ...args, prs: [7], out: outG }, gv, (l) => said.push(l), () => t, undefined, () => true);
    const lineG = JSON.parse(readFileSync(outG, "utf8").trim());
    const overSaid = said.filter((l) => /^PR 7: shard \d ran 100 min, over its planned weight of [0-9.]+ GitHub-min/.test(l));
    ok(lineG.outcome === "green" && lineG.over_weight?.length === lineG.shards.length && overSaid.length === lineG.shards.length,
      `a green PR's run logs each shard over its plan (${lineG.outcome}, ${JSON.stringify(lineG.over_weight)}, ${overSaid.length} lines)`);
  }
  {
    const out2 = join(dir, "runs-rights.jsonl");
    const rv = fakeVm({ create: () => { throw vmError("rights"); } });
    let stopped = false;
    try { await C.main({ ...args, prs: [7, 7], out: out2 }, rv, () => {}, Date.now, undefined, () => true); } catch { stopped = true; }
    const ls = readFileSync(out2, "utf8").trim().split("\n");
    ok(stopped && ls.length === 1 && JSON.parse(ls[0]).outcome === "rights", "a refusal of rights is recorded, and the controller stops before the next PR");
  }
  {
    const out3 = join(dir, "runs-moved.jsonl");
    const mv = localVm();
    const posted = [];
    await C.main({ ...args, prs: [7], out: out3, expect: new Map([[7, "0".repeat(40)]]) }, mv, () => {}, Date.now, undefined, () => true, async (l) => posted.push(l));
    ok(!existsSync(out3) && mv.calls.length === 0 && posted.length === 0, "a head the service chose that the PR no longer points at: nothing run, written or posted");
    const out4 = join(dir, "runs-nofetch.jsonl");
    const posted4 = [];
    const wrote = await C.main({ ...args, prs: [99], out: out4, expect: new Map([[99, "9".repeat(40)]]) }, localVm(), () => {}, Date.now, undefined, () => true, async (l) => posted4.push(l));
    const l4 = JSON.parse(readFileSync(out4, "utf8").trim());
    ok(wrote === 1 && l4.outcome === "error" && l4.head === "9".repeat(40) && l4.chosen === true && posted4.length === 0,
      "a chosen head whose fetch failed is written with that head (so the try counts against its limit), never posted");
  }
  const lines = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const l7 = lines[0];
  ok(lines.length === 2 && l7.pr === 7 && l7.master === master && l7.head === head && l7.tree === m.tree, "a line per PR, with the master and head it chose and the tree it merged");
  ok(l7.outcome === "red" && l7.jobs.good === "pass" && l7.jobs.bad === "fail" && !("wasm-pins" in l7.jobs) && l7.shards.length === 2,
    "end to end: the worker built M and ran each shard's jobs with the image's environment; M's file from the PR is there (good passes), bad fails, wasm-pins isn't run");
  ok(l7.jobs.gone === "missing" && !("mac" in l7.jobs), "a job the PR removed is missing (red), and a job on another platform's runner (macOS) isn't planned");
  ok(!existsSync(join(checkout, "stray.py")), "the controller's master checkout is cleaned: nothing left from before can shadow master's files");
  ok(lines[1].pr === 8 && lines[1].outcome === "conflict" && !vm.calls.some((c) => c[0] === "create" && String(c[1]).startsWith("8-")), "a conflicting PR is recorded as a conflict, and no VM is made for it");
  ok(vm.live.size === 0, "every VM made is destroyed");
  const vm0 = vm.calls.find((c) => c[0] === "create" && c[2] === "0");
  const warm = join(disk(`pretest-w-${vm0[1]}-0`), "repo");
  const result = join(disk(`pretest-w-${vm0[1]}-0`), "result.json");
  const w = JSON.parse(readFileSync(result, "utf8"));
  const parents = git(warm, "log", "-1", "--format=%P", w.commit);
  ok(w.v === 1 && w.tree === m.tree && parents === `${master} ${head}` && git(warm, "rev-parse", "HEAD") === w.commit && !existsSync(join(warm, "stray.txt")), "the worker checked out M as a commit of master and head, over the warm clone, untracked files gone");
  ok(readFileSync(join(warm, "fetched.txt"), "utf8") === "--force", "the worker fetched the modules M's own pins name (wasm-fetch --force, in M)");
  ok(Array.isArray(w.absent), "the result names the jobs M's workflow no longer has");
  ok((statSync(result).mode & 0o777) === 0o644 && !existsSync(result + ".tmp"), "result.json is 0644 and written whole (no temporary file left)");

  // the worker's own checks
  const runWorker = (args) => spawnSync("node", [workerPath, ...args], { encoding: "utf8" });
  rmSync(result, { force: true });
  const bad = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", "f".repeat(40), "--jobs", "good", "--out", result, "--dir", warm]);
  const wb = JSON.parse(readFileSync(result, "utf8"));
  ok(bad.status === 1 && wb.error === "tree_mismatch" && wb.tree === m.tree && wb.jobs.length === 0, "a worker whose M isn't the controller's tree runs nothing, and says so");
  const cf = runWorker(["--repo", origin, "--master", master, "--head", conflicting, "--tree", m.tree, "--jobs", "good", "--out", result, "--dir", warm]);
  ok(cf.status === 1 && JSON.parse(readFileSync(result, "utf8")).error === "conflict", "a worker given a conflicting pair reports a conflict");
  const ba = runWorker(["--repo", origin, "--master", "main", "--head", head, "--tree", m.tree, "--jobs", "good", "--out", result, "--dir", warm]);
  ok(ba.status === 2 && JSON.parse(readFileSync(result, "utf8")).error === "bad_args", "a worker given a branch name rather than a sha refuses, and says so");
  const two = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good", "--jobs", "bad", "--out", result, "--dir", warm, "--env", envFile]);
  const wt = JSON.parse(readFileSync(result, "utf8"));
  ok(two.status === 1 && wt.jobs.map((j) => `${j.name}:${j.ok}`).join() === "good:true,bad:false", "repeated --jobs are one list, in order");
  for (const [what, text] of [["a number", '{"PATH": 1}'], ["a lowercase name", '{"path": "/bin"}'], ["an array", '["PATH"]'], ["not JSON", "{"]]) {
    writeFileSync(join(dir, "bad-env.json"), text);
    const be = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good", "--out", result, "--dir", warm, "--env", join(dir, "bad-env.json")]);
    ok(be.status === 1 && JSON.parse(readFileSync(result, "utf8")).error === "env", `an image environment with ${what} is refused before anything runs, and said so`);
  }
  writeFileSync(join(dir, "fail-env.json"), JSON.stringify({ PRETEST_WASM_FAIL: "1" }));
  const wfail = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good", "--out", result, "--dir", warm, "--env", join(dir, "fail-env.json")]);
  const wfr = JSON.parse(readFileSync(result, "utf8"));
  ok(wfail.status === 1 && wfr.error === "wasm_fetch" && wfr.jobs.length === 0, "a worker whose module fetch fails runs no job, and says so (infra for the controller)");
  const bj = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good;rm -rf /", "--out", result, "--dir", warm]);
  ok(bj.status === 2, "a worker given a job list that isn't names refuses");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// the image builder boots ONE named base image (pretest-base-*), never the family: a family is chosen freely when an
// image is made and IAM conditions see only names (the security review's C1 on pretest-ops-setup.sh)
{
  const b = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "ci", "pretest", "image", "build.sh"), "utf8");
  ok(!/--image-family/.test(b) && /--image="\$BASE_IMAGE"/.test(b) && b.includes("^pretest-base-[a-z0-9-]+$") && b.indexOf("BASE_IMAGE=") < b.indexOf("compute instances create"),
    "build.sh: the builder boots --image=<a pretest-base-* name>, resolved and checked before the create, never --image-family");
}
// ...and by behavior (Codex on #3791): build.sh against a stub gcloud that logs every call. A family whose newest
// image isn't pretest-base-* stops the bake before ANY create or delete; a pretest-base-* one is the create's --image
{
  const here = dirname(fileURLToPath(import.meta.url));
  const d = mkdtempSync(join(tmpdir(), "pretest-build-"));
  const log = join(d, "calls.log");
  const stub = join(d, "gcloud");
  // (the log's path reaches the stub through the environment, never pasted into its source: a TMPDIR holding "$" or a
//  quote must not change what the stub runs; Codex on #3791)
  writeFileSync(stub, '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$STUB_LOG"\ncase "$*" in *describe-from-family*) printf \'%s\\n\' "$BASE";; *"instances create"*) exit 1;; esac\nexit 0\n', { mode: 0o755 });
  const run = (base) => {
    writeFileSync(log, "");
    const r = spawnSync("bash", [join(here, "..", "ci", "pretest", "image", "build.sh"), "a".repeat(40)], {
      env: { ...process.env, PATH: `${d}:${process.env.PATH}`, STUB_LOG: log, BASE: base, PROJECT_ID: "p", DRY_RUN: "0", BAKE_MINUTES: "0" }, encoding: "utf8", timeout: 20000 });
    return { status: r.status, calls: readFileSync(log, "utf8").trim().split("\n").filter(Boolean) };
  };
  for (const evil of ["pretest-img-example", "", "Pretest-base-x", "pretest-base-x;rm"]) {
    const r = run(evil);
    ok(r.status === 1 && r.calls.length === 1 && /describe-from-family pretest-base/.test(r.calls[0]),
      `build.sh: a family resolving to '${evil}' stops after the lookup, with no create and no delete`);
  }
  const good = run("pretest-base-20261204");
  const create = good.calls.find((c) => /instances create/.test(c)) ?? "";
  ok(/--image=pretest-base-20261204 /.test(create) && !/--image-family/.test(create) && good.calls.indexOf(create) === 1,
    "build.sh: a pretest-base-* image is the create's --image, right after the lookup");
  rmSync(d, { recursive: true, force: true });
}

// ---- what a GCP refusal names, by allowlist (vm.mjs gcpWhy; Codex on #4644: no set of patterns can show free text free
// of credentials, so none of it is shown): its status and reasons, permission names and resource paths; the rest omitted
{
  const said = (message, reason = "forbidden") => ({ status: 403, json: { error: { code: 403, status: "PERMISSION_DENIED", message, errors: [{ reason }] } } });
  const perm = gcpWhy(said("Required 'compute.images.list' permission for 'projects/sagebrush-pretest'"));
  ok(perm === "PERMISSION_DENIED forbidden; compute.images.list; [rest omitted]", `the permission a refusal names is shown, with its status and reason (${perm})`);
  const path = gcpWhy(said("Required 'compute.instances.create' permission for 'projects/sagebrush-pretest/zones/us-central1-a/instances/pretest-w-preflight-1'"));
  ok(path.includes("compute.instances.create; projects/sagebrush-pretest/zones/us-central1-a/instances/pretest-w-preflight-1"), `and the resource path it names (${path})`);
  const image = gcpWhy(said("The resource 'projects/sagebrush-pretest/global/images/pretest-img-20261206-d76abe41' is not ready", "resourceNotReady"));
  ok(image.includes("projects/sagebrush-pretest/global/images/pretest-img-20261206-d76abe41"), `an image's whole name is shown, never masked (${image})`);
  ok(gcpWhy({ status: 403, json: {} }) === "" && gcpWhy(undefined) === "" && gcpWhy({ json: { error: { message: { toString: 0 }, errors: "x", status: "not ok" } } }) === "", "no error, or one of the wrong shape: nothing");
  ok(gcpWhy(said("")) === "PERMISSION_DENIED forbidden", "no message: the status and reason, nothing omitted");
  ok(gcpWhy(said("x", "quota exceeded; rm -rf")) === "PERMISSION_DENIED; [rest omitted]" && safeWord("bad reason!") === "[omitted]" && safeWord("forbidden") === "forbidden", "a reason that isn't one word is left out");
  // (every credential shape, the two Codex found included: none of its characters is shown)
  const key = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => (i === 15 ? 252 : 7))).toString("base64");
  const jwt = Buffer.from(' {"alg":"none"}').toString("base64url") + "." + Buffer.from(' {"sub":"me"}').toString("base64url") + ".";
  const shapes = { "a standard Base64 key": `key ${key} here`, "a JWT whose JSON begins with a space": `assertion ${jwt}`, "a Bearer value": "Authorization: Bearer sk-abc123DEF456", "an OAuth token": "token ya29.a0AfB_byC-1234567890abc", "a GitHub token": "ghp_0123456789abcdefAB", "a key in a URL": "https://user:p4ssw0rd@example.com/x" };
  for (const [what, text] of Object.entries(shapes)) {
    const out = gcpWhy(said(`refused: ${text}`));
    ok(out === "PERMISSION_DENIED forbidden; [rest omitted]", `${what}: not shown (${out})`);
  }
  // (a path or permission look-alike carrying anything but its safe characters is left out too)
  const odd = gcpWhy(said("projects/sagebrush-pretest/zones/us-central1-a/instances/x?token=abc projects/sagebrush-pretest/global/images/IMG"));
  ok(!odd.includes("token") && !odd.includes("IMG") && !odd.includes("projects/"), `a path with a query or capitals is left out (${odd})`);
  ok(clean("a\nb\tc\u0000d\u00e9") === "a b cd" && clean("abcd", 2).length <= 2 && clean({ toString: 0 }) === "" && clean("y".repeat(300)).length === 200, "clean (the controller's own words): printable only, clipped");
  const pf = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../ci/pretest/preflight.mjs"), "utf8");
  ok(/\$\{pass \? "" : said\(r\)\}/.test(pf) && (pf.match(/said\(r\)/g) ?? []).length === 4 && /operation: HTTP \$\{r\.status\}\$\{said\(r\)\}/.test(pf) && /INFO 6\..*said\(r\)/.test(pf) && /INFO family .*said\(r\)/.test(pf) && /safeWord\(String\(r\.json\?\.error\?\.errors/.test(pf), "the preflight prints the allowlisted refusal on FAIL, on an unreadable operation and on its two INFO refusals, never on a PASS, and its reason only as a word");
}

// ---- the preflight's check 5 waits for GCP's refusal (Dec 6: an insert from debian-cloud is ACCEPTED (200) and refused
// in its operation by compute.trustedImageProjects; the old check deleted at once, cancelling every insert unrefused)
{
  const P = "projects/sagebrush-pretest", Z = "us-central1-a", TRUSTED = "constraints/compute.trustedImageProjects";
  const refusedOp = { status: "DONE", error: { errors: [{ code: "CONDITION_NOT_MET", message: `Constraint ${TRUSTED} violated for project sagebrush-pretest. Use of images from project debian-cloud is prohibited.` }] } };
  // (a fake Compute API: checks 1-3 and 4 refused as designed; check 5 as `five` says; every call recorded)
  const fake = (five = {}) => {
    const calls = [], vms = new Map(), posts = [];
    let polls = 0, cancelled = false;
    const api = async (method, path, body) => {
      calls.push(`${method} ${path}`);
      if (method === "POST") posts.push(body);
      const name = (path.match(/\/instances\/(pretest-w-preflight-[01])$/) ?? [])[1];
      if (method === "POST" && path === `/zones/${Z}/instances`) {
        if (calls.filter((c) => c === `POST /zones/${Z}/instances`).length === 1) return five.four ?? { status: 403, json: { error: { message: `Required 'compute.images.useReadOnly' permission for '${P}/global/images/pretest-base-20261204'`, errors: [{ reason: "forbidden" }] } } };
        if (five.insertByType) { const x = five.insertByType(String(body?.machineType ?? "").split("/").pop()); if (x) return x; }
        if (five.insert) return five.insert;
        if (!five.noVm) vms.set("pretest-w-preflight-1", five.vmStatus ?? "PROVISIONING");
        return { status: 200, json: { name: "operation-123-abc", status: "RUNNING" } };
      }
      if (method === "GET" && name) return vms.has(name) ? { status: 200, json: { status: vms.get(name) } } : { status: 404, json: {} };
      if (method === "DELETE" && name) { if (!five.stuck) { vms.delete(name); cancelled = true; } return { status: vms.has(name) || !five.noVm ? 200 : 404, json: {} }; }
      if (method === "GET" && path.startsWith(`/zones/${Z}/disks/`)) return five.disk ?? { status: 404, json: {} };
      if (method === "GET" && five.extraOp && path === `/zones/${Z}/operations/operation-first-type`) return { status: 200, json: five.extraOp };
      if (method === "GET" && path === `/zones/${Z}/operations/operation-123-abc`) {
        polls++;
        if (five.opThrows && polls <= five.opThrows) throw new TypeError("fetch failed");
        if (five.opAlwaysThrows) throw new TypeError("fetch failed");
        if (cancelled && five.op === "never") return { status: 200, json: { status: "DONE", error: { errors: [{ code: "OPERATION_CANCELED_BY_USER" }] } } };
        if (five.op403) return { status: 403, json: { error: { message: `Required 'compute.zoneOperations.get' permission for '${P}'`, errors: [{ reason: "forbidden" }] } } };
        if (five.appearsBetween && !vms.has(five.appearsBetween) && !cancelled) { vms.set(five.appearsBetween, "RUNNING"); return { status: 200, json: { status: "DONE" } }; }
        if ((polls < 3 && !five.opNow) || five.op === "never") return { status: 200, json: { status: "RUNNING" } };
        const done = five.op ?? refusedOp;
        if (done === refusedOp || done.error) vms.delete("pretest-w-preflight-1");
        return { status: 200, json: done };
      }
      if (method === "GET" && path.startsWith("/regions/")) return { status: 403, json: {} };
      if (method === "GET" && path.startsWith("/global/images") && path.includes("pretest-base")) {
        if (typeof five.baseList === "function") return five.baseList(path);
        // (unsorted on purpose: the check must pick the newest READY one itself)
        return five.baseList ?? { status: 200, json: { items: [{ name: "pretest-base-20261101", status: "READY", creationTimestamp: "2026-11-01T00:00:00Z" }, { name: "pretest-base-20261204", status: "READY", creationTimestamp: "2026-12-04T00:31:35Z" }, { name: "pretest-base-20261205", status: "PENDING", creationTimestamp: "2026-12-05T00:00:00Z" }] } };
      }
      if (method === "GET" && path.startsWith("/global/images")) return { status: 200, json: { items: [{ name: "pretest-img-x", status: "READY" }] } };
      return { status: 403, json: { error: { errors: [{ reason: "forbidden" }] } } };
    };
    return { api, calls, posts };
  };
  const run = async (five, waitMs = 20_000) => {
    const out = [], f = fake(five);
    // (a fake clock: sleeps advance it, and an operation read takes five.lag ms of it)
    let t = 0;
    const api = async (m, path, b) => { if (five.lag && path.includes("/operations/")) t += five.lag; return f.api(m, path, b); };
    const okAll = await preflight({ api, sleep: async (ms) => { t += ms; }, now: () => t, print: (l) => out.push(l), zone: Z, waitMs });
    return { okAll, out, calls: f.calls, posts: f.posts, five: out.find((l) => /^(PASS|FAIL) 5\. /.test(l)) ?? "", left: out.find((l) => l.startsWith("  !!")) };
  };
  // (Codex on #6508: a stockout of the first worker type moves check 5 to the next type, as vm.mjs does; only the
  //  policy refusal passes; a stockout on every type, or any other refusal, is a FAIL)
  {
    const stockout = { status: 503, json: { error: { errors: [{ reason: "ZONE_RESOURCE_POOL_EXHAUSTED_WITH_DETAILS" }] } } };
    const { DEFAULTS: D } = await import("../ci/pretest/vm.mjs");
    const s1 = await run({ insertByType: (type) => (type === D.types[0] ? stockout : null) });
    ok(/^PASS 5\./.test(s1.five) && s1.okAll && s1.out.some((l) => l.startsWith(`INFO 5. ${D.types[0]} out of spot capacity`)) && s1.posts.filter((b) => b?.name === "pretest-w-preflight-1").map((b) => b.machineType.split("/").pop()).join() === `${D.types[0]},${D.types[1]}`,
      `check 5: the first type out of capacity, the next tried, and the policy refusal passes, as does the preflight (${s1.five.slice(0, 60)})`);
    const s2 = await run({ insertByType: () => stockout });
    ok(/^FAIL 5\./.test(s2.five) && !s2.okAll, `check 5: every type out of capacity is a FAIL (${s2.five.slice(0, 60)})`);
    // (Codex's final round: a 429 POOL_CAPACITY_INSUFFICIENT on the first type is capacity too: the next type is tried)
    const s4 = await run({ insertByType: (type) => (type === D.types[0] ? { status: 429, json: { error: { errors: [{ reason: "POOL_CAPACITY_INSUFFICIENT" }] } } } : null) });
    ok(/^PASS 5\./.test(s4.five) && s4.okAll, `check 5: a 429 POOL_CAPACITY_INSUFFICIENT on the first type moves to the next, which passes, as does the preflight (${s4.five.slice(0, 50)})`);
    // (Codex's backlog: a stockout in the first type's OPERATION, then the policy refusal on the next: PASS, and the
    //  preflight passes on that check)
    const s5 = await run({ insertByType: (type) => (type === D.types[0] ? { status: 200, json: { name: "operation-first-type" } } : null), extraOp: { status: "DONE", error: { errors: [{ code: "ZONE_RESOURCE_POOL_EXHAUSTED_WITH_DETAILS", message: "no capacity" }] } } });
    ok(/^PASS 5\./.test(s5.five) && s5.okAll && !s5.out.some((l) => /^FAIL 5\./.test(l)), `check 5: the first type's operation out of capacity, then the policy refusal on the next: PASS, no FAIL line, and the preflight passes (${s5.five.slice(0, 50)})`);
    const s3 = await run({ insertByType: (type) => (type === D.types[0] ? { status: 403, json: { error: { errors: [{ reason: "QUOTA_EXCEEDED" }] } } } : null) });
    ok(/^FAIL 5\./.test(s3.five) && s3.posts.filter((b) => b?.name === "pretest-w-preflight-1").length === 1, "check 5: any other refusal of the first type is a FAIL at once, no next type");
  }
  let r = await run({});
  ok(r.okAll && r.five.startsWith("PASS 5.") && r.five.includes(`its operation failed: CONDITION_NOT_MET; ${TRUSTED}`) && !r.left, `refused in its operation, the constraint named: PASS (${r.five})`);
  ok(r.calls.indexOf(`GET /zones/${Z}/operations/operation-123-abc`) < r.calls.indexOf(`DELETE /zones/${Z}/instances/pretest-w-preflight-1`) || !r.calls.includes(`DELETE /zones/${Z}/instances/pretest-w-preflight-1`), "the check waits for the operation before it deletes anything");
  ok(!r.five.includes("prohibited") && !r.five.includes("debian-cloud is"), "the operation's free text is never printed, only its code and the constraint's name");
  r = await run({ op: { status: "DONE" } });
  ok(!r.okAll && r.five.startsWith("FAIL 5.") && r.five.includes("the insert succeeded") && r.calls.includes(`DELETE /zones/${Z}/instances/pretest-w-preflight-1`) && !r.left, `the insert went through: FAIL, and the VM is deleted (${r.five})`);
  r = await run({ vmStatus: "RUNNING" });
  ok(!r.okAll && r.five.includes("the VM is RUNNING") && !r.left, `a VM that boots: FAIL at once (${r.five})`);
  const DEB = "https://www.googleapis.com/compute/v1/projects/debian-cloud/global/images/debian-12-bookworm-v20261201";
  r = await run({ disk: { status: 200, json: { status: "READY", sourceImage: DEB } } });
  ok(!r.okAll && r.five.includes("its boot disk was made from a foreign image (READY)"), `a READY boot disk from the foreign image: FAIL (${r.five})`);
  // (Dec 6, ctl-1: the disk record is CREATING as soon as the insert is accepted; the policy refuses it after)
  r = await run({ disk: { status: 200, json: { status: "CREATING", sourceImage: DEB } } });
  ok(r.okAll && r.five.startsWith("PASS 5.") && r.five.includes(`its operation failed: CONDITION_NOT_MET; ${TRUSTED}`), `a CREATING foreign disk, then the named refusal: PASS (${r.five})`);
  r = await run({ disk: { status: 200, json: { status: "CREATING", sourceImage: DEB } }, op: "never" }, 10_000);
  ok(!r.okAll && r.five.includes("no answer within 10 s"), `a foreign disk CREATING until the deadline: FAIL (${r.five})`);
  r = await run({ op: { status: "DONE", error: { errors: [{ code: "ZONE_RESOURCE_POOL_EXHAUSTED", message: "no capacity" }] } } });
  // (a stockout in every type's operation: each type tried in turn, and still a FAIL (Codex on #6508: it proves nothing))
  ok(!r.okAll && r.five.includes("failed for capacity") && r.out.filter((l) => /^INFO 5\. .* out of spot capacity/.test(l)).length === 2, `an operation's stockout proves nothing, on every type: FAIL (${r.five})`);
  r = await run({ op: { status: "DONE", error: { errors: [{ code: "QUOTA_EXCEEDED", message: "no quota" }] } } });
  ok(!r.okAll && r.five.includes("for another reason: QUOTA_EXCEEDED"), `an unnamed failure proves nothing: FAIL (${r.five})`);
  r = await run({ op403: true });
  ok(!r.okAll && r.five.includes("the insert's operation: HTTP 403") && r.five.includes("compute.zoneOperations.get"), `an unreadable operation: FAIL, naming the missing right (${r.five})`);
  r = await run({ op: "never" }, 10_000);
  ok(!r.okAll && r.five.includes("no answer within 10 s"), `no answer in time: FAIL (${r.five})`);
  r = await run({ op: { status: "DONE" }, stuck: true });
  ok(!r.okAll && r.left === "  !! pretest-w-preflight-1 may still exist in us-central1-a: an admin must check and delete it", "a VM that won't go away is reported for an admin");
  // (Codex on #4927: a throw while waiting, and an insert still pending at the timeout with no VM yet, both left the
  //  cleanup undone)
  r = await run({ opThrows: 1 });
  ok(!r.okAll && r.five.includes("waiting on it failed (TypeError)") && r.calls.includes(`DELETE /zones/${Z}/instances/pretest-w-preflight-1`) && !r.left, `a throw while waiting: FAIL, and the VM is still deleted (${r.five})`);
  // (Codex on #4927: check 4's insert accepted, its VM appearing just as its operation reads DONE, after an instance read
  //  said 404: read in that order, cleanup saw "404 and DONE" and sent no DELETE)
  r = await run({ four: { status: 200, json: { name: "operation-123-abc" } }, appearsBetween: "pretest-w-preflight-0" });
  ok(r.calls.includes(`DELETE /zones/${Z}/instances/pretest-w-preflight-0`) && !r.left, "a VM that appears as its operation completes is still deleted (the operation is read before the instance)");
  r = await run({ opAlwaysThrows: true });
  ok(!r.okAll && r.calls.includes(`DELETE /zones/${Z}/instances/pretest-w-preflight-1`) && r.left !== undefined, "every operation read throws: the VM is still sent DELETE, and the run fails with the admin line (the insert can't be confirmed settled)");
  r = await run({ op: "never", noVm: true }, 4000);
  const del = r.calls.indexOf(`DELETE /zones/${Z}/instances/pretest-w-preflight-1`);
  ok(!r.okAll && r.five.includes("no answer within 4 s") && del > 0 && r.calls.slice(del).some((c) => c === `GET /zones/${Z}/operations/operation-123-abc`) && !r.left, "an insert still pending at the timeout, no VM yet: a DELETE is sent and the insert's operation is followed to DONE before it counts as gone");
  r = await run({ insert: { status: 412, json: { error: { message: `Constraint ${TRUSTED} violated`, errors: [{ reason: "conditionNotMet" }] } } } });
  ok(r.okAll && r.five.startsWith("PASS 5.") && r.five.includes("HTTP 412"), `a refusal at once (412) still passes (${r.five})`);
  r = await run({ four: { status: 200, json: { name: "operation-4" } } });
  ok(!r.okAll && /^FAIL 4\. .*accepted, where IAM should have refused it/.test(r.out.find((l) => / 4\. /.test(l)) ?? ""), "check 4 accepted at all: FAIL (IAM must refuse it at once)");
  r = await run({ insert: { status: 400, json: { error: { message: "Invalid value for field", errors: [{ reason: "invalid" }] } } } });
  ok(!r.okAll && r.five.startsWith("FAIL 5."), "a 400 that doesn't name the constraint proves nothing");
  // (Codex on #4927, items 3-5 and its backlog: only the refusal a check is about passes it; the deadline counts request
  //  time; the constraint is found in any of an operation's errors; a failed operation with no errors list says so)
  r = await run({ insert: { status: 400, json: { error: { message: "Constraint constraints/compute.requireShieldedVm violated for project sagebrush-pretest", errors: [{ reason: "badRequest" }] } } } });
  ok(!r.okAll && r.five.startsWith("FAIL 5."), "a 400 naming another constraint: FAIL");
  r = await run({ insert: { status: 412, json: { error: { message: "Constraint constraints/gcp.resourceLocations violated", errors: [{ reason: "conditionNotMet" }] } } } });
  ok(!r.okAll && r.five.startsWith("FAIL 5."), "a 412 naming another constraint: FAIL");
  r = await run({ insert: { status: 403, json: { error: { message: "Required 'compute.images.useReadOnly' permission for 'projects/debian-cloud/global/images/debian-12'", errors: [{ reason: "forbidden" }] } } } });
  ok(!r.okAll && r.five.startsWith("FAIL 5."), "check 5 refused by IAM, not the policy: FAIL");
  const four = (message) => ({ four: { status: 403, json: { error: { message, errors: [{ reason: "forbidden" }] } } } });
  r = await run(four("Required 'compute.instances.create' permission to create instance from the specified image."));
  ok(!r.okAll && /^FAIL 4\./.test(r.out.find((l) => / 4\. /.test(l)) ?? ""), "check 4 refused for another permission: FAIL");
  r = await run(four(`Required 'compute.images.getFromFamily' permission for '${P}/global/images/family/pretest-base'`));
  ok(!r.okAll && /^FAIL 4\./.test(r.out.find((l) => / 4\. /.test(l)) ?? ""), "check 4 refused on a family lookup only (getFromFamily): FAIL, the image condition wasn't exercised");
  // (the security review's follow-up: check 4 inserts from one named pretest-base-* image, the newest READY one)
  r = await run({});
  ok(/^PASS 4\. a pretest-w-\* VM from pretest-base image pretest-base-20261204:/.test(r.out.find((l) => / 4\. /.test(l)) ?? "") && r.posts.find((b) => b?.name === "pretest-w-preflight-0")?.disks?.[0]?.initializeParams?.sourceImage === `${P}/global/images/pretest-base-20261204`, "check 4 inserts from the newest READY pretest-base image by name (an unsorted listing; the sourceImage it sends)");
  // (Codex on #5035: the newest image can be on a later page)
  r = await run({ baseList: (path) => path.includes("pageToken=p2") ? { status: 200, json: { items: [{ name: "pretest-base-0501", status: "READY", creationTimestamp: "2026-12-06T00:00:00Z" }] } } : { status: 200, json: { items: [{ name: "pretest-base-0500", status: "READY", creationTimestamp: "2026-11-30T00:00:00Z" }], nextPageToken: "p2" } } });
  ok(r.posts.find((b) => b?.name === "pretest-w-preflight-0")?.disks?.[0]?.initializeParams?.sourceImage === `${P}/global/images/pretest-base-0501`, "check 4 follows the listing's pages to the newest image");
  // (Codex on #5035: 20 full pages and still a page token: incomplete, so FAIL, never an older image)
  //  (the first page is empty, so a cap counting images instead of pages reads a 21st page; Codex on #9752)
  r = await run({ baseList: (path) => {
    const k = Number((path.match(/pageToken=p(\d+)/) ?? [0, "0"])[1]);
    return { status: 200, json: { items: k === 0 ? [] : [{ name: `pretest-base-p${k}`, status: "READY", creationTimestamp: "2026-11-01T00:00:00Z" }], nextPageToken: `p${k + 1}` } };
  } });
  const baseGets = (calls) => calls.filter((c) => c.startsWith("GET /global/images") && c.includes("pretest-base")).length;
  ok(!r.okAll && /^FAIL 4\. .*listing incomplete/.test(r.out.find((l) => / 4\. /.test(l)) ?? "") && !r.posts.some((b) => b?.name === "pretest-w-preflight-0") && baseGets(r.calls) === 20, `20 pages and still a page token: FAIL 4 'listing incomplete' after exactly 20 listing reads (${baseGets(r.calls)}), and no insert`);
  // (#5073: a listing that ends on its 20th page is complete: every page is read, and the newest image, on page 20, is
  //  the one inserted from (a lower page cap would call it incomplete). The first page is full (500 older images), so a
  //  cap counting images instead of pages stops after it (Codex on #9752)
  const older = Array.from({ length: 500 }, (_, i) => ({ name: `pretest-base-old-${i}`, status: "READY", creationTimestamp: "2026-10-01T00:00:00Z" }));
  r = await run({ baseList: (path) => {
    const k = Number((path.match(/pageToken=p(\d+)/) ?? [0, "0"])[1]);
    return { status: 200, json: { items: k === 0 ? older : [{ name: `pretest-base-p${k}`, status: "READY", creationTimestamp: `2026-11-${String(k + 1).padStart(2, "0")}T00:00:00Z` }], ...(k < 19 ? { nextPageToken: `p${k + 1}` } : {}) } };
  } });
  ok(/^PASS 4\. a pretest-w-\* VM from pretest-base image pretest-base-p19:/.test(r.out.find((l) => / 4\. /.test(l)) ?? "") && r.posts.find((b) => b?.name === "pretest-w-preflight-0")?.disks?.[0]?.initializeParams?.sourceImage === `${P}/global/images/pretest-base-p19` && baseGets(r.calls) === 20, `a listing ending on page 20: all 20 pages read (${baseGets(r.calls)}), and check 4 inserts from the newest image, on page 20`);
  r = await run({ baseList: { status: 200, json: { items: [{ name: "pretest-base-x", status: "PENDING" }] } } });
  ok(!r.okAll && /^FAIL 4\. .*none READY to try/.test(r.out.find((l) => / 4\. /.test(l)) ?? ""), "no READY pretest-base image: FAIL (nothing to prove the condition with)");
  r = await run({ baseList: { status: 403, json: { error: { message: "Required 'compute.images.list' permission for 'projects/sagebrush-pretest'", errors: [{ reason: "forbidden" }] } } } });
  ok(!r.okAll && /^FAIL 4\..*compute\.images\.list/.test(r.out.find((l) => / 4\. /.test(l)) ?? ""), "the pretest-base listing refused: FAIL, naming the right");
  // (#4987: a named refusal read after the deadline FAILs)
  r = await run({ lag: 80, opNow: true }, 20);
  ok(!r.okAll && r.five.includes("refused only after"), `a named refusal whose operation read ends past the deadline: FAIL (${r.five})`);
  r = await run({ lag: 80 }, 20);
  ok(!r.okAll && r.five.startsWith("FAIL 5.") && /refused only after|no answer within/.test(r.five), `a refusal that comes after the deadline, counting request time: FAIL (${r.five})`);
  {
    // (#4987: slow instance/disk reads end the wait at the deadline, between requests, not a whole round later)
    let t = 0;
    const f = fake({ op: "never" }), out = [];
    const slow = async (m, path, b) => { if (m === "GET" && /\/(instances|disks)\/pretest-w-preflight-1$/.test(path)) t += 50_000; return f.api(m, path, b); };
    await preflight({ api: slow, sleep: async (ms) => { t += ms; }, now: () => t, print: (l) => out.push(l), zone: Z, waitMs: 120_000 });
    const line5 = out.find((l) => / 5\. /.test(l)) ?? "";
    // (round 1's two 50 s reads, then round 2's instance read passes 120 s: with the deadline checked between requests the
    //  disk is read once (only the wait reads disks); without it, round 2 reads the disk again)
    const diskReads = f.calls.filter((c) => c === `GET /zones/${Z}/disks/pretest-w-preflight-1`).length;
    ok(/no answer within 120 s/.test(line5) && diskReads === 1, `slow reads stop at the deadline, between requests (${diskReads} disk read(s))`);
  }
  {
    // (Codex on #5035: a disk read that returns exactly at the deadline starts no operation read)
    let t = 0;
    const f = fake({ op: "never" }), out = [];
    const slowDisk = async (m, path, b) => { if (m === "GET" && /\/disks\/pretest-w-preflight-1$/.test(path)) t = 120_000; return f.api(m, path, b); };
    await preflight({ api: slowDisk, sleep: async (ms) => { t += ms; }, now: () => t, print: (l) => out.push(l), zone: Z, waitMs: 120_000 });
    // (the cleanup reads the operation once before its first DELETE, so exactly one read means the wait made none)
    const before = f.calls.slice(0, f.calls.indexOf(`DELETE /zones/${Z}/instances/pretest-w-preflight-1`));
    const opReads = before.filter((c) => c === `GET /zones/${Z}/operations/operation-123-abc`).length;
    ok(/no answer within 120 s/.test(out.find((l) => / 5\. /.test(l)) ?? "") && opReads === 1, `a disk read ending at the deadline starts no operation read (${opReads} before cleanup's DELETE)`);
  }
  {
    // (#5058: the deadline is exclusive everywhere in the wait. A pending operation read, then a sleep that ends exactly
    //  at the deadline: no further round, so the only other instance read before cleanup's DELETE is cleanup's own)
    let t = 0;
    const f = fake({ op: "never" }), out = [];
    await preflight({ api: f.api, sleep: async (ms) => { t += ms; }, now: () => t, print: (l) => out.push(l), zone: Z, waitMs: 2000 });
    const before = f.calls.slice(0, f.calls.indexOf(`DELETE /zones/${Z}/instances/pretest-w-preflight-1`));
    const instReads = before.filter((c) => c === `GET /zones/${Z}/instances/pretest-w-preflight-1`).length;
    ok(/no answer within 2 s/.test(out.find((l) => / 5\. /.test(l)) ?? "") && instReads === 2, `a sleep ending at the deadline starts no further round (${instReads} instance read(s) before cleanup's DELETE, cleanup's included)`);
  }
  {
    // (#5058: an instance read that returns exactly at the deadline starts no disk read (only the wait reads disks))
    let t = 0;
    const f = fake({ op: "never" }), out = [];
    const slowInst = async (m, path, b) => { if (m === "GET" && /\/instances\/pretest-w-preflight-1$/.test(path)) t = Math.max(t, 120_000); return f.api(m, path, b); };
    await preflight({ api: slowInst, sleep: async (ms) => { t += ms; }, now: () => t, print: (l) => out.push(l), zone: Z, waitMs: 120_000 });
    const diskReads = f.calls.filter((c) => c === `GET /zones/${Z}/disks/pretest-w-preflight-1`).length;
    ok(/no answer within 120 s/.test(out.find((l) => / 5\. /.test(l)) ?? "") && diskReads === 0, `an instance read ending at the deadline starts no disk read (${diskReads} disk read(s))`);
  }
  // (#5058: a named refusal whose operation read returns exactly at the deadline is not in time: FAIL)
  r = await run({ lag: 20, opNow: true }, 20);
  ok(!r.okAll && r.five.startsWith("FAIL 5.") && r.five.includes("refused only after"), `a named refusal read exactly at the deadline: FAIL (${r.five})`);
  r = await run({ op: { status: "DONE", error: { errors: [...Array.from({ length: 5 }, (_, i) => ({ code: `OTHER_${"ABCDE"[i]}`, message: "x" })), { code: "CONDITION_NOT_MET", message: `Constraint ${TRUSTED} violated` }] } } });
  ok(r.okAll && r.five.startsWith("PASS 5."), `the constraint named in a sixth error is still found (${r.five})`);
  r = await run({ op: { status: "DONE", httpErrorStatusCode: 403 } });
  ok(!r.okAll && r.five.includes("its operation failed for another reason: HTTP 403"), `a failed operation with no errors list isn't "succeeded" (${r.five})`);
  const w = opWhy({ error: { errors: [{ code: "CONDITION_NOT_MET", message: `${TRUSTED} Bearer ya29.secret` }, { code: "bad code!" }] } });
  ok(w.named && w.text === `CONDITION_NOT_MET [omitted]; ${TRUSTED}` && !w.text.includes("ya29"), `opWhy: codes as words, the constraint as a fixed name, nothing else (${w.text})`);
  ok(opWhy(undefined).text === "" && !opWhy({ error: { errors: "x" } }).named, "opWhy of no operation or a malformed one: nothing");
}

// ---- a worker's boot image is one of this project's pretest-img-* images, checked before any insert (the security review, Dec 6)
{
  ok(ownImage("global/images/pretest-img-20261206-d76abe41") && ownImage("global/images/pretest-img--x") && ownImage(`global/images/pretest-img-${"x".repeat(51)}`), "this project's pretest-img-* images, any name Compute allows (pretest-img--x, 63 characters): allowed");
  ok(!ownImage(`global/images/pretest-img-${"x".repeat(52)}`), "a 64-character name (past Compute's limit): refused");
  for (const bad of ["projects/debian-cloud/global/images/family/debian-12", "global/images/family/pretest-img", "global/images/pretest-base-20261204", "projects/sagebrush-pretest/global/images/pretest-img-x", "global/images/pretest-img-x/../../debian", "global/images/pretest-img-", "global/images/pretest-img-X", "https://compute.googleapis.com/compute/v1/projects/debian-cloud/global/images/debian-12", undefined, ""])
    ok(!ownImage(bad), `refused: ${bad}`);
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../ci/pretest/vm.mjs"), "utf8");
  const at = src.indexOf("if (!ownImage(body.disks[0].initializeParams.sourceImage))"), post = src.indexOf('api("POST", `/zones/${zone}/instances`, body');
  ok(at > 0 && post > at, "create checks the very sourceImage it sends, before the insert");
}

// ---- a VM refusal's own words reach the controller's log, never the line (Codex on #4644: the service dropped them)
{
  const words = "list images: 403: Required 'compute.images.list' permission for 'projects/sagebrush-pretest'";
  const refuse = (code) => fakeVm({ create: () => { throw Object.assign(new Error(words), { code }); } });
  const r = await C.runShard(refuse("image"), base);
  ok(r.final.outcome === "infra" && r.final.detail === words, "a refused create keeps its error's words on the attempt (sanitized)");
  const line = await C.measurePr(refuse("image"), { pr: 7, master: M, head: H, tree: T, shards: [shard], repo: C.REPO, long: false, run: "7-r" });
  ok(C.detailsOf(line).includes(words) && !JSON.stringify(line).includes("compute.images.list"), "the measured line carries them for the log only: never serialized (a train's check posts its line)");
  const odd = await C.runShard(fakeVm({ create: () => { throw new TypeError("fetch failed: https://x/?key=ya29.LEAKLEAK"); } }), base);
  ok(odd.final.detail === "TypeError" && !JSON.stringify(odd).includes("LEAK"), "an error that isn't a VmError (no code) logs only its class, never its message");
  const lineR = await C.measurePr(refuse("rights"), { pr: 7, master: M, head: H, tree: T, shards: [shard], repo: C.REPO, long: false, run: "7-r" });
  ok(lineR.outcome === "rights" && C.detailsOf(lineR)[0] === words, "a refusal of rights carries GCP's words too");
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../ci/pretest/controller.mjs"), "utf8");
  ok(/for \(const d of detailsOf\(line\)\) log\(`PR \$\{pr\}: \$\{d\}`\)/.test(src) && /should have \(PR \$\{pr\}\): stopped\$\{detailsOf\(line\)\.length/.test(src) && /l\.slice\(0, 600\)/.test(src), "main logs each attempt's words and puts the first in a rights stop; preflight lines keep 600 characters");
}

// ---- vm.mjs's refusals carry GCP's words, redacted (Codex on #4644): images list, insert 409, quota and 503
{
  const d5 = mkdtempSync(join(tmpdir(), "pretest-vmwords-"));
  const keygen = (cmd, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => {};
    setImmediate(() => {
      const f = args[args.indexOf("-f") + 1];
      writeFileSync(f, "private"); writeFileSync(f + ".pub", "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA pretest\n");
      child.stdout.end();
      child.emit("close", 0);
    });
    return child;
  };
  const TOKEN = "ya29.LEAKLEAKLEAKLEAKLEAK";
  const vmWith = (insert, images = null) => {
    const logs = [];
    const api = async (method, path) => {
      if (method === "GET" && path.startsWith("/global/images")) return images ?? { status: 200, json: { items: [{ name: "pretest-img-1", family: "pretest-img", status: "READY", creationTimestamp: "2026-12-01T00:00:00Z" }] } };
      if (method === "GET" && /\/instances\?/.test(path)) return { status: 200, json: { items: {} } };
      if (method === "POST" && path.endsWith("/instances")) return insert();
      if (method === "DELETE") return { status: 404, json: {} };
      return { status: 404, json: {} };
    };
    const vm = pretestVm({ api, spawn: keygen, sleep: async () => {}, tmp: join(d5, "k"), ledger: join(d5, `l${Math.random()}.jsonl`), log: (o) => logs.push(o), zones: ["us-central1-a"], types: ["n2d-standard-4"] });
    return { vm, logs };
  };
  const refusal = (status, message, reason = "forbidden") => ({ status, json: { error: { code: status, message: `${message} (token ${TOKEN})`, errors: [{ reason }] } } });
  const why = async (vm) => { try { await vm.create({ run: "7-x", shard: "0" }); return "created"; } catch (e) { return e.message; } }; // (a VmError's message begins with its code)
  try {
    const img = await why(vmWith(() => refusal(500, "x"), refusal(403, "Required 'compute.images.list' permission for 'projects/sagebrush-pretest'")).vm);
    ok(img === "image: list images: 403: forbidden; compute.images.list; [rest omitted]", `the images list's refusal names the permission and nothing else of the message (${img})`);
    const exists = await why(vmWith(() => refusal(409, "The resource 'projects/sagebrush-pretest/zones/us-central1-a/instances/pretest-w-7-x-0' already exists", "alreadyExists")).vm);
    ok(exists === "exists: pretest-w-7-x-0 already exists: alreadyExists; projects/sagebrush-pretest/zones/us-central1-a/instances/pretest-w-7-x-0; [rest omitted]", `an insert 409 names its reason and the resource (${exists})`);
    const q = vmWith(() => refusal(503, "The zone does not have enough resources available", "resourceNotReady"));
    const cap = await why(q.vm);
    ok(cap === "capacity: no zone had spot capacity for any type (last: 503: resourceNotReady; [rest omitted])", `a 503 that ends the zones names its reason in the capacity error (${cap})`);
    ok(q.logs.some((l) => l.vm === "insert_refused" && l.reason === "resourceNotReady" && l.message === "resourceNotReady; [rest omitted]"), "...and in the insert_refused log record");
    const bad = vmWith(() => refusal(503, "x", "not a word; ya29.LEAK"));
    await why(bad.vm);
    ok(bad.logs.some((l) => l.vm === "insert_refused" && l.reason === "[omitted]") && !JSON.stringify(bad.logs).includes("LEAK"), "a reason that isn't one word is omitted from the log record");
    const rights = await why(vmWith(() => refusal(403, "Required 'compute.instances.create' permission for 'projects/sagebrush-pretest/zones/us-central1-a/instances/pretest-w-7-x-0'")).vm);
    ok(rights === "rights: insert pretest-w-7-x-0: 403: forbidden; compute.instances.create; projects/sagebrush-pretest/zones/us-central1-a/instances/pretest-w-7-x-0; [rest omitted]", `an insert 403 (rights) names the permission and the resource (${rights})`);
    for (const out of [img, exists, cap, rights]) ok(!out.includes("LEAK") && !out.includes("ya29"), `(no part of the message's credential: ${out.slice(0, 40)})`);
  } finally { rmSync(d5, { recursive: true, force: true }); }
}

// ---- vm.mjs: a listing whose 200 body couldn't be read is an error; no insert at or past the run's budget end
{
  const d7 = mkdtempSync(join(tmpdir(), "pretest-vmb-"));
  try {
    const bodyless = pretestVm({ api: async () => ({ status: 200, json: null }), spawn: () => { throw new Error("no spawn"); }, sleep: async () => {}, tmp: join(d7, "k"), ledger: join(d7, "l.jsonl") });
    let threw = "";
    try { await bodyless.live(); } catch (e) { threw = e.message; }
    ok(/unreadable body/.test(threw), `a list 200 whose body couldn't be read throws, never "no VMs" (${threw})`);
    let t = 0;
    const inserts = [];
    const api = async (method, path) => {
      if (method === "GET" && path.startsWith("/global/images")) return { status: 200, json: { items: [{ name: "pretest-img-1", family: "pretest-img", status: "READY", creationTimestamp: "2026-12-01T00:00:00Z" }] } };
      if (method === "GET" && /\/instances\?/.test(path)) return { status: 200, json: { items: {} } };
      if (method === "POST" && path.endsWith("/instances")) { inserts.push(path); t = 7205_000; return { status: 503, json: { error: { code: 503, errors: [{ reason: "resourceNotReady" }] } } }; }
      return { status: 404, json: {} };
    };
    const keygen2 = (cmd, args) => { const f = args[args.indexOf("-f") + 1]; writeFileSync(f, "k"); writeFileSync(f + ".pub", "ssh-ed25519 AAAA test"); const c = new EventEmitter(); c.stdout = new PassThrough(); c.stderr = new PassThrough(); setImmediate(() => c.emit("close", 0)); return c; };
    const vm = pretestVm({ api, spawn: keygen2, now: () => t, sleep: async () => {}, tmp: join(d7, "k2"), ledger: join(d7, "l2.jsonl"), zones: ["us-central1-a", "us-central1-b"], types: ["n2d-standard-4"] });
    t = 7199_000;
    let code = "";
    try { await vm.create({ run: "7-x", shard: "0", expired: () => t >= 7200_000 }); } catch (e) { code = e.code; }
    ok(inserts.length === 1 && code === "run_budget", `an insert refused past the budget's end gets no second insert in another zone (${inserts.length} inserts, ${code})`);
    // (Codex on #6305: a token refresh that ends past the deadline sends no insert: the check comes after the API is warm)
    const ins2 = [];
    const api2 = async (method, path) => { if (method === "POST") ins2.push(path); return api(method, path); };
    api2.warm = async () => { t = 7200_003; };
    const vm2 = pretestVm({ api: api2, spawn: keygen2, now: () => t, sleep: async () => {}, tmp: join(d7, "k3"), ledger: join(d7, "l3.jsonl"), zones: ["us-central1-a"], types: ["n2d-standard-4"] });
    t = 7199_000;
    let code2 = "";
    try { await vm2.create({ run: "7-y", shard: "0", expired: () => t >= 7200_000 }); } catch (e) { code2 = e.code; }
    ok(ins2.length === 0 && code2 === "run_budget", `a credentials refresh that ends past the budget: no insert (${ins2.length}, ${code2})`);
    // (Codex on #6305, final round: the token fresh at warm(), due again at the insert's own call, its refresh ending
    //  past the deadline: no POST, run_budget. Through the real computeApi, over a fake fetch)
    {
      const { computeApi } = await import("../ci/pretest/vm.mjs");
      let tokT = 0, tokens = 0, posts = 0;
      const realFetch = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        const path = new URL(url).pathname + new URL(url).search;
        if (init.method === "POST") { posts++; return new Response(JSON.stringify({ error: { code: 503, errors: [{ reason: "resourceNotReady" }] } }), { status: 503 }); }
        if (path.includes("/global/images")) return new Response(JSON.stringify({ items: [{ name: "pretest-img-1", family: "pretest-img", status: "READY", creationTimestamp: "2026-12-01T00:00:00Z" }] }), { status: 200 });
        if (path.includes("/aggregated/instances")) return new Response(JSON.stringify({ items: {} }), { status: 200 });
        return new Response("{}", { status: 404 });
      };
      try {
        // (the first token at the start; the second, fetched at the insert's call, finishes past the deadline)
        const capi = computeApi({ project: "p", now: () => tokT, token: async () => { if (tokens++ === 1) t = 7200_001; return "x"; } });
        const vm3 = pretestVm({ api: capi, spawn: keygen2, now: () => t, sleep: async () => {}, tmp: join(d7, "k5"), ledger: join(d7, "l5.jsonl"), zones: ["us-central1-a"], types: ["n2d-standard-4"] });
        t = 7199_000;
        let code3 = "";
        // (expired is asked after warm(); the token's age passes 30 minutes right then, before the POST's own check)
        try { await vm3.create({ run: "7-z", shard: "0", expired: () => { tokT += 31 * 60_000; return t >= 7200_000; } }); } catch (e) { code3 = e.code; }
        ok(posts === 0 && code3 === "run_budget", `a token due again at the insert's own call, its refresh ending past the budget: no POST (${posts}, ${code3})`);
      } finally { globalThis.fetch = realFetch; }
    }
    // (Codex on #6305, final round: a token refresh that never settles is under the API's watchdog: an "api" error)
    {
      const hung = async (method, path) => api(method, path);
      hung.warm = () => new Promise(() => {});
      const vm4 = pretestVm({ api: hung, apiMs: 40, spawn: keygen2, now: () => 0, sleep: async () => {}, tmp: join(d7, "k6"), ledger: join(d7, "l6.jsonl"), zones: ["us-central1-a"], types: ["n2d-standard-4"] });
      const t4 = Date.now();
      let code4 = "";
      const r4 = await Promise.race([vm4.create({ run: "7-w", shard: "0" }).then(() => "created", (e) => { code4 = e.code; return "threw"; }), new Promise((r) => setTimeout(() => r("pending"), 2000))]);
      ok(r4 === "threw" && code4 === "api" && Date.now() - t4 < 1000, `a token refresh that hangs is an api error within the watchdog (${r4}, ${code4}, ${Date.now() - t4} ms)`);
    }
    // (Codex on #6305: listings that don't prove a VM gone: an array body, zones unreachable, items not a map)
    for (const [what, json] of [["an array body", []], ["unreachable zones", { items: {}, unreachables: ["zones/us-central1-a"] }], ["items as an array", { items: [] }]]) {
      const v = pretestVm({ api: async () => ({ status: 200, json }), spawn: () => { throw new Error("no spawn"); }, sleep: async () => {}, tmp: join(d7, "k4"), ledger: join(d7, "l4.jsonl") });
      let e4 = "";
      try { await v.live(); } catch (e) { e4 = e.message; }
      ok(/^api: list 200/.test(e4), `a listing with ${what} throws, never "no VMs" (${e4})`);
    }
  } finally { rmSync(d7, { recursive: true, force: true }); }
}

// ---- live(): every pretest-w-* instance with its labels and creation time (the service's reap reads both)
{
  const d6 = mkdtempSync(join(tmpdir(), "pretest-live-"));
  try {
    const api = async (method, path) => {
      if (method === "GET" && path.startsWith("/aggregated/instances")) return { status: 200, json: { items: {
        "zones/us-central1-a": { instances: [
          { name: "pretest-w-7-x-0", status: "RUNNING", labels: { purpose: "pretest-worker", run: "7-x" }, creationTimestamp: "2026-12-07T01:07:18.889-08:00" },
          { name: "pretest-w-7-x-1r", status: "STAGING" },
          { name: "ctl-1", status: "RUNNING", labels: { purpose: "pretest-worker", run: "7-x" }, creationTimestamp: "2026-12-01T00:00:00Z" },
        ] },
        "zones/us-central1-b": { warning: { code: "NO_RESULTS_ON_PAGE" } },
      } } };
      return { status: 404, json: {} };
    };
    const vm = pretestVm({ api, spawn: () => { throw new Error("no spawn"); }, sleep: async () => {}, tmp: join(d6, "k"), ledger: join(d6, "l.jsonl") });
    const l = await vm.live();
    ok(l.length === 2 && l[0].name === "pretest-w-7-x-0" && l[0].zone === "us-central1-a" && l[0].labels.run === "7-x" && l[0].labels.purpose === "pretest-worker"
      && l[0].created === Date.parse("2026-12-07T09:07:18.889Z"), "live() gives each pretest-w-* instance's zone, labels and creation time (ms, UTC)");
    ok(Object.keys(l[1].labels).length === 0 && Number.isNaN(l[1].created), "... with no labels, an empty object, and no creation time, NaN");
  } finally { rmSync(d6, { recursive: true, force: true }); }
}

// ---- the spend ledger: a delete GCP accepted but hadn't done (PENDING) doesn't end the run's spend; a whole listing
// begun after it that no longer shows the VM does (#6309)
{
  const d8 = mkdtempSync(join(tmpdir(), "pretest-ledger-"));
  try {
    const T0 = Date.parse("2026-12-10T01:00:00Z"), name = "pretest-w-6309-a-0";
    const ops = (L) => readFileSync(L, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((l) => `${l.op}@${(l.at - T0) / 60_000}`).join(" ");
    const mk = (del, tag) => {
      const L = join(d8, `${tag}.jsonl`), s = { t: T0, listed: true, broken: false, zones: ["us-central1-a"], warning: null, onList: null };
      writeFileSync(L, JSON.stringify({ op: "create", name, zone: "us-central1-a", type: "n2d-standard-4", at: T0 }) + "\n");
      const api = async (method, path) => {
        if (method === "GET" && path.startsWith("/aggregated/instances")) {
          s.onList?.();
          if (s.broken) return { status: 200, json: null };
          const json = { items: s.listed ? Object.fromEntries(s.zones.map((z) => [`zones/${z}`, { instances: [{ name, status: "STOPPING" }] }])) : {} };
          if (s.warning) json.warning = { code: s.warning, message: "results may be missing" };
          return { status: 200, json };
        }
        if (method === "DELETE") return del;
        return { status: 404, json: {} };
      };
      s.vm = pretestVm({ api, now: () => s.t, sleep: async () => {}, spawn: () => { throw new Error("no spawn"); }, tmp: join(d8, "k"), ledger: L, dayUsd: 40, dayUsdByDay: {} });
      s.L = L;
      return s;
    };
    const left = async (s) => Math.round((await s.vm.capacity()).dayUsdLeft * 1e6) / 1e6;
    const p = mk({ status: 200, json: { status: "PENDING" } }, "pending");
    p.t = T0 + 60_000; await p.vm.destroy(name);
    p.t = T0 + 3_600_000;
    const l1 = await left(p);
    ok(l1 === 39.955 && ops(p.L) === "create@0 deleting@1", `a PENDING delete, the VM still listed an hour on: billed the whole hour, $0.045 of $40 (${l1}; ${ops(p.L)})`);
    p.listed = false; p.broken = true; p.t = T0 + 5_400_000;
    let threw = false;
    try { await p.vm.live(); } catch { threw = true; }
    ok(threw && ops(p.L) === "create@0 deleting@1", "... a listing that can't be read proves nothing: the run stays open");
    p.broken = false; p.t = T0 + 7_200_000;
    const l2 = await left(p);
    p.t = T0 + 9_000_000;
    const l3 = await left(p);
    ok(l2 === 39.91 && l3 === 39.91 && ops(p.L) === "create@0 deleting@1 delete@120", `... a listing that answered without it ends the run then, once (${l2}, ${l3}; ${ops(p.L)})`);
    // (gone at once: a 404, or an operation already DONE without an error)
    for (const [what, del] of [["a 404", { status: 404, json: {} }], ["a DONE operation", { status: 200, json: { status: "DONE" } }]]) {
      const g = mk(del, what.replace(/\W/g, ""));
      g.t = T0 + 60_000; await g.vm.destroy(name);
      g.t = T0 + 3_600_000;
      const lg = await left(g);
      ok(lg === 39.99925 && ops(g.L) === "create@0 delete@1", `${what} to the DELETE ends the run at once (${lg}; ${ops(g.L)})`);
    }
    // (Codex on #11098: an httpErrorStatusCode without a structured error is a failed operation too)
    for (const [what, json] of [["an error", { status: "DONE", error: { errors: [{ code: "RESOURCE_IN_USE" }] } }], ["an httpErrorStatusCode", { status: "DONE", httpErrorStatusCode: 503 }]]) {
      const e = mk({ status: 200, json }, `done${what.replace(/\W/g, "")}`);
      e.t = T0 + 60_000; await e.vm.destroy(name);
      e.t = T0 + 3_600_000;
      const le = await left(e);
      ok(le === 39.955 && ops(e.L) === "create@0 deleting@1", `a DONE operation with ${what}, the VM still listed: the run stays open (${le}; ${ops(e.L)})`);
    }
    // (a listing that began before the delete was recorded proves nothing about it, whatever the clock says: the ask
    //  recorded while the listing is in flight, in the same clock tick or with the clock stepped back (Codex on #11098))
    for (const [what, at] of [["the same clock tick", 60_000], ["a clock stepped back", 30_000]]) {
      const b = mk(null, `before${at}`);
      b.listed = false; b.t = T0 + 60_000;
      b.onList = () => { b.onList = null; writeFileSync(b.L, JSON.stringify({ op: "deleting", name, zone: "us-central1-a", at: T0 + at }) + "\n", { flag: "a" }); };
      await b.vm.live();
      b.listed = true; b.t = T0 + 3_600_000;
      const lb = await left(b);
      ok(lb === 39.955 && ops(b.L) === `create@0 deleting@${at / 60_000}`, `a listing begun before the delete was recorded (${what}) closes nothing (${lb}; ${ops(b.L)})`);
    }
    // (Codex on #11098: a listing whose warning says results may be missing, at the top, proves nothing)
    for (const code of ["PARTIAL_SUCCESS", "UNREACHABLE", "LIST_OVERHEAD_QUOTA_EXCEED"]) {
      const w = mk({ status: 200, json: { status: "PENDING" } }, `warn${code}`);
      w.t = T0 + 60_000; await w.vm.destroy(name);
      w.listed = false; w.warning = code; w.t = T0 + 3_600_000;
      let wt = "";
      try { await w.vm.live(); } catch (e) { wt = e.message; }
      w.listed = true; w.warning = null; w.t = T0 + 7_200_000;
      const lw = await left(w);
      ok(wt.includes(code) && lw === 39.91 && ops(w.L) === "create@0 deleting@1", `a listing with a top-level ${code} warning throws and closes nothing (${wt}; ${lw}; ${ops(w.L)})`);
    }
    // (Codex on #11098: a VM of the same name in another zone doesn't keep the deleted one's run open)
    {
      const z = mk({ status: 200, json: { status: "PENDING" } }, "zones");
      z.zones = ["us-central1-a", "us-central1-b"];
      z.t = T0 + 60_000; await z.vm.destroy(name);
      z.zones = ["us-central1-b"]; z.t = T0 + 3_600_000;
      await z.vm.live();
      z.t = T0 + 7_200_000;
      const lz = await left(z);
      ok(lz === 39.955 && ops(z.L) === "create@0 deleting@1 delete@60", `the same name listed in another zone only: the deleted zone's run ends (${lz}; ${ops(z.L)})`);
    }
    // (Codex on #11098: a confirmation the ledger refuses to take: live() still lists, capacity() is no budget)
    {
      const r = mk({ status: 200, json: { status: "PENDING" } }, "readonly");
      r.t = T0 + 60_000; await r.vm.destroy(name);
      chmodSync(r.L, 0o400);
      r.listed = false; r.t = T0 + 3_600_000;
      const lr = await r.vm.live();
      let rc = "";
      try { await r.vm.capacity(); } catch (e) { rc = e.message; }
      chmodSync(r.L, 0o600);
      ok(lr.length === 0 && /^capacity: the ledger can't be written/.test(rc) && ops(r.L) === "create@0 deleting@1", `a confirmation the ledger can't take: live() lists, capacity() refuses (${rc})`);
    }
    // (Codex on #11098: a listing or a budget read parses only the ledger's new lines, never its whole history)
    {
      const h = mk({ status: 200, json: { status: "PENDING" } }, "history");
      const hist = [];
      for (let i = 0; i < 20_000; i++) hist.push(JSON.stringify({ op: "create", name: `pretest-w-old-${i}-0`, zone: "us-central1-a", type: "n2d-standard-4", at: T0 - 86_400_000 }), JSON.stringify({ op: "delete", name: `pretest-w-old-${i}-0`, zone: "us-central1-a", at: T0 - 86_000_000 }));
      writeFileSync(h.L, hist.join("\n") + "\n", { flag: "a" });
      h.listed = false;
      // (counted: the ledger lines parsed, through JSON.parse; the stub API hands objects, never text)
      const parse = JSON.parse;
      let parsed = 0;
      JSON.parse = (...a) => { parsed++; return parse(...a); };
      try {
        const l0 = await left(h);
        const first = parsed;
        parsed = 0;
        for (let i = 0; i < 5; i++) { await h.vm.live(); await h.vm.capacity(); }
        const again = parsed;
        h.listed = true; h.t = T0 + 60_000; await h.vm.destroy(name);
        h.listed = false;
        h.t = T0 + 120_000; await h.vm.capacity();
        ok(l0 === 40 && first === 40_001 && again === 0 && ops(h.L).endsWith("deleting@1 delete@2"), `a ledger of 20000 closed runs is parsed once while it's unchanged, again after a write (${first}, then ${again} lines parsed)`);
      } finally { JSON.parse = parse; }
    }
    // (Codex on #11098, final round: a ledger whose last line has no newline is read whole; a last line that doesn't
    //  parse is no budget, never a usable balance)
    {
      const n = mk(null, "nonl");
      writeFileSync(n.L, JSON.stringify({ op: "create", name, zone: "us-central1-a", type: "n2d-standard-4", at: T0 }));
      n.t = T0 + 3_600_000;
      const ln = await left(n);
      writeFileSync(n.L, JSON.stringify({ op: "create", name, zone: "us-central1-a", type: "n2d-standard-4", at: T0 }) + "\n{\"op\":\"cre");
      let nt = "";
      try { await n.vm.capacity(); } catch (e) { nt = e.message; }
      ok(ln === 39.955 && /^capacity: the ledger doesn't parse/.test(nt), `a last line without a newline is counted ($${ln} left), and one that doesn't parse is no budget (${nt})`);
    }
    // (Codex on #11098, final round: a ledger rewritten in place, same length, is read again)
    {
      const w = mk(null, "rewrite");
      writeFileSync(w.L, JSON.stringify({ op: "create", name, zone: "us-central1-a", type: "n2d-standard-4", at: T0 - 86_400_000 }) + "\n");
      w.t = T0 + 3_600_000;
      const before = await left(w);
      writeFileSync(w.L, JSON.stringify({ op: "create", name, zone: "us-central1-a", type: "n2d-standard-4", at: T0 }) + "\n");
      const after = await left(w);
      ok(before === 40 && after === 39.955, `a ledger rewritten in place with a record of the same length is read again ($${before}, then $${after} left)`);
    }
    // (Codex on #11098, final round: a listing begun before the ledger was replaced proves nothing about the new one's
    //  deletes, though their offsets fall inside the old one's bytes)
    {
      const r = mk(null, "replaced");
      writeFileSync(r.L, JSON.stringify({ op: "create", name: "pretest-w-old-1-0", zone: "us-central1-a", type: "n2d-standard-4", at: T0 - 86_400_000 }).padEnd(400, " ") + "\n");
      r.listed = false; r.t = T0;
      r.onList = () => {
        r.onList = null;
        const tmp = r.L + ".new";
        writeFileSync(tmp, JSON.stringify({ op: "create", name, zone: "us-central1-a", type: "n2d-standard-4", at: T0 + 60_000 }) + "\n" + JSON.stringify({ op: "deleting", name, zone: "us-central1-a", at: T0 + 120_000 }) + "\n");
        renameSync(tmp, r.L);
      };
      await r.vm.live();
      r.listed = true; r.t = T0 + 3_660_000;
      const lr = await left(r);
      ok(lr === 39.955 && ops(r.L) === "create@1 deleting@2", `a listing begun before the ledger was replaced closes none of the new one's runs ($${lr}; ${ops(r.L)})`);
    }
  } finally { rmSync(d8, { recursive: true, force: true }); }
}

// ---- a worker's detail reaches runs.jsonl (recorded) only: never the line a train's check posts, nor the log's details
{
  const errResult = Buffer.from(JSON.stringify({ v: 1, tree: T, error: "merge", detail: "merge-tree failed: secret-ish " + "Q".repeat(45), failed: true, jobs: [] }));
  const vm = fakeVm({ fetch: () => errResult });
  const line = await C.measurePr(vm, { pr: 9, master: M, head: H, tree: T, shards: [shard], repo: C.REPO, long: false, run: "9-r" }, Date.now, async () => {});
  const posted = JSON.stringify(line), kept = JSON.stringify(C.recorded(line));
  ok(line.outcome === "infra" && !posted.includes("merge-tree failed") && !C.detailsOf(line).some((d) => d.includes("merge-tree")),
    "a worker's detail is in neither the line (which a train's check posts whole) nor the log's details");
  ok(kept.includes('"worker_details"') && kept.includes("merge-tree failed: secret-ish [redacted]") && !kept.includes("QQQQ") && JSON.parse(kept).worker_details[0].why === "worker_error: merge",
    "... only the runs.jsonl copy (recorded) has it, redacted, with its shard, attempt and stop");
  ok(C.recorded({ v: 1 }).worker_details === undefined, "... and a line without details is recorded as it is");
}

// ---- boot.sh: the host key is published only once the resolver is ready (three gates, bounded wait, fail closed)
{
  const d7 = mkdtempSync(join(tmpdir(), "pretest-bootdns-"));
  try {
    const src = readFileSync(join(root, "ci", "pretest", "image", "boot.sh"), "utf8");
    const fn = src.slice(src.indexOf('gate=""'), src.indexOf("\nready=0"));
    ok(fn.includes("dns_ready()") && src.indexOf("dns_ready ||") < src.indexOf("guest-attributes/pretest/hostkey"), "boot.sh waits for the resolver before it publishes the host key");
    ok(/deadline=\$\(\( \$\(date \+%s\) \+ 90 \)\)/.test(src) && /\[ "\$ready" = 1 \] \|\| \{ echo "[^"]*no host key" >&2; exit 1; \}/.test(src), "... a 90 s wall deadline, then it exits without a host key: fail closed");
    mkdirSync(join(d7, "bin"));
    writeFileSync(join(d7, "fn.sh"), fn.replaceAll("/etc/resolv.conf", join(d7, "resolv.conf")));
    const gate = (resolv, dns, getentRc) => {
      writeFileSync(join(d7, "resolv.conf"), resolv);
      writeFileSync(join(d7, "bin", "resolvectl"), `#!/bin/sh\nprintf '%b' '${dns}'\n`, { mode: 0o755 });
      writeFileSync(join(d7, "bin", "getent"), `#!/bin/sh\nexit ${getentRc}\n`, { mode: 0o755 });
      const r = spawnSync("bash", ["-c", `set -euo pipefail; . "${join(d7, "fn.sh")}"; if dns_ready; then echo READY; else echo "NOT: $gate"; fi`],
        { encoding: "utf8", env: { PATH: `${join(d7, "bin")}:/usr/bin:/bin` } });
      return r.stdout.trim();
    };
    const stub = "nameserver 127.0.0.53\n";
    // (measured: the whole wait, with a resolver query that hangs, ends at the deadline (shortened here to 3 s), not
    //  when the query would: every query is bounded by the shared deadline (Codex on #5813))
    {
      const block = src.slice(src.indexOf('gate=""'), src.indexOf("\nhk=$(")).replace("+ 90 ))", "+ 3 ))").replaceAll("/etc/resolv.conf", join(d7, "resolv.conf"));
      writeFileSync(join(d7, "wait.sh"), block);
      writeFileSync(join(d7, "resolv.conf"), stub);
      writeFileSync(join(d7, "bin", "resolvectl"), "#!/bin/sh\necho 'Global: 1.1.1.1'\n", { mode: 0o755 });
      writeFileSync(join(d7, "bin", "getent"), "#!/bin/sh\nsleep 60\n", { mode: 0o755 });
      const t0 = Date.now();
      const r = spawnSync("bash", ["-c", `set -euo pipefail; . "${join(d7, "wait.sh")}"; echo PUBLISHED`], { encoding: "utf8", env: { PATH: `${join(d7, "bin")}:/usr/bin:/bin` }, timeout: 30_000 });
      const secs = (Date.now() - t0) / 1000;
      ok(r.status === 1 && !r.stdout.includes("PUBLISHED") && /no host key/.test(r.stderr) && secs < 8, `a hanging query can't hold the wait open: it ends at the deadline without a host key (${secs.toFixed(1)} s, exit ${r.status})`);
    }
    ok(gate(stub, "Global: 1.1.1.1 8.8.8.8\\nLink 2 (ens4):\\n", 0) === "READY", "the resolver ready: the stub, only the public resolvers, github.com resolving");
    ok(gate("nameserver 169.254.169.254\n", "Global: 1.1.1.1\\n", 0) === "NOT: resolv.conf isn't the stub", "... not while resolv.conf isn't the stub");
    ok(gate(stub, "Global:\\nLink 2 (ens4):\\n", 0) === "NOT: no DNS server yet", "... nor before any DNS server is set");
    ok(gate(stub, "Global: 1.1.1.1 8.8.8.8\\nLink 2 (ens4): 169.254.169.254\\n", 0) === "NOT: a DNS server other than the public resolvers", "... nor while a link's DNS is the metadata address");
    ok(gate(stub, "Global: 1.1.1.1 2606:4700::1111\\n", 0) === "NOT: a DNS server other than the public resolvers", "... nor with any other server");
    ok(gate(stub, "Global: 1.1.1.1 8.8.8.8\\n", 2) === "NOT: github.com doesn't resolve", "... nor before github.com resolves");
  } finally { rmSync(d7, { recursive: true, force: true }); }
}

// ---- the rebalance (the coordinator, Dec 8): GitHub's medians as weights, matrix combinations as units, the engine group split
{
  const W = await import("../ci/pretest/worker-run.mjs");
  const plan = { units: true, jobs: [
    { name: "web-sync", runs: 4, timeout_minutes: 30 }, { name: "checks", runs: 1, timeout_minutes: 25 },
    { name: "engine-rust", runs: 1, timeout_minutes: 40 }, { name: "engine-wasm", runs: 1, timeout_minutes: 60 },
    { name: "node-tests", runs: 3, timeout_minutes: 30 }, { name: "engine-cpython", runs: 2, timeout_minutes: 30 },
    { name: "new-job", runs: 1, timeout_minutes: 200 }, { name: "wasm-pins", runs: 1, timeout_minutes: 5 } ] };
  const durations = { minutes: { "web-sync": 9, checks: 13, "engine-rust": 10, "engine-wasm": 3, "node-tests": 14, "engine-cpython": 10 } };
  const sh = C.planShards(plan, 4, { units: true, engineBuild: true, durations });
  const all = sh.flatMap((s) => s.jobs);
  ok(JSON.stringify([...all].sort()) === JSON.stringify(["checks", "engine-cpython.0", "engine-cpython.1+", "engine-rust", "engine-wasm", "new-job", "node-tests.0", "node-tests.1", "node-tests.2+",
    "web-sync.0", "web-sync.1", "web-sync.2", "web-sync.3+"]), `every job's combinations are units, each in one shard, the last one i+ (${all.join(" ")})`);
  ok(sh.every((s) => Object.entries(s.runs).every(([n, k]) => k === (n.includes(".") ? 1 : plan.jobs.find((j) => j.name === n).runs))), "... a unit counts one run");
  const wasmShard = sh.find((s) => s.jobs.includes("engine-wasm"));
  ok(!wasmShard.engine && !wasmShard.jobs.some((n) => W.ENGINE_USERS.includes(C.unitJob(n))), "engine-wasm's own job runs in a shard with no engine build and no job that tests the engine");
  ok(sh.every((s) => !!s.engine === s.jobs.some((n) => W.ENGINE_USERS.includes(C.unitJob(n)))), "... and every shard holding an engine-testing unit builds M's engine first (engine), no other");
  const newJob = sh.find((s) => s.jobs.includes("new-job"));
  ok(newJob.weight >= 45, "a job with no GitHub median weighs its timeout, capped at 45");
  {
    // (#6181: a job whose timeout a PR raised past the one its median was recorded under weighs at least its timeout,
    //  capped, until the medians are refreshed; a timeout kept or lowered, or none recorded, keeps the median)
    const pw = (timeout, rec, m = 14) => C.planShards({ jobs: [{ name: "node-tests", runs: 1, timeout_minutes: timeout }] }, 1,
      { durations: { minutes: { "node-tests": m }, ...(rec === undefined ? {} : { timeout_minutes: { "node-tests": rec } }) } })[0].weight;
    ok(pw(30, 30) === 14 && pw(20, 30) === 14 && pw(120, undefined) === 14, `a timeout kept, lowered or not recorded: the median (${pw(30, 30)}, ${pw(20, 30)}, ${pw(120, undefined)})`);
    ok(pw(120, 30) === 45 && pw(35, 30) === 35, `a timeout raised: at least the timeout, capped at 45 (${pw(120, 30)}, ${pw(35, 30)})`);
    ok(pw(120, 60, 50) === 50, `... never less than the median itself (${pw(120, 60, 50)})`);
    // (a raise to at most ROOM times the job's slowest green run is room for a slow machine, not a longer job; without a
    //  slowest run recorded there is no room, and without a median the job weighs its timeout, whatever its slowest run)
    const rw = (timeout, { slowest = { "node-tests": 25 * 60 }, minutes = { "node-tests": 14 }, name = "node-tests" } = {}) => C.planShards({ jobs: [{ name, runs: 1, timeout_minutes: timeout }] }, 1,
      { durations: { minutes, timeout_minutes: { [name]: 30 }, slowest_seconds: slowest } })[0].weight;
    ok(C.ROOM === 1.6 && rw(40) === 14 && rw(41) === 41, `a timeout raised to 1.6 times the slowest run (25): the median; past it, the timeout (${rw(40)}, ${rw(41)})`);
    // (Codex round 1 #2 on #24755: the raise is compared as it is, and capped only as a weight: 1.6 times 30 is above the cap)
    ok(rw(120, { slowest: { "node-tests": 30 * 60 } }) === 45 && rw(48, { slowest: { "node-tests": 30 * 60 } }) === 14, "... also where 1.6 times the slowest run is past the cap on a weight, 45");
    ok(rw(40, { slowest: {} }) === 40 && rw(40, { slowest: { "web-sync": 25 * 60 } }) === 40, "... no slowest run of its own recorded: the timeout");
    ok(rw(40, { minutes: {} }) === 40 && rw(120, { minutes: {} }) === 45, "... a job without a median weighs its timeout, capped, even with a slowest run");
    ok(rw(40, { name: "constructor", minutes: { constructor: 14 } }) === 40, "... and a job named as something every object has, has no slowest run");
    const rs = C.planShards({ units: true, jobs: [{ name: "web-sync", runs: 3, timeout_minutes: 60 }] }, 3, { units: true, durations: { minutes: { "web-sync": 9 }, timeout_minutes: { "web-sync": 30 } } });
    ok(rs.every((x) => x.weight === 45), `... for each combination of a split job (${rs.map((x) => x.weight)})`);
    const D0 = await import("./pretest-durations.mjs");
    const t0 = D0.planTimeouts([{ jobs: [{ name: "b", runs: 1, timeout_minutes: 20 }, { name: "a", runs: 1, timeout_minutes: 5 }] }, { jobs: [{ name: "b", runs: 2, timeout_minutes: 40 }] }]);
    const d0 = D0.durations([], { timeouts: t0 });
    ok(JSON.stringify(d0.timeout_minutes) === '{"a":5,"b":20}', `pretest-durations records each job's timeout, the smallest of the plans' (${JSON.stringify(d0.timeout_minutes)})`);
    // (Codex round 1 #2: a short-tier raise up to the long tier's timeout is still a raise: web-artifacts 20/40, then 40/40)
    const tiers = D0.planTimeouts([{ jobs: [{ name: "web-artifacts", runs: 1, timeout_minutes: 20 }] }, { jobs: [{ name: "web-artifacts", runs: 1, timeout_minutes: 40 }] }]);
    const wa = C.planShards({ jobs: [{ name: "web-artifacts", runs: 1, timeout_minutes: 40 }] }, 1, { durations: { minutes: { "web-artifacts": 12.2 }, timeout_minutes: tiers } })[0].weight;
    ok(wa === 40, `a short tier's timeout raised to the long tier's: weighs 40, not its median 12.2 (${wa})`);
    // (Codex round 1 #4: a job named like an Object.prototype property)
    // (the slowest green run of a job, over all its combinations; a failed one doesn't count)
    const at = (name, conclusion, m) => ({ name, conclusion, started_at: "2026-12-01T00:00:00Z", completed_at: new Date(Date.parse("2026-12-01T00:00:00Z") + m * 60000).toISOString() });
    const ds = D0.durations([{ id: 1, jobs: [at("m (1)", "success", 10), at("m (2)", "success", 21.5), at("m (3)", "failure", 40)] }, { id: 2, jobs: [at("m (1)", "success", 12)] }]);
    ok(ds.minutes.m === 12 && ds.slowest_seconds.m === 1290 && ds.samples.m === 3, `durations.json: each job's median and its slowest green run (${ds.minutes.m}, ${ds.slowest_seconds.m} s)`);
    // (Codex on #26393 and #26647: a job split since weighs a raise against its parts' slowest run, not the undivided job's:
    //  checks, 2,991 s in one, then five parts under 35 minutes, raised to 60.  The parts are counted in the runs' own job
    //  lists: whatever the matrix was read from then, for a job of the long tier alone, and not by a pull request's few)
    {
      const run = (id, name, seconds, conclusion = "success") => ({ id, created_at: `2026-12-0${id}T00:00:00Z`, jobs: seconds.map((s, k) => at(seconds.length > 1 ? `${name} (${k + 1})` : name, conclusion, s / 60)) });
      const slowest = (name, runs) => JSON.parse(JSON.stringify(D0.durations(runs, { timeouts: { [name]: 35 } })));
      const each = (d, name, k, timeout) => C.planShards({ jobs: [{ name, runs: k, timeout_minutes: timeout }] }, 1, { durations: d, splits: {} })[0].weight / k;
      const one = run(1, "checks", [2991]), five = run(2, "checks", [660, 780, 600, 610, 620]);
      for (const [what, runs] of [["", [five, one]], [", the older run read first", [one, five]]]) {
        const d = slowest("checks", runs);
        ok(d.slowest_seconds.checks === 780 && d.samples.checks === 6 && each(d, "checks", 5, 60) === 45 && each(d, "checks", 5, 35) < 12, `a split job's slowest run is its parts' (${d.slowest_seconds.checks} s), so their timeout raised from 35 to 60 is seen${what}`);
      }
      const eight = slowest("node-tests", [run(1, "node-tests", Array(5).fill(1800)), run(2, "node-tests", Array(8).fill(900))]);
      ok(eight.slowest_seconds["node-tests"] === 900, `... five shards, then eight: the eight's (${eight.slowest_seconds["node-tests"]} s)`);
      const few = slowest("node-tests", [run(1, "node-tests", Array(8).fill(900)), run(2, "node-tests", [1500, 1400])]);
      ok(few.slowest_seconds["node-tests"] === 900, `... a newer pull request's two of the eight say nothing (${few.slowest_seconds["node-tests"]} s)`);
      const skipped = slowest("export-controls", [run(1, "export-controls", [3000]), run(2, "export-controls", [900, 780]), run(3, "export-controls", [0], "skipped")]);
      ok(skipped.slowest_seconds["export-controls"] === 900, `... nor does a run that skipped it (${skipped.slowest_seconds["export-controls"]} s)`);
      const none = slowest("checks", [run(2, "checks", [660, 780], "failure"), one]);
      ok(none.slowest_seconds.checks === undefined && each(none, "checks", 5, 60) >= 45, "... and with no green run of the parts yet there is none, and no room");
    }
    // (Codex round 1 #1 on #24755: to the second, as a tenth of a minute put a raise on the wrong side: 1799 s allow 47.97
    //  minutes, not 48; 1688 s allow 45.01, not 44.8)
    const edge = (last, timeout) => C.planShards({ jobs: [{ name: "m", runs: 1, timeout_minutes: timeout }] }, 1, { durations: JSON.parse(JSON.stringify(
      D0.durations([600, 1212, last].map((s, id) => ({ id, jobs: [at("m", "success", s / 60)] })), { timeouts: { m: 40 } }))) })[0].weight;
    ok(edge(1799, 48) === 45 && edge(1688, 45) === 20.2, `a slowest run of 1799 s, the timeout raised to 48: past it (${edge(1799, 48)}); of 1688 s, to 45: within it (${edge(1688, 45)})`);
    const ct = D0.durations([{ id: 1, head_sha: "a".repeat(40), jobs: [{ name: "constructor", conclusion: "success", started_at: "2026-12-01T00:00:00Z", completed_at: "2026-12-01T00:14:00Z" }] }],
      { timeouts: D0.planTimeouts([{ jobs: [{ name: "constructor", runs: 1, timeout_minutes: 30 }] }]) });
    const cw = C.planShards({ jobs: [{ name: "constructor", runs: 1, timeout_minutes: 30 }] }, 1, { durations: JSON.parse(JSON.stringify(ct)) })[0].weight;
    const cw0 = C.planShards({ jobs: [{ name: "constructor", runs: 1, timeout_minutes: 30 }] }, 1, { durations: { minutes: { constructor: 14 }, timeout_minutes: {} } })[0].weight;
    ok(ct.timeout_minutes.constructor === 30 && cw === 14 && cw0 === 14, `a job named constructor: its timeout recorded (${ct.timeout_minutes.constructor}), weighed by its median (${cw}, ${cw0})`);
    // (Codex round 1 #3: the timeout recorded is the one the window's runs ran under, not this checkout's: each run's ci.yml)
    const wf = { ["1".repeat(40)]: 40, ["2".repeat(40)]: 120 };
    const wt = D0.windowTimeouts([{ head_sha: "1".repeat(40) }, { head_sha: "2".repeat(40) }, { head_sha: "1".repeat(40) }],
      { workflowAt: (h) => String(wf[h]), plan: (text, long) => ({ jobs: [{ name: "node-tests", runs: 1, timeout_minutes: Number(text) + (long ? 5 : 0) }] }) });
    ok(wt.short["node-tests"] === 40 && wt.long["node-tests"] === 45 && wt.untimed.length === 0, `the window's runs under 40 and 120: 40 recorded, 45 for the long tier (${wt.short["node-tests"]}, ${wt.long["node-tests"]})`);
    // (Codex round 2 #4: a run without its sha, or an older ci.yml this ci-local.py can't plan, is passed over, never
    //  refusing the whole refresh; the rest still recorded)
    const wu = D0.windowTimeouts([{ head_sha: undefined }, { head_sha: "1".repeat(40) }, { head_sha: "3".repeat(40) }],
      { workflowAt: (h) => { if (h === "3".repeat(40)) return "matrix"; return "40"; }, plan: (text) => { if (text === "matrix") throw new Error("unsupported"); return { jobs: [{ name: "node-tests", runs: 1, timeout_minutes: Number(text) }] }; } });
    ok(wu.short["node-tests"] === 40 && JSON.stringify(wu.untimed) === JSON.stringify([null, "3".repeat(40)]), `a run without a sha and an unplannable ci.yml are passed over, named in untimed (${JSON.stringify(wu)})`);
    const wn = D0.windowTimeouts([{ head_sha: "3".repeat(40) }], { workflowAt: () => "x", plan: () => { throw new Error("unsupported"); } });
    ok(Object.keys(wn.short).length === 0 && Object.keys(wn.long).length === 0, "... and a window none of whose ci.yml can be planned records no timeouts (medians weigh as before)");
    // (Codex round 2 #3: the long tier's plan is compared with the long tier's timeouts: web-artifacts 20 short, 40 long)
    const tl = { minutes: { "web-artifacts": 12.2 }, timeout_minutes: { "web-artifacts": 20 }, timeout_minutes_long: { "web-artifacts": 40 } };
    const lw = (t) => C.planShards({ long: true, jobs: [{ name: "web-artifacts", runs: 1, timeout_minutes: t }] }, 1, { durations: tl })[0].weight;
    const sw = (t) => C.planShards({ jobs: [{ name: "web-artifacts", runs: 1, timeout_minutes: t }] }, 1, { durations: tl })[0].weight;
    ok(lw(40) === 12.2 && lw(45) === 45 && sw(20) === 12.2 && sw(40) === 40, `each tier against its own recorded timeouts: long 40 kept (${lw(40)}), long 45 raised (${lw(45)}), short 20 kept (${sw(20)}), short 40 raised (${sw(40)})`);
  }
  const total = 4 * 9 + 13 + 10 + 3 + 3 * 14 + 2 * 10 + 45 + 3 * sh.filter((s) => s.engine).length;
  ok(Math.abs(sh.reduce((t, s) => t + s.weight, 0) - total) < 0.01, `weights are the medians, plus engine-wasm's for each shard that builds (${total})`);
  const e = sh.find((s) => s.engine);
  const lim = (n) => { const j = plan.jobs.find((x) => x.name === C.unitJob(n)); return j.timeout_minutes * (n.includes(".") && !n.endsWith("+") ? 1 : j.runs); };
  ok(e.minutes === e.jobs.reduce((t, n) => t + lim(n), 0) + 60,
    "a shard's limit is its units' timeouts (the last, i+, the whole job's: a PR may add combinations) plus the engine build's (engine-wasm's timeout)");
  {
    // (Codex #2: a matrix a PR grows: the last unit runs the new combinations within its job's whole limit)
    const g = C.planShards({ units: true, jobs: [{ name: "web-sync", runs: 2, timeout_minutes: 30 }] }, 2, { units: true, durations: { minutes: { "web-sync": 26 } } });
    const last = g.find((x) => x.jobs.includes("web-sync.1+"));
    ok(last.minutes === 60 && g.find((x) => x.jobs.includes("web-sync.0")).minutes === 30, `the i+ unit's limit is the job's whole (2 x 30 = 60, so 3 combinations of 26 fit in 60 + 20), the others one combination's (${g.map((x) => x.minutes)})`);
    // (Codex #6: a train's Train-Jobs plan without engine-wasm still counts the build in a building shard's limit)
    const T6 = await import("../ci/pretest/train.mjs");
    const fp = T6.filterPlan({ units: true, jobs: [{ name: "engine-wasm", runs: 1, timeout_minutes: 18 }, { name: "node-tests", runs: 1, timeout_minutes: 40 }] }, ["node-tests"]);
    const ts = C.planShards(fp, 2, { units: true, engineBuild: true, durations: { minutes: {} } });
    const b = ts.find((x) => x.engine);
    ok(fp.engineWasm?.timeout_minutes === 18 && b && b.minutes === 40 + 18, `a partial train's building shard counts the build: 40 + 18 (+ 20 margin at exec) (${b?.minutes})`);
  }
  {
    // (#24002: a job split into parts after its median was recorded: the parts share the whole's weight, where each
    //  weighed all of it and the split looked like twice the work)
    const splits = { m: { since: "2026-12-24", timeout_minutes: 40, whole: 100, parts: { a: 60, b: 45 } } };
    const pw = ({ runs = 2, timeout = 40, last = "2026-12-13T12:35:57Z", rec = 40, name = "m", units = true, before } = {}) =>
      C.planShards({ units: true, jobs: [{ name, runs, timeout_minutes: timeout }] }, runs, { units, splits: before ? { m: { ...splits.m, runs: before } } : splits, durations: { minutes: { [name]: 20 }, timeout_minutes: { [name]: rec }, ...(last ? { window: { last } } : {}) } })
        .map((s) => `${s.jobs}:${s.weight}`).join(" ");
    const is = (got, want, what) => ok(got === want, `${what} (${got})`);
    is(pw(), "m.0:12 m.1+:9", "a job split since its median: each part weighs its share, in the matrix's order");
    is(pw({ before: 2 }), "m.0:24 m.1+:18", "... of both the parts it had before, when it was split already and the median is one part's");
    is(pw({ units: false }), "m:21", "... and the job kept whole, their sum");
    is(pw({ rec: 30 }), "m.0:24 m.1+:18", "... a share of the raised timeout when the split's own timeout is above the recorded one");
    is(pw({ timeout: 44 }), "m.0:44 m.1+:44", "... all of it for each part once the timeout is raised past the split's");
    is(pw({ last: "2026-12-24T03:00:00Z" }), "m.0:20 m.1+:20", "... and with medians recorded since the split");
    is(pw({ last: null }), "m.0:20 m.1+:20", "... or with no window recorded");
    is(pw({ runs: 3 }), "m.0:20 m.1:20 m.2+:20", "... and with a part added");
    is(pw({ name: "constructor" }), "constructor.0:20 constructor.1+:20", "... and another job's name, even one every object has, is no split");
    // (the table is ci.yml's: the same parts in the same order, under a timeout ci.yml has)
    const wf = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
    const jobText = (n) => wf.split(`\n  ${n}:\n`)[1]?.split(/\n  [a-z0-9-]+:\n/)[0] ?? "";
    for (const [n, x] of Object.entries(C.SPLITS)) {
      // (web-sync's are ci-paths.mjs's list, web_sync_shards: the short tier's, before what the long tier adds)
      const listed = jobText(n).includes("shard: ${{ fromJSON(needs.changes.outputs.web_sync_shards) }}") && readFileSync(join(root, "scripts/ci-paths.mjs"), "utf8").match(/web_sync_shards: JSON\.stringify\(\[(.*?), \.\.\.\(long/)?.[1];
      // (web-runner's too, web_runner_shards: a whole run's, not the one of a fast pull request)
      const halves = jobText(n).includes("shard: ${{ fromJSON(needs.changes.outputs.web_runner_shards) }}") && readFileSync(join(root, "scripts/ci-paths.mjs"), "utf8").match(/web_runner_shards = JSON\.stringify\(prFast \? \["1\/1"\] : \[(.*?)\]\)/)?.[1];
      const line = listed || halves || (jobText(n).match(/^ {8}(?:part|shard): \[(.*)\]$/m)?.[1] ?? "");
      const parts = [...line.matchAll(/"([^"]*)"|([^\s,"][^,"]*)/g)].map((m) => m[1] ?? m[2]);
      // (web-artifacts' is the long tier's choice, `long == 'true' && 40 || 20`: the short tier's is the row's)
      const t = Number(jobText(n).match(/^ {4}timeout-minutes: (?:\$\{\{.* \|\| )?(\d+)/m)?.[1]);
      ok(parts.length > 1 && JSON.stringify(parts) === JSON.stringify(Object.keys(x.parts)) && t === x.timeout_minutes, `SPLITS.${n} has ci.yml's parts in its order, and its timeout (${JSON.stringify(parts)}, ${t})`);
      const sum = Object.values(x.parts).reduce((a, b) => a + b, 0);
      // (a setup is under a sixth of the whole: one more for each part after the first)
      ok(sum >= x.whole && sum < (1 + (parts.length - 1) / 6) * x.whole, `... which add up to the whole and ${parts.length - 1} more setups (${sum} of ${x.whole} s)`);
    }
  }
  {
    // (#24083: a job newer than the medians weighs its estimate until the next refresh, never by a row in durations.json)
    const estimates = { m: { since: "2026-12-25", timeout_minutes: 20, runs: 1, minutes: 3 } };
    const pw = ({ runs = 1, timeout = 20, last = "2026-12-13T12:35:57Z", minutes = {}, name = "m" } = {}) =>
      C.planShards({ units: true, jobs: [{ name, runs, timeout_minutes: timeout }] }, 1, { estimates, durations: { minutes, ...(last ? { window: { last } } : {}) } })[0].weight;
    const is = (got, want, what) => ok(got === want, `${what} (${got})`);
    is(pw(), 3, "a job newer than the medians: its estimate");
    is(pw({ minutes: { m: 7 } }), 7, "... its own median once there is one");
    is(pw({ last: "2026-12-25T03:00:00Z" }), 20, "... its timeout after a refresh that didn't measure it: the estimate has ended");
    is(pw({ last: null }), 20, "... and with no window recorded");
    is(pw({ timeout: 25 }), 25, "... and with its timeout raised past the estimate's");
    is(pw({ timeout: 2 }), 2, "... never more than its timeout");
    is(pw({ runs: 2 }), 40, "... and with runs added");
    is(pw({ name: "constructor" }), 20, "... and another job's name, even one every object has, has no estimate");
    const wf = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
    for (const [n, x] of Object.entries(C.ESTIMATES)) {
      const t = Number(wf.split(`\n  ${n}:\n`)[1]?.split(/\n  [a-z0-9-]+:\n/)[0]?.match(/^ {4}timeout-minutes: (\d+)/m)?.[1]);
      ok(t === x.timeout_minutes && x.minutes > 0 && x.minutes < t && /^\d{4}-\d{2}-\d{2}$/.test(x.since), `ESTIMATES.${n} has ci.yml's timeout (${t})`);
      ok(!Object.hasOwn(C.DURATIONS.minutes, n) || C.DURATIONS.window.last >= x.since, `... and no row in durations.json, which GitHub's runs alone write`);
    }
  }
  const one = C.planShards(plan, 1, { units: true, engineBuild: true, durations });
  ok(one.length === 1 && !one[0].engine, "one shard: no build split (engine-wasm's own job rebuilds, as before)");
  const old = C.planShards(plan, 4, { durations });
  ok(old.some((s) => ["engine-rust", "engine-wasm", "node-tests", "engine-cpython"].every((n) => s.jobs.includes(n))) && !old.some((s) => s.engine) && !old.flatMap((s) => s.jobs).some((n) => n.includes(".")),
    "without the options, the plan is as before: the engine group together, jobs whole (oneshot's)");
  ok(C.planShards({ ...plan, units: false }, 4, { units: true, durations }).flatMap((s) => s.jobs).every((n) => !n.includes(".")), "a plan whose ci-local can't take job#i isn't split");
  ok(C.SHARDS === 11 && C.parseArgs(["--prs", "1", "--bare", "/b", "--master-checkout", "/m", "--out", "/o"]).shards === 11, "11 shards by default");

  // (the coordinator: the current ci.yml at the default shard count, by GitHub's medians: no shard over 96 GitHub-minutes, so a
  //  job's growth that breaks the 120-minute budget fails here, in review.  The medians are those of Dec 28 2026: with Dec
  //  25's, 8 shards held 95.6, and with Dec 28's 121.9, as the jobs' own times had grown by about a fifth and the parts of
  //  the split jobs are measured now; so there are 11 shards.  It moves with the time the jobs take: with a refresh of
  //  durations.json, a new job, or a timeout past the room for a slow machine, controller.mjs ROOM)
  const r = spawnSync("python3", ["scripts/ci-local.py", "--list-json"], { cwd: root, encoding: "utf8" });
  const cur = JSON.parse(r.stdout);
  const s8 = C.planShards(cur, C.SHARDS, { units: true, engineBuild: true });
  const max = Math.max(...s8.map((s) => s.weight));
  ok(s8.length === C.SHARDS && max <= 96, `this ci.yml at ${C.SHARDS} shards: the heaviest shard is ${max} GitHub-minutes (at most 96): ${s8.map((s) => s.weight).join(", ")}`);
  {
    // (#6181: node-tests made 75 minutes slower, its timeout raised to 120, against medians recorded under this ci.yml's
    //  timeouts: the guard sees it, where the medians alone left the heaviest shard as it was)
    //  (Codex round 1 #6: no fixed total asserted, so a valid change to node-tests' matrix doesn't fail this row)
    //  (Codex round 2 #2: compared with the medians alone, not with the checked-in snapshot's recorded timeouts, which a
    //  valid PR's raise elsewhere moves)
    const rec = { ...C.DURATIONS, timeout_minutes: Object.fromEntries(cur.jobs.map((j) => [j.name, j.timeout_minutes])) };
    const slow = { ...cur, jobs: cur.jobs.map((j) => (j.name === "node-tests" ? { ...j, timeout_minutes: 120 } : j)) };
    const plans = (p) => C.planShards(p, 8, { units: true, engineBuild: true, durations: rec });
    const heaviest = (p) => Math.max(...plans(p).map((s) => s.weight));
    const nt = plans(slow).filter((s) => s.jobs.some((n) => C.unitJob(n) === "node-tests"));
    // (each unit's own weight, not only its shard's, which other jobs fill past 45: Codex round 1 #2 on #24755)
    const unit = C.planShards({ ...slow, jobs: slow.jobs.filter((j) => j.name === "node-tests") }, 1, { units: true, durations: rec })[0].weight / slow.jobs.find((j) => j.name === "node-tests").runs;
    const alone = Math.max(...C.planShards(cur, 8, { units: true, engineBuild: true, durations: { ...C.DURATIONS, timeout_minutes: {} } }).map((s) => s.weight));
    ok(heaviest(cur) === alone && unit === 45 && nt.length > 0 && nt.every((s) => s.weight >= 45),
      `node-tests' timeout raised to 120: each of its units weighs 45 (${unit}), so each shard holding one of its units weighs at least 45 (${nt.map((s) => s.weight)}; heaviest ${heaviest(slow)}, unchanged ${heaviest(cur)})`);
  }
  {
    // (Codex's narrow check on #11096: the checked-in snapshot itself records the timeouts its medians ran under, both
    //  tiers', so a raise in a PR's ci.yml weighs in this guard as it is, not only with a table made here: without them
    //  node-tests raised to 120 weighed 14.3 a unit and the 8-shard guard passed at 58.7)
    const untimedJobs = (rec, plan) => plan.jobs.filter((j) => !C.EXCLUDE.includes(j.name) && Number.isFinite(Number(C.DURATIONS.minutes?.[j.name])) && typeof rec?.[j.name] !== "number").map((j) => j.name);
    const curLongPlan = JSON.parse(spawnSync("python3", ["scripts/ci-local.py", "--list-json", "--long"], { cwd: root, encoding: "utf8" }).stdout);
    const missShort = untimedJobs(C.DURATIONS.timeout_minutes, cur), missLong = untimedJobs(C.DURATIONS.timeout_minutes_long, curLongPlan);
    ok(missShort.length === 0 && missLong.length === 0, `durations.json records each timed job's timeout, both tiers (missing: ${[...missShort, ...missLong].join(" ") || "none"})`);
    const slow = { ...cur, jobs: cur.jobs.map((j) => (j.name === "node-tests" ? { ...j, timeout_minutes: 120 } : j)) };
    const nt = C.planShards(slow, 8, { units: true, engineBuild: true }).filter((s) => s.jobs.some((n) => C.unitJob(n) === "node-tests"));
    const unit = C.planShards({ ...slow, jobs: slow.jobs.filter((j) => j.name === "node-tests") }, 1, { units: true })[0].weight / slow.jobs.find((j) => j.name === "node-tests").runs;
    ok(unit === 45 && nt.length > 0 && nt.every((s) => s.weight >= 45), `node-tests raised to 120 against the checked-in snapshot: each of its units weighs 45 (${unit}), each shard holding one at least that (${nt.map((s) => s.weight)})`);
  }
  // (the long tier's plan, which trains use: its own guard, 108, as it has more jobs; and every shard count
  //  from 2, by hand too, keeps engine-wasm's own job apart from the builds (the test review on #6177))
  // (long: as masterPlan's, so planShards weighs it against the long tier's recorded timeouts)
  const curLong = { ...JSON.parse(spawnSync("python3", ["scripts/ci-local.py", "--list-json", "--long"], { cwd: root, encoding: "utf8" }).stdout), long: true };
  const l8 = C.planShards(curLong, C.SHARDS, { units: true, engineBuild: true });
  const maxL = Math.max(...l8.map((s) => s.weight));
  ok(maxL <= 108, `the long tier's plan at ${C.SHARDS} shards: the heaviest shard is ${maxL} GitHub-minutes (at most 108)`);
  for (const [tier, p] of [["short", cur], ["long", curLong]]) {
    const bad = [2, 3, 4, 5, 6, 7, 8, 11, 16].filter((k) => {
      try { const x = C.planShards(p, k, { units: true, engineBuild: true }); return !x.every((sh) => !(sh.engine && sh.jobs.includes("engine-wasm"))) || x.flatMap((sh) => sh.jobs).length !== new Set(x.flatMap((sh) => sh.jobs)).size; } catch { return true; }
    });
    ok(bad.length === 0, `the ${tier} plan at 2 to 16 shards: planned, each unit once, engine-wasm never with a build${bad.length ? ` (fails at ${bad.join(",")})` : ""}`);
  }
  ok(Object.keys(C.DURATIONS.minutes ?? {}).length > 0 && C.DURATIONS.window?.runs >= 40, `durations.json is GitHub's (scripts/pretest-durations.mjs), over ${C.DURATIONS.window?.runs} runs`);
  const missing = cur.jobs.filter((j) => !C.EXCLUDE.includes(j.name) && !Number.isFinite(Number(C.DURATIONS.minutes?.[j.name])) && C.estimated(j) === null).map((j) => j.name);
  ok(missing.length <= 3, `at most 3 planned jobs without a GitHub median or an estimate that holds (weighed by timeout): ${missing.join(" ") || "none"}`);

  // (the worker's side: units as ci-local's job#i, report entries back under their units)
  ok(W.onlyItems(["a", "b.2", "b.3+"]).join() === "a,b#2,b#3+", "units are ci-local's job#i and job#i+");
  ok(W.unitOf(["a", "b.0", "b.2+"], "a", 3) === "a" && W.unitOf(["b.0", "b.2+"], "b", 0) === "b.0" && W.unitOf(["b.0", "b.2+"], "b", 4) === "b.2+" && W.unitOf(["b.0", "b.2+"], "b", 1) === null
    && W.unitOf(["b.1+", "b.3+"], "b", 4) === "b.3+" && W.unitOf(["b.0"], "c", 0) === null, "a report entry goes to its unit: the job whole, its combination, or the last i+ below it; else none");
  ok(W.parseArgs(["--repo", "r", "--master", "a".repeat(40), "--head", "b".repeat(40), "--tree", "c".repeat(40), "--jobs", "x.0,x.1+,y", "--out", "o", "--engine-build"]).engineBuild === true, "the worker takes units and --engine-build");
  for (const bad of ["x.a", "x.1.2", "x.+", "x.12345"]) {
    let threw = false;
    try { W.parseArgs(["--repo", "r", "--master", "a".repeat(40), "--head", "b".repeat(40), "--tree", "c".repeat(40), "--jobs", bad, "--out", "o"]); } catch { threw = true; }
    ok(threw, `... and refuses a unit outside the form (${bad})`);
  }
  ok(JSON.stringify(C.workerArgv({ repo: "r", master: "a", head: "b", tree: "c", jobs: ["x.0"], long: false, engine: true }).slice(-1)) === '["--engine-build"]'
    && !C.workerArgv({ repo: "r", master: "a", head: "b", tree: "c", jobs: ["x"], long: false }).includes("--engine-build"), "the controller asks for the build only for a shard that builds");

  // (readResult: the build believed only for a shard that asked for one, and only in its own form)
  const T2 = "c".repeat(40);
  const res = (engine) => Buffer.from(JSON.stringify({ v: 1, tree: T2, error: null, failed: false, jobs: [{ name: "node-tests.0", ok: true, seconds: 5 }], engine }));
  const ushard = { jobs: ["node-tests.0"], runs: { "node-tests.0": 1 }, engine: true };
  const D = "d".repeat(64);
  ok(C.readResult(res({ ok: true, digest: D }), { tree: T2, shard: ushard }).engine.digest === D && C.readResult(res({ ok: true, digest: D }), { tree: T2, shard: ushard }).jobs["node-tests.0"] === "pass", "a unit's result and the shard's build digest are read");
  ok(C.readResult(res({ ok: true, digest: "x" }), { tree: T2, shard: ushard }).engine.ok === false && C.readResult(res(null), { tree: T2, shard: ushard }).engine.ok === false, "... a digest out of form, or none, is no build");
  ok(!("engine" in C.readResult(res({ ok: true, digest: D }), { tree: T2, shard: { ...ushard, engine: false } })), "... and a shard that didn't ask for one has none");

  // (measurePr: the builds' digests equal or the run is red, and the line says them)
  const builds = (d0, d1) => fakeVm({ fetch: (name) => Buffer.from(JSON.stringify({ v: 1, tree: T2, error: null, failed: false, jobs: [{ name: "node-tests.0", ok: true, seconds: 5 }, { name: "node-tests.1+", ok: true, seconds: 5 }], engine: { ok: true, digest: name.endsWith("-0") ? d0 : d1 } })) });
  const two = [{ jobs: ["node-tests.0"], runs: { "node-tests.0": 1 }, minutes: 30, weight: 14, engine: true }, { jobs: ["node-tests.1+"], runs: { "node-tests.1+": 1 }, minutes: 30, weight: 14, engine: true }];
  const same = await C.measurePr(builds(D, D), { pr: 7, master: M, head: H, tree: T2, shards: two, repo: C.REPO, long: false, run: "7-r" });
  ok(same.outcome === "green" && same.engine_digests.length === 2 && same.engine_digests.every((x) => x.digest === D && x.ok) && !("why" in same), "two shards that built the same engine: green, both digests on the line");
  const diff = await C.measurePr(builds(D, "e".repeat(64)), { pr: 7, master: M, head: H, tree: T2, shards: two, repo: C.REPO, long: false, run: "7-r" });
  ok(diff.outcome === "red" && diff.why === "engine_digest_mismatch" && diff.engine_digests.map((x) => x.digest[0]).join() === "d,e", "two different engines: red, engine_digest_mismatch, the digests on the line");
  const G = await import("../ci/pretest/github.mjs");
  ok(G.checkText(same).summary.includes(`- engine builds: 2 shards, one digest ${D.slice(0, 16)}`) && G.checkText(diff).summary.includes("(differ: red)"), "the check run's summary gives the builds' digests");
  ok(G.checkText(same).title.includes("2 jobs"), "... and counts the units as jobs");

  // (Codex round 1, the controller's side)
  {
    // #1: a unit beyond M's combinations (the PR shrank the matrix) passes, believed only for this shard's own combination units
    const sh1 = { jobs: ["web-sync.0", "web-sync.1", "web-sync.2+", "other"], runs: { "web-sync.0": 1, "web-sync.1": 1, "web-sync.2+": 1, other: 1 } };
    const b1 = (beyond) => Buffer.from(JSON.stringify({ v: 1, tree: T2, error: null, failed: false, beyond, jobs: [{ name: "web-sync.0", ok: true, seconds: 1 }, { name: "web-sync.1", ok: true, seconds: 1 }] }));
    const r1 = C.readResult(b1(["web-sync.2+"]), { tree: T2, shard: sh1 });
    ok(r1.jobs["web-sync.2+"] === "pass" && r1.jobs.other === "missing", `a shrunk matrix: the unit past M's combinations passes, a job not run is still missing (${JSON.stringify(r1.jobs)})`);
    const r1b = C.readResult(b1(["other", "web-sync.9", "x.0"]), { tree: T2, shard: sh1 });
    ok(r1b.jobs.other === "missing" && r1b.jobs["web-sync.2+"] === "missing", "... beyond is believed only for this shard's own combination units, never a whole job");
    // backlog: a digest that isn't a string of 64 hex is no build; a build asked for and not reported leaves the engine units missing
    const eb = (engine) => Buffer.from(JSON.stringify({ v: 1, tree: T2, error: null, failed: false, jobs: [{ name: "node-tests.0", ok: true, seconds: 5 }], ...(engine === undefined ? {} : { engine }) }));
    ok(C.readResult(eb({ ok: true, digest: ["f".repeat(64)] }), { tree: T2, shard: ushard }).engine.ok === false, "a digest that's an array, not a string, is no build");
    const none = C.readResult(eb(undefined), { tree: T2, shard: ushard });
    ok(none.engine.ok === false && none.jobs["node-tests.0"] === "missing", "a build asked for and not reported: its engine units are missing (red), never green");
    // #8: two different successful builds are red even with a shard lost to infra; the summary agrees
    const three = [...two, { jobs: ["x"], runs: { x: 1 }, minutes: 30, weight: 1 }];
    const pre = fakeVm({ exec: (name) => (name.includes("-2") ? { code: null, preempted: true } : { code: 0 }), fetch: (name) => Buffer.from(JSON.stringify({ v: 1, tree: T2, error: null, failed: false, jobs: [{ name: "node-tests.0", ok: true, seconds: 5 }, { name: "node-tests.1+", ok: true, seconds: 5 }], engine: { ok: true, digest: name.endsWith("-0") ? D : "e".repeat(64) } })) });
    const l8 = await C.measurePr(pre, { pr: 7, master: M, head: H, tree: T2, shards: three, repo: C.REPO, long: false, run: "7-r" });
    ok(l8.outcome === "red" && l8.why === "engine_digest_mismatch", `two different engines are red even when another shard is lost to infra (${l8.outcome})`);
    ok(G.checkText(l8).summary.includes("- outcome: red") && G.checkText(l8).summary.includes("(differ: red)"), "... and the summary's outcome and digest line agree");
    // backlog: digests sharing their first 16 hex digits are still two
    const pfx = { ...same, engine_digests: [{ shard: 0, ok: true, digest: "f".repeat(16) + "a".repeat(48) }, { shard: 1, ok: true, digest: "f".repeat(16) + "b".repeat(48) }] };
    ok(!G.checkText(pfx).summary.includes("one digest") && G.checkText(pfx).summary.includes("(differ: red)"), "the summary compares digests whole: a shared 16-digit prefix is still two engines");
    // #7: a train's shards get the 60-minute alarm too
    const Tr = await import("../ci/pretest/train.mjs");
    ok(/alarm: C\.shardAlarm\(log, `train \$\{id\}`\)/.test(readFileSync(join(root, "ci", "pretest", "train.mjs"), "utf8")), "a train's measurement sets the shard alarm, as a PR's does");
    const said = [];
    C.shardAlarm((l) => said.push(l), "train t1")(3, { jobs: ["a", "b"], weight: 12.5, engine: true });
    ok(said[0] === "train t1: shard 3 still running at 60 min (2 jobs, weight 12.5 GitHub-min, engine build): a b", `the alarm's line names the run, shard, jobs and weight (${said[0]})`);
    // #9: the duration window is filled from later pages past an unreadable run, or nothing is written
    const D9 = await import("./pretest-durations.mjs");
    const all = Array.from({ length: 101 }, (_, i) => ({ id: 1000 - i, created_at: `2026-12-07T${String(i % 24).padStart(2, "0")}:00:00Z` }));
    const w9 = D9.readWindow({ list: (page) => all.slice((page - 1) * 100, page * 100), jobs: (id) => { if (id === 1000) throw new Error("502"); return []; }, window: 100 });
    ok(w9.runs.length === 100 && JSON.stringify(w9.unread) === "[1000]" && w9.runs.at(-1).id === 900, `a window of 100 with the newest run unreadable is filled from page 2 (${w9.runs.length} runs, unread ${w9.unread})`);
    // (Codex round 2 #3: a new success between page reads shifts run 901 onto page 2: it's counted once, 900 still read)
    const shifted = [{ id: 1001, created_at: "2026-12-08T00:00:00Z" }, ...all];
    const w9s = D9.readWindow({ list: (page) => (page === 1 ? all.slice(0, 100) : shifted.slice(100, 200)), jobs: (id) => { if (id === 1000) throw new Error("502"); return []; }, window: 100 });
    ok(w9s.runs.length === 100 && new Set(w9s.runs.map((r) => r.id)).size === 100 && w9s.runs.some((r) => r.id === 900) && w9s.runs.filter((r) => r.id === 901).length === 1,
      `pages that overlap (the list shifted between reads) count each run once: 100 distinct, 900 included (${new Set(w9s.runs.map((r) => r.id)).size} distinct)`);
    const short = D9.readWindow({ list: (page) => (page === 1 ? all.slice(0, 40) : []), jobs: (id) => { if (id % 2) throw new Error("502"); return []; }, window: 40 });
    ok(short.runs.length < 40, "... and one GitHub can't fill comes back short, which the script refuses to write");
    ok(readFileSync(join(root, "scripts", "pretest-durations.mjs"), "utf8").split("\n").some((l) => l.includes("if (runs.length < window)") && l.includes("process.exit(1)")), "the script exits 1, writing nothing, when the window comes back short");
    // (#6181, Codex round 1 #3 and #5: the script end to end, offline (a gh on PATH serving one run), from a checkout whose
    //  path has a space: the run ran master's older ci.yml, node-tests at 40; this checkout has raised it to 120)
    const d5 = mkdtempSync(join(tmpdir(), "pretest-durations-"));
    try {
      const co = join(d5, "a b");
      mkdirSync(join(co, "scripts"), { recursive: true });
      mkdirSync(join(co, ".github", "workflows"), { recursive: true });
      mkdirSync(join(d5, "bin"));
      for (const f of ["pretest-durations.mjs", "ci-local.py"]) copyFileSync(join(root, "scripts", f), join(co, "scripts", f));
      const wf5 = (t) => writeFileSync(join(co, ".github", "workflows", "ci.yml"), `name: t\non: push\njobs:\n  node-tests:\n    runs-on: ubuntu-24.04\n    timeout-minutes: ${t}\n    steps:\n      - run: "true"\n`);
      // (the long tier's own timeout, 60, too: a plan kept for the one tier is never the other's)
      wf5("${{ needs.changes.outputs.long == 'true' && 60 || 40 }}");
      git(co, "init", "-q", "-b", "master");
      git(co, "add", ".");
      git(co, "commit", "-q", "-m", "40");
      const old = git(co, "rev-parse", "HEAD");
      wf5(120);
      git(co, "commit", "-q", "-am", "120");
      writeFileSync(join(d5, "bin", "gh"), `#!/usr/bin/env node
const a = process.argv.slice(2).join(" ");
if (a.includes("/jobs")) console.log(JSON.stringify({ jobs: [{ name: "node-tests", conclusion: "success", started_at: "2026-12-01T00:00:00Z", completed_at: "2026-12-01T00:14:00Z" }] }));
else if (a.includes("/runs?")) console.log(JSON.stringify({ workflow_runs: [{ id: 5, created_at: "2026-12-01T00:00:00Z", head_sha: "${old}" }] }));
else process.exit(1);
`, { mode: 0o755 });
      const outP = join(co, "out.json");
      const r5 = spawnSync("node", [join(co, "scripts", "pretest-durations.mjs"), "--window", "1", "--out", outP], { cwd: d5, encoding: "utf8", env: { ...process.env, PATH: `${join(d5, "bin")}:${process.env.PATH}` } });
      const j5 = r5.status === 0 ? JSON.parse(readFileSync(outP, "utf8")) : {};
      ok(r5.status === 0 && j5.minutes?.["node-tests"] === 14 && j5.timeout_minutes?.["node-tests"] === 40 && j5.timeout_minutes_long?.["node-tests"] === 60,
        `the script from a checkout with a space in its path records the timeouts the run ran under, 40 and the long tier's 60, not this checkout's 120 (exit ${r5.status}, ${JSON.stringify([j5.timeout_minutes, j5.timeout_minutes_long])}${r5.status ? `: ${r5.stderr.trim().split("\n").pop()}` : ""})`);
      // (Codex round 2 #4: the run's ci.yml is one this ci-local.py can't plan (a timeout from the matrix): its median is
      //  still written, as master's, with no timeout recorded and the sha named in untimed)
      writeFileSync(join(co, ".github", "workflows", "ci.yml"), `name: t\non: push\njobs:\n  node-tests:\n    runs-on: ubuntu-24.04\n    timeout-minutes: \${{ matrix.minutes }}\n    strategy:\n      matrix:\n        minutes: [40, 60]\n    steps:\n      - run: "true"\n`);
      git(co, "commit", "-q", "-am", "matrix");
      const mx = git(co, "rev-parse", "HEAD");
      writeFileSync(join(d5, "bin", "gh"), readFileSync(join(d5, "bin", "gh"), "utf8").replace(old, mx));
      wf5(120);
      git(co, "commit", "-q", "-am", "120 again");
      const r6 = spawnSync("node", [join(co, "scripts", "pretest-durations.mjs"), "--window", "1", "--out", outP], { cwd: d5, encoding: "utf8", env: { ...process.env, PATH: `${join(d5, "bin")}:${process.env.PATH}` } });
      const j6 = r6.status === 0 ? JSON.parse(readFileSync(outP, "utf8")) : {};
      ok(r6.status === 0 && j6.minutes?.["node-tests"] === 14 && JSON.stringify(j6.timeout_minutes) === "{}" && JSON.stringify(j6.window?.untimed) === JSON.stringify([mx]),
        `a window run under a ci.yml this ci-local.py can't plan: the median written, no timeout recorded, its sha named (exit ${r6.status}, ${JSON.stringify(j6.timeout_minutes)}, ${JSON.stringify(j6.window?.untimed)}${r6.status ? `: ${r6.stderr.trim().split("\n").pop()}` : ""})`);
    } finally {
      rmSync(d5, { recursive: true, force: true });
    }
  }

  // (the soft alarm: at ALARM_MIN, once for each shard still at work, never for one done)
  {
    let fire = null, cleared = false;
    const timer = (f, ms) => { fire = { f, ms }; return { unref() {} }; };
    const saw = [];
    let release;
    const gate = new Promise((r) => (release = r));
    const slow = fakeVm({ exec: async (name) => { if (name.endsWith("-1")) await gate; return { code: 0 }; }, fetch: () => greenResult });
    const p = C.measurePr(slow, { pr: 7, master: M, head: H, tree: T, shards: [shard, { ...shard }], repo: C.REPO, long: false, run: "7-r", alarm: (i, s) => saw.push(i), timer });
    await new Promise((r) => setTimeout(r, 20));
    ok(fire && fire.ms === C.ALARM_MIN * 60_000 && C.ALARM_MIN === 60, "the alarm is set for 60 minutes after the run's start");
    fire.f();
    release();
    const line = await p;
    ok(JSON.stringify(saw) === "[1]" && line.outcome === "green", `... and names only the shard still at work (${saw.join()})`);
  }

  // (the worker end to end: units through ci-local's job#i, and its own engine build with the digest)
  const d9 = mkdtempSync(join(tmpdir(), "pretest-units-"));
  try {
    const o = join(d9, "origin");
    mkdirSync(join(o, "scripts"), { recursive: true });
    mkdirSync(join(o, ".github", "workflows"), { recursive: true });
    copyFileSync(join(root, "scripts", "ci-local.py"), join(o, "scripts", "ci-local.py"));
    writeFileSync(join(o, "scripts", "wasm-fetch.mjs"), "import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync('wasm', { recursive: true });\nwriteFileSync('wasm/sagebrush-engine.wasm', 'pinned');\n");
    // (the build: a partial one writes a module and fails; a hanging one leaves a helper that would write a marker later)
    writeFileSync(join(o, "scripts", "build-engine.mjs"), [
      "import { writeFileSync } from 'node:fs';", "import { spawn } from 'node:child_process';",
      "if (process.env.PRETEST_BUILD_FAIL) { writeFileSync('wasm/sagebrush-engine.wasm', 'partial'); process.exit(4); }",
      "if (process.env.PRETEST_BUILD_HANG) { spawn(process.execPath, ['-e', `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(process.env.PRETEST_BUILD_HANG)}, 'late'), 3000)`], { stdio: 'ignore' }); setInterval(() => {}, 1000); }",
      "else writeFileSync('wasm/sagebrush-engine.wasm', 'built from M');", ""].join("\n"));
    writeFileSync(join(o, "scripts", "check-fresh-wasm.mjs"), "process.exit(0);\n");
    writeFileSync(join(o, ".github", "workflows", "ci.yml"),
      "name: t\non: push\njobs:\n  node-tests:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    strategy:\n      matrix:\n        k: [a, b, c]\n    steps:\n      - env:\n          ENGINE_FULL: \"false\"\n        run: test \"$ENGINE_FULL\" = true && grep -qx 'built from M' wasm/sagebrush-engine.wasm && test -f wasm/fixtures/f.txt && test -f wasm/cache/warm.bin && echo ${{ matrix.k }} >> ran.txt\n  other:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: grep -qx pinned wasm/sagebrush-engine.wasm && test -f wasm/fixtures/f.txt && test -f wasm/cache/warm.bin\n");
    // (wasm/ as the repository has it: a tracked fixture in a directory of its own, and an ignored warm cache, neither of
    //  which any restore may touch: Codex round 2)
    mkdirSync(join(o, "wasm", "fixtures"), { recursive: true });
    writeFileSync(join(o, "wasm", "fixtures", "f.txt"), "fixture\n");
    writeFileSync(join(o, ".gitignore"), "wasm/*.wasm\nwasm/cache/\nran.txt\n");
    git(o, "init", "-q", "-b", "master");
    git(o, "add", ".");
    git(o, "commit", "-q", "-m", "base");
    const mm = git(o, "rev-parse", "HEAD");
    const env9 = join(d9, "env.json");
    writeFileSync(env9, JSON.stringify({}));
    const go = (extra = {}, jobs = "node-tests.0,node-tests.1+,other", flag = ["--engine-build"]) => {
      const repo = join(d9, `repo-${Math.random().toString(36).slice(2)}`);
      git(d9, "clone", "-q", o, repo);
      mkdirSync(join(repo, "wasm", "cache"), { recursive: true });
      writeFileSync(join(repo, "wasm", "cache", "warm.bin"), "warm");
      const out = join(d9, `r-${Math.random().toString(36).slice(2)}.json`);
      spawnSync("node", [workerPath, "--repo", o, "--master", mm, "--head", mm, "--tree", git(o, "rev-parse", "HEAD^{tree}"), "--jobs", jobs, "--out", out, "--dir", repo, "--env", env9, ...flag],
        { encoding: "utf8", env: { ...process.env, ...extra }, timeout: 120_000 });
      // (a worker that didn't finish within 2 minutes, a process of its build holding its output open, has no result)
      return { r: existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : { jobs: [] }, repo };
    };
    const { r: w9, repo: rp } = go();
    const names = w9.jobs.map((j) => j.name);
    ok(w9.error === null && names.filter((n) => n === "node-tests.0").length === 1 && names.filter((n) => n === "node-tests.1+").length === 2 && names.includes("other") && w9.jobs.every((j) => j.ok),
      `the worker runs units as ci-local's job#i (its combinations 1 and 2 under node-tests.1+), the engine jobs against the engine it built with ENGINE_FULL true (Codex #3), the other job against the pins (${names.join(" ")})`);
    ok(w9.engine?.ok === true && w9.engine.digest === W.modulesDigest(join(rp, "wasm")) && /^[0-9a-f]{64}$/.test(w9.engine.digest), "... and records its build's digest, the modules' own");
    const rd = C.readResult(Buffer.from(JSON.stringify(w9)), { tree: w9.tree, shard: { jobs: ["node-tests.0", "node-tests.1+", "other"], runs: { "node-tests.0": 1, "node-tests.1+": 1, other: 1 }, engine: true } });
    ok(rd.ok && Object.values(rd.jobs).every((x) => x === "pass") && rd.engine.ok, "... which the controller reads unit by unit");
    const { r: f9, repo: fr } = go({ PRETEST_BUILD_FAIL: "1" });
    ok(f9.engine?.ok === false && f9.engine.digest === null && !f9.jobs.some((j) => j.name.startsWith("node-tests")) && f9.jobs.some((j) => j.name === "other" && j.ok),
      "a failed build runs none of the shard's engine-testing jobs (missing: red), the rest still run");
    ok(readFileSync(join(fr, "wasm", "sagebrush-engine.wasm"), "utf8") === "pinned", "... and a partial build's module is put back to the pin: the other job saw the pin, not the partial build (Codex #4)");
    const marker = join(d9, "late-marker");
    const t0 = Date.now();
    const { r: h9 } = go({ PRETEST_BUILD_HANG: marker, PRETEST_BUILD_MS: "1500" });
    await new Promise((r) => setTimeout(r, 4000));
    ok(h9.engine?.ok === false && Date.now() - t0 < 30_000 && !existsSync(marker) && h9.jobs.some((j) => j.name === "other" && j.ok),
      "a build past its bound is stopped with every process it started: its helper never writes its marker (Codex #5), and the other job still runs");
    // (Codex round 2 #1: restoreDir puts back only the top level's own files, with their modes; directories untouched)
    {
      const rd = join(d9, "restore");
      mkdirSync(join(rd, "fixtures"), { recursive: true });
      mkdirSync(join(rd, "cache"), { recursive: true });
      writeFileSync(join(rd, "fixtures", "f.txt"), "fixture");
      writeFileSync(join(rd, "cache", "warm.bin"), "warm");
      writeFileSync(join(rd, "a.wasm"), "pin", { mode: 0o755 });
      const snap = W.snapshotDir(rd);
      writeFileSync(join(rd, "a.wasm"), "built");
      writeFileSync(join(rd, "b.wasm"), "added");
      W.restoreDir(rd, snap);
      ok(readFileSync(join(rd, "a.wasm"), "utf8") === "pin" && (statSync(join(rd, "a.wasm")).mode & 0o777) === 0o755 && !existsSync(join(rd, "b.wasm"))
        && readFileSync(join(rd, "fixtures", "f.txt"), "utf8") === "fixture" && readFileSync(join(rd, "cache", "warm.bin"), "utf8") === "warm",
        "restoreDir puts the top level's files back with their modes, removes one added, and never touches a directory (a tracked fixture, a warm cache)");
    }
    // (Codex round 2 #2: a first ci-local run that ends with a process it couldn't reap stops the shard: no engine run)
    {
      const o2 = join(d9, "origin-unresolved");
      mkdirSync(join(o2, "scripts"), { recursive: true });
      copyFileSync(join(o, "scripts", "wasm-fetch.mjs"), join(o2, "scripts", "wasm-fetch.mjs"));
      copyFileSync(join(o, "scripts", "build-engine.mjs"), join(o2, "scripts", "build-engine.mjs"));
      copyFileSync(join(o, "scripts", "check-fresh-wasm.mjs"), join(o2, "scripts", "check-fresh-wasm.mjs"));
      // (a stand-in ci-local: the plan, and a run that reports its job done but a process unresolved, noting each call)
      writeFileSync(join(o2, "scripts", "ci-local.py"), [
        "import json, sys",
        "a = sys.argv[1:]",
        "if '--list-json' in a:",
        "    print(json.dumps({'jobs': [{'name': 'other', 'runs': 1, 'timeout_minutes': 2}, {'name': 'node-tests', 'runs': 1, 'timeout_minutes': 2}], 'skipped': [], 'units': True})); sys.exit(0)",
        "only = a[a.index('--only') + 1]",
        "open('calls.txt', 'a').write(only + '\\n')",
        "rep = a[a.index('--report-json') + 1]",
        "json.dump({'v': 1, 'failed': True, 'unresolved': 'pid 4242 left running', 'jobs': [{'name': n, 'ok': True, 'seconds': 1} for n in only.split(',')]}, open(rep, 'w'))",
        "sys.exit(1)", ""].join("\n"));
      writeFileSync(join(o2, ".gitignore"), "wasm/\ncalls.txt\n");
      git(o2, "init", "-q", "-b", "master");
      git(o2, "add", ".");
      git(o2, "commit", "-q", "-m", "base");
      const m2 = git(o2, "rev-parse", "HEAD");
      const repo2 = join(d9, "repo-unresolved");
      git(d9, "clone", "-q", o2, repo2);
      const out2 = join(d9, "r-unresolved.json");
      spawnSync("node", [workerPath, "--repo", o2, "--master", m2, "--head", m2, "--tree", git(o2, "rev-parse", "HEAD^{tree}"), "--jobs", "other,node-tests", "--out", out2, "--dir", repo2, "--env", env9, "--engine-build"], { encoding: "utf8", timeout: 120_000 });
      const u2 = JSON.parse(readFileSync(out2, "utf8"));
      ok(readFileSync(join(repo2, "calls.txt"), "utf8") === "other\n" && u2.unresolved === "pid 4242 left running" && !u2.jobs.some((j) => j.name === "node-tests"),
        `a first run that left a process unresolved stops the shard: the engine jobs' run never starts (calls ${JSON.stringify(readFileSync(join(repo2, "calls.txt"), "utf8"))})`);
    }
    // (the test review's pin row, Dec 11: a tree whose own ci-local.py predates CI_LOCAL_CLEAN_IGNORED, with a stale
    //  dist/test/x.test.js planted in the reused checkout, never runs x: the worker removes ignored output after the
    //  checkout)
    {
      const o3 = join(d9, "origin-oldcl");
      mkdirSync(join(o3, "scripts"), { recursive: true });
      copyFileSync(join(o, "scripts", "wasm-fetch.mjs"), join(o3, "scripts", "wasm-fetch.mjs"));
      writeFileSync(join(o3, "scripts", "ci-local.py"), [
        "import json, os, sys",
        "a = sys.argv[1:]",
        "if '--list-json' in a:",
        "    print(json.dumps({'jobs': [{'name': 'j1', 'runs': 1, 'timeout_minutes': 2}, {'name': 'j2', 'runs': 1, 'timeout_minutes': 2}], 'skipped': [], 'units': True})); sys.exit(0)",
        "only = a[a.index('--only') + 1]",
        "seen = sorted(os.listdir('dist/test')) if os.path.isdir('dist/test') else []",
        "open('../calls-oldcl.txt', 'a').write(only + ':' + ','.join(seen) + '\\n')",
        "os.makedirs('dist/test', exist_ok=True); open('dist/test/' + only + '.test.js', 'w').write('built by ' + only)",
        "rep = a[a.index('--report-json') + 1]",
        "json.dump({'v': 1, 'failed': False, 'jobs': [{'name': n, 'ok': True, 'seconds': 1} for n in only.split(',')]}, open(rep, 'w'))",
        "sys.exit(0)", ""].join("\n"));
      writeFileSync(join(o3, ".gitignore"), "wasm/\ncalls.txt\ndist/\nnode_modules/\n");
      git(o3, "init", "-q", "-b", "master");
      git(o3, "add", ".");
      git(o3, "commit", "-q", "-m", "base");
      const m3 = git(o3, "rev-parse", "HEAD");
      const repo3 = join(d9, "repo-oldcl");
      git(d9, "clone", "-q", o3, repo3);
      mkdirSync(join(repo3, "dist", "test"), { recursive: true });
      writeFileSync(join(repo3, "dist", "test", "x.test.js"), "stale, from the image's bake");
      mkdirSync(join(repo3, "node_modules", "kept"), { recursive: true });
      writeFileSync(join(repo3, "node_modules", "kept", "index.js"), "installed");
      const out3 = join(d9, "r-oldcl.json");
      // (Codex on #11548's final round: the launcher's PATH has only node; git and python3 come from the --env file's
      //  PATH, as on a worker, where sudo resets the environment and env.json supplies the toolchains)
      const envTool = join(d9, "env-tool.json");
      writeFileSync(envTool, JSON.stringify({ PATH: process.env.PATH }));
      const r3run = spawnSync(process.execPath, [workerPath, "--repo", o3, "--master", m3, "--head", m3, "--tree", git(o3, "rev-parse", "HEAD^{tree}"), "--jobs", "j1,j2", "--out", out3, "--dir", repo3, "--env", envTool],
        { encoding: "utf8", timeout: 120_000, env: { PATH: "/nonexistent-launcher-path", HOME: process.env.HOME ?? "/tmp" } });
      ok(r3run.status === 0, `the worker runs with a launcher PATH lacking git and python3, taking them from --env's PATH (exit ${r3run.status}${r3run.stderr ? ": " + r3run.stderr.trim().split("\n").pop().slice(0, 120) : ""})`);
      const calls3 = readFileSync(join(d9, "calls-oldcl.txt"), "utf8");
      const r3 = JSON.parse(readFileSync(out3, "utf8"));
      ok(calls3 === "j1,j2:\n" && r3.jobs.length === 2 && r3.jobs.every((j) => j.ok) && existsSync(join(repo3, "node_modules", "kept", "index.js")),
        `an old tree's ci-local: the stale dist/test/x.test.js the bake left is gone before its run, node_modules kept (calls ${JSON.stringify(calls3)})`);
    }
    // (Codex #1: a unit past M's combinations (the PR shrank the matrix) is beyond, not run)
    const { r: s9 } = go({}, "node-tests.0,node-tests.1,node-tests.3+,other");
    ok(JSON.stringify(s9.beyond) === '["node-tests.3+"]' && !s9.jobs.some((j) => j.name === "node-tests.3+"), `a unit past M's own combinations is beyond: nothing of it runs (${JSON.stringify(s9.beyond)})`);
    // (a failing job's tail comes back with the result, its lines redacted)
    const { r: tl } = go({ PRETEST_BUILD_FAIL: "1" }, "other", []);
    ok(tl.job_tails === undefined, "a passing job has no tail");
    const { r: n9 } = go({}, "node-tests.0", []);
    ok(!readdirSync(d9).some((f) => f.endsWith(".ci-local-tails.json")), "the tailer's unredacted file is removed as soon as worker-run reads it");
    ok(n9.job_tails && Array.isArray(n9.job_tails["node-tests.0"]) && n9.job_tails["node-tests.0"].some((l) => l.startsWith("--- node-tests")), `a failing job's tail comes back under its unit, from its own section (${JSON.stringify(n9.job_tails).slice(0, 120)})`);
    ok(!("engine" in n9) && n9.jobs.length === 1 && n9.jobs[0].ok === false, "without --engine-build, no build: the pinned engine (its test fails here)");
  } finally {
    rmSync(d9, { recursive: true, force: true });
  }
}

// (#7922: the worker's checkout is reused, so ci-local is told to remove every ignored path but packages and the engine
//  before each job: on the same spawn as the job markers)
{
  const src = readFileSync(new URL("../ci/pretest/worker-run.mjs", import.meta.url), "utf8");
  ok(/CI_LOCAL_JOB_MARKERS: "1", CI_LOCAL_CLEAN_IGNORED: "1"/.test(src), "worker-run runs ci-local with CI_LOCAL_CLEAN_IGNORED=1");
}

// ---- the worker removes git-ignored build output itself after the checkout (the coordinator, Dec 11: #6600's replay
//      tested a stale dist/test the image's bake left, because that tree's own ci-local.py predates CI_LOCAL_CLEAN_IGNORED)
{
  const W = await import("../ci/pretest/worker-run.mjs");
  // (the cleaner is ci-local's own text, so it keeps exactly what ci-local keeps (Codex on #11548))
  const cl = readFileSync(join(root, "scripts", "ci-local.py"), "utf8");
  const block = cl.slice(cl.indexOf("KEEP_IGNORED = re.compile("), cl.indexOf("# (GitHub-only contexts")).trimEnd() + "\n";
  ok(W.CLEANER_BLOCK === block, "worker-run's cleaner is scripts/ci-local.py's KEEP_IGNORED .. clean_ignored, byte for byte");
  const d = mkdtempSync(join(tmpdir(), "pretest-clean-"));
  try {
    const g = (cwd, ...args) => spawnSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", ...args], { cwd, encoding: "utf8" });
    g(d, "init", "-q");
    writeFileSync(join(d, ".gitignore"), "node_modules\ndist/\n/engine/target/\nwasm/*.wasm\nweb/dist-cocalc/\n*.tmp.js\nbuild/\n");
    for (const f of ["node_modules/a/x", "web/node_modules/b/y", "dist/test/t.test.js", "dist/node_modules/p/i.js", "engine/target/debug/z", "wasm/m.wasm", "web/dist-cocalc/c", "web/app.tmp.js", "build/cli/k", "src/keep.ts", "outside/target.txt"]) {
      mkdirSync(join(d, dirname(f)), { recursive: true });
      writeFileSync(join(d, f), "x");
    }
    symlinkSync(join(d, "outside"), join(d, "src", "node_modules"));
    mkdirSync(join(d, "build", "nested-repo"), { recursive: true });
    g(join(d, "build", "nested-repo"), "init", "-q");
    writeFileSync(join(d, "build", "nested-repo", "n.txt"), "nested");
    g(d, "add", ".gitignore", "src/keep.ts", "outside");
    g(d, "commit", "-qm", "i");
    const r = W.cleanIgnored(d);
    const gone = ["dist/test/t.test.js", "web/dist-cocalc/c", "web/app.tmp.js", "build/cli/k"].every((f) => !existsSync(join(d, f)));
    const kept = ["node_modules/a/x", "web/node_modules/b/y", "dist/node_modules/p/i.js", "engine/target/debug/z", "wasm/m.wasm", "src/keep.ts", "build/nested-repo/n.txt", "outside/target.txt"].every((f) => existsSync(join(d, f)));
    ok(r.status === 0 && gone && kept && existsSync(join(d, "src", "node_modules")),
      `cleanIgnored removes ignored build output (a stale dist/test, web/dist-*, *.tmp.js, build/) and keeps node_modules at any depth (a symlink too, and dist/node_modules), wasm/'s modules, engine/target and a nested repository (${r.status} ${r.stderr})`);
    // (a path it can't remove: a non-zero exit, which worker-run reports as a checkout failure (infra, retried))
    mkdirSync(join(d, "dist", "ro"), { recursive: true });
    writeFileSync(join(d, "dist", "ro", "f"), "x");
    spawnSync("chmod", ["0555", join(d, "dist", "ro")]);
    const isRoot = process.getuid?.() === 0;
    const r2 = W.cleanIgnored(d);
    spawnSync("chmod", ["0755", join(d, "dist", "ro")]);
    ok(isRoot || (r2.status !== 0 && /removing git-ignored build output failed/.test(r2.stderr)), `an ignored path that can't be removed fails the clean (${r2.status})`);
  } finally { spawnSync("chmod", ["-R", "u+w", d]); rmSync(d, { recursive: true, force: true }); }
  // (Codex on #11548's final round: the cleaner runs with the worker's toolchain env, and one that can't start (no python3
  //  on PATH) is a checkout stop with a reason, never a throw)
  const noPy = W.cleanIgnored(tmpdir(), { PATH: "/nonexistent" });
  const det = W.cleanFailDetail(noPy);
  ok(noPy.status !== 0 && typeof det === "string" && det.startsWith("removing ignored build output failed: ") && det.length > 40, `a cleaner that can't start gives a stop with a reason (${det})`);
  ok(W.cleanFailDetail({ status: 1, stderr: undefined }) === "removing ignored build output failed: exit 1" && W.cleanFailDetail(null).endsWith("exit unknown"), "no stderr and no error: the exit code, no throw");
  const src = readFileSync(workerPath, "utf8");
  ok(/const ci = cleanIgnored\(a\.dir, ENV\);\n\s+if \(ci\.status !== 0\) return fail\("checkout", cleanFailDetail\(ci\)\)/.test(src), "worker-run cleans right after the checkout with its own ENV (the toolchain PATH), and a failure there is a checkout stop");
  ok(!/perJob|planRuns|treeCleansPerJob/.test(src), "no per-job splitting of a tree's ci-local runs (Codex on #11548: the engine pass, matrix units, errors)");
}

// ---- the image's baked cargo-nextest is ci.yml's pinned one (#9191: the step's download failed on workers)
{
  const bake = readFileSync(join(root, "ci", "pretest", "image", "bake.sh"), "utf8");
  const yml = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
  const step = yml.slice(yml.indexOf("- name: install cargo-nextest"), yml.indexOf("CARGO_NEXTEST=", yml.indexOf("- name: install cargo-nextest")));
  const bv = /^NEXTEST_VERSION=(\S+)/m.exec(bake)?.[1], bs = /^NEXTEST_SHA256=([0-9a-f]{64})\b/m.exec(bake)?.[1];
  const yv = /^\s*v=(\S+)$/m.exec(step)?.[1], ys = /Linux\/x86_64\) t=x86_64-unknown-linux-gnu; sum=([0-9a-f]{64})/.exec(step)?.[1];
  ok(bv && bv === yv, `the image bakes ci.yml's cargo-nextest version (${bv} vs ${yv})`);
  ok(bs && bs === ys, "the image checks the baked cargo-nextest against ci.yml's Linux/x86_64 sha256");
  ok(/install -m 0644 "\$NX" "\/opt\/pretest\/tools\/nextest\/\$NX"/.test(bake) && step.includes('[ -f "/opt/pretest/tools/nextest/$f" ]'),
    "the step reads the tarball from the path the image writes it to");
  const nx = bake.split("\n").filter((l) => /tools\/nextest/.test(l) && !/^\s*#/.test(l));
  ok(nx.length >= 3 && nx.every((l) => !l.includes("&&")) && nx.some((l) => /^echo "\$NEXTEST_SHA256  \/opt\/pretest\/tools\/nextest\/\$NX" \| sha256sum -c -$/.test(l)),
    "the bake installs the tarball one command per line (set -e stops on each) and checks the installed copy's sha256");
  const cp = step.indexOf('cp "/opt/pretest/tools/nextest/$f"'), chk = step.indexOf("sha256sum -c -");
  ok(cp > 0 && chk > cp, "the step's sha256 check runs after the copy, so the baked tarball is checked too");
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
