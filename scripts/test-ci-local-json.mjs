// ci: checks.6 order=33
// scripts/ci-local.py's structured output, read by ci/pretest: `--list-json` (the plan: each job with its runs and
// timeout, and what's skipped and why), `--report-json PATH` (each job run with its result and seconds, written whole
// and then renamed), and web-browser's include-only matrix, which is the changes job's output (scripts/ci-paths.mjs)
// and is planned as its entries.  The report rows run a copy of ci-local.py in a scratch directory, with a two-job
// workflow there: ci-local.py removes generated directories under its own root before each job, so it never runs in
// this checkout here.
//   node scripts/test-ci-local-json.mjs
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const run = (cwd, script, args, env = {}) =>
  spawnSync("python3", [script, ...args], { cwd, encoding: "utf8", env: { ...process.env, ...env }, timeout: 120_000 });

// ---- --list-json on this repository's own workflow (plans only: nothing runs)
{
  const r = run(root, join(root, "scripts", "ci-local.py"), ["--list-json"]);
  let plan = null;
  try { plan = JSON.parse(r.stdout); } catch { /* checked below */ }
  ok(r.status === 0 && plan && Array.isArray(plan.jobs) && Array.isArray(plan.skipped), `--list-json prints the plan as JSON (exit ${r.status}${r.stderr ? ", " + r.stderr.split("\n").slice(-2).join(" ") : ""})`);
  const jobs = plan?.jobs ?? [];
  ok(jobs.length > 0 && jobs.every((j) => typeof j.name === "string" && Number.isInteger(j.runs) && j.runs >= 1 && Number.isFinite(j.timeout_minutes)), "every planned job has a name, its runs and its timeout");
  ok(plan?.units === true, "the plan says this ci-local takes job#i units (a scheduler splits a job's combinations only then)");
  // (web-browser's matrix is `include: ${{ fromJSON(needs.changes.outputs.web_matrix) }}`: its runs are the full tier's buckets)
  const cp = spawnSync("node", [join(root, "scripts", "ci-paths.mjs")], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: "workflow_dispatch", CI_LONG: "" } });
  const line = cp.stdout.split("\n").find((l) => l.startsWith("web_matrix="));
  const buckets = line ? JSON.parse(line.slice("web_matrix=".length)).length : -1;
  const wb = jobs.find((j) => j.name === "web-browser");
  ok(wb && buckets > 0 && wb.runs === buckets, `web-browser is planned with the full tier's ${buckets} buckets (planned: ${wb?.runs})`);
  ok((plan?.skipped ?? []).some((s) => s.name === "size-gate" && typeof s.why === "string"), "what only CI can run is listed as skipped, with why");
  // (web-artifacts' timeout is CI's long-tier choice, `needs.changes.outputs.long == 'true' && 40 || 20`: a number here)
  const wa = jobs.find((j) => j.name === "web-artifacts");
  const lr = run(root, join(root, "scripts", "ci-local.py"), ["--list-json", "--long"]);
  const waLong = (() => { try { return JSON.parse(lr.stdout).jobs.find((j) => j.name === "web-artifacts"); } catch { return null; } })();
  ok(wa?.timeout_minutes === 20 && waLong?.timeout_minutes === 40, `an expression timeout is the long tier's choice: ${wa?.timeout_minutes} without --long, ${waLong?.timeout_minutes} with it`);
  // (the text list and the JSON agree)
  const t = run(root, join(root, "scripts", "ci-local.py"), ["--list"]);
  const textJobs = t.stdout.split("\n").filter((l) => /^[a-z0-9-]+: \d+ run/.test(l)).map((l) => l.split(":")[0]);
  ok(t.status === 0 && textJobs.join(",") === jobs.map((j) => j.name).join(","), "--list and --list-json plan the same jobs in the same order");
}

// ---- --report-json, on a copy in a scratch directory (its own root) with a two-job workflow
const dir = mkdtempSync(join(tmpdir(), "ci-local-json-"));
try {
  const scratch = (workflow) => {
    const r = mkdtempSync(join(dir, "r-"));
    mkdirSync(join(r, "scripts"));
    mkdirSync(join(r, ".github", "workflows"), { recursive: true });
    copyFileSync(join(root, "scripts", "ci-local.py"), join(r, "scripts", "ci-local.py"));
    writeFileSync(join(r, ".github", "workflows", "ci.yml"), workflow);
    spawnSync("git", ["init", "-q"], { cwd: r });
    spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "t"], { cwd: r });
    return r;
  };
  const r = scratch("name: t\non: push\njobs:\n  good:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: echo fine\n  bad:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: \"false\"\n");
  const out = join(r, "report.json");
  const res = run(r, join(r, "scripts", "ci-local.py"), ["--keep-going", "--report-json", out]);
  let rep = null;
  try { rep = JSON.parse(readFileSync(out, "utf8")); } catch { /* checked below */ }
  ok(res.status === 1 && rep, `a run with a failing job exits 1 and writes the JSON report (exit ${res.status})`);
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: r, encoding: "utf8" }).stdout.trim();
  ok(rep?.v === 1 && rep.sha === head && rep.failed === true && rep.interrupted === null && rep.unresolved === null, "the report names its version, the commit run and the overall outcome");
  const byName = Object.fromEntries((rep?.jobs ?? []).map((j) => [j.name, j]));
  ok(byName.good?.ok === true && byName.bad?.ok === false && rep.jobs.length === 2, "each job run is in the report with its own result");
  ok(rep?.jobs.every((j) => typeof j.seconds === "number" && j.seconds >= 0 && j.combo === null && j.index === 0), "each job run has its seconds, and no combination without a matrix (its number is 0)");
  ok(!existsSync(out + ".tmp"), "the report is written whole and renamed: no temporary file is left");
  // (an include that is a literal list, and an exclude, are still refused, not guessed at)
  const lit = scratch("name: t\non: push\njobs:\n  m:\n    runs-on: ubuntu-24.04\n    strategy:\n      matrix:\n        include: [{a: 1}]\n    steps:\n      - run: echo ${{ matrix.a }}\n");
  const l = run(lit, join(lit, "scripts", "ci-local.py"), ["--list"]);
  ok(l.status !== 0 && /include\/exclude/.test(l.stdout + l.stderr), "a literal matrix include is refused, as before");
  // (a timeout expression that isn't the long tier's choice is refused before anything runs, not turned into a crash)
  // (a job that would run first proves it's the preflight that refuses, not the job's own start)
  const odd = scratch("name: t\non: push\njobs:\n  first:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo ran > first.txt\n  j:\n    runs-on: ubuntu-24.04\n    timeout-minutes: ${{ vars.T }}\n    steps:\n      - run: echo ran > ran.txt\n");
  const o = run(odd, join(odd, "scripts", "ci-local.py"), ["--keep-going"]);
  ok(o.status !== 0 && /timeout-minutes/.test(o.stdout + o.stderr) && !existsSync(join(odd, "first.txt")) && !existsSync(join(odd, "ran.txt")), "an unmodelled timeout expression is refused before any job runs, the ones before it included");
  // ---- GitHub's expressions as ci.yml uses them (evaluate(), called directly), then through a real run
  const py = (code) => spawnSync("python3", ["-c", `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("cl", ${JSON.stringify(join(root, "scripts", "ci-local.py"))})
cl = importlib.util.module_from_spec(spec); spec.loader.exec_module(cl)
${code}`], { encoding: "utf8" });
  const ev = py(`ctx = {"matrix": {"name": "latex", "shard": 2}, "temp": "/t", "sha": "s", "steps": {"queue": {"queue_tested": "false"}}, "job_total": 3}
cases = ["github.event_name == 'push' && github.event.before || 'HEAD^1'", "matrix.name == 'latex' && 'test' || ''", "matrix.name == 'board' && 'test' || ''",
         "strategy.job-total", "steps.queue.outputs.queue_tested", "github.token", "join(github.event.pull_request.labels.*.name, ',')", "!(matrix.shard == 2)", "format('{0}-{1}', matrix.name, matrix.shard)", "MATRIX.NAME == 'LATEX'"]
out = []
for c in cases:
    v, t = cl.evaluate(c, cl.context_lookup(ctx))
    out.append([cl.as_text(v), t])
print(json.dumps(out))`);
  let evs = null;
  try { evs = JSON.parse(ev.stdout); } catch { /* checked below */ }
  ok(evs && evs[0][0] === "HEAD^1" && evs[0][1].length === 0, `a short-circuit never reads what it skips: census's fallback is HEAD^1 here, nothing CI-only read (${ev.stderr.split("\n").slice(-2).join(" ")})`);
  ok(evs && evs[1][0] === "test" && evs[2][0] === "", "&& and || return an operand, as GitHub's do (the latex bucket's preview flag)");
  ok(evs && evs[3][0] === "3" && evs[4][0] === "false", "strategy.job-total and an earlier step's output are known");
  ok(evs && evs[5][0] === "" && evs[5][1].join() === "github.token" && evs[6][0] === "" && evs[6][1].length === 1, "a context only CI has is empty, and named as read");
  ok(evs && evs[7][0] === "false" && evs[8][0] === "latex-2", "! and format() as GitHub's");
  // (GitHub's loose ==, a short-circuited call never run, braces inside a string, and the changes job's full-tier outputs)
  const ev2 = py(`ctx = {"matrix": {}, "temp": "/t", "sha": "s", "steps": {}}
out = {}
for k, c in [("u", "'1_0' == 10"), ("hex", "'0X10' == 16"), ("fmt", "format('{{{0}}}', 'x')"), ("fmt2", "format('{0} {1}', '{1}', 'ok')"), ("skipneed", "true || needs.changes.outputs.nonexistent_output"), ("loose", "false == '' && 'match' || 'miss'"), ("nullzero", "null == 0"), ("strnum", "'1' == 1"), ("skip", "true || fromJSON('not-json')"), ("skip2", "false && fromJSON('not-json')")]:
    v, t = cl.evaluate(c, cl.context_lookup(ctx)); out[k] = cl.as_text(v)
out["sub"] = cl.substitute("\${{ format('build-{0}', 2) }} and \${{ 'a}b' }}", ctx, lenient=True)
out["ids"] = cl.as_text(cl.evaluate("needs.changes.outputs.examples_ids", cl.context_lookup(ctx))[0])[:1]
for long in (False, True):
    cl.LONG = long
    out["q" + str(long)] = cl.as_text(cl.evaluate("needs.changes.outputs.long == 'true' && 'off' || 'on'", cl.context_lookup(ctx))[0])
print(json.dumps(out))`);
  let e2 = null;
  try { e2 = JSON.parse(ev2.stdout); } catch { /* checked below */ }
  ok(e2 && e2.loose === "match" && e2.nullzero === "true" && e2.strnum === "true", `== coerces as GitHub's does across types (${ev2.stdout.trim().slice(0, 120)}${ev2.stderr.split("\n").slice(-2).join(" ")})`);
  ok(e2 && e2.skip === "true" && e2.skip2 === "false", "a short-circuited call is never run (no error from what it would have read)");
  ok(e2 && e2.u === "false" && e2.hex === "true", `numbers as GitHub reads them: no underscores, 0X hex (${e2?.u}, ${e2?.hex})`);
  ok(e2 && e2.fmt === "{x}" && e2.fmt2 === "{1} ok", `format() in one pass, {{ and }} literal (${e2?.fmt}, ${e2?.fmt2})`);
  ok(e2 && e2.skipneed === "true", "a short-circuited side reads no context, so no helper runs for it");
  ok(e2 && e2.sub === "build-2 and a}b", `braces inside an expression's strings are part of it (${e2?.sub})`);
  ok(e2 && e2.ids === "[" && e2.qFalse === "on" && e2.qTrue === "off", "the changes job's outputs are the full tier's: the examples' ids, and the long tier's quarantine choice");
  // (a timeout whose first operand is falsy falls to the second, as GitHub's does; NaN, 0 and non-numbers are refused)
  const to = py(`res = []
for long in (False, True):
    cl.LONG = long
    res.append(cl.job_timeout({"timeout-minutes": "\${{ needs.changes.outputs.long == 'true' && 0 || 20 }}"}))
for bad in (float("nan"), 0, -5, True, "\${{ vars.T }}", "\${{ 'abc' }}"):
    try:
        cl.job_timeout({"timeout-minutes": bad}); res.append("accepted")
    except cl.Unsupported:
        res.append("refused")
print(json.dumps(res))`);
  ok(to.stdout.trim() === '[20.0, 20.0, "refused", "refused", "refused", "refused", "refused", "refused"]', `a falsy timeout falls through to the second, and a timeout that isn't a positive number is refused (${to.stdout.trim()})`);
  const inc = py(`res = []
for v in ([], {}, None, [1], [{"a": 1}]):
    cl.values_of = lambda _v, v=v: v
    try:
        res.append(len(cl.matrix_of({"strategy": {"matrix": {"include": "\${{ fromJSON(needs.changes.outputs.x) }}"}}})))
    except (cl.Unsupported, TypeError):
        res.append("refused")
print(json.dumps(res))`);
  ok(inc.stdout.trim() === '["refused", "refused", "refused", "refused", 1]', `an include that isn't a non-empty list of objects is refused, never zero runs (${inc.stdout.trim()})`);
  // (through a real run: a step's output for a later step, the job's matrix total, CI's token refused in a script, and an
  //  expression timeout on the run path; the report's temporary file never another file's)
  const live = scratch("name: t\non: push\njobs:\n  outs:\n    runs-on: ubuntu-24.04\n    timeout-minutes: ${{ needs.changes.outputs.long == 'true' && 0 || 2 }}\n    steps:\n      - id: a\n        env:\n          SKIPPED: ${{ true || needs.changes.outputs.anything }}\n        run: echo 'v=from-a' >> \"$GITHUB_OUTPUT\" && test \"$SKIPPED\" = true && echo retained > \"$RUNNER_TEMP/output-2\" && echo kept > \"$RUNNER_TEMP/summary-3\"\n      - run: test \"${{ steps.a.outputs.v }}\" = from-a && test \"${{ strategy.job-total }}\" = 1\n      - run: echo '### summary' >> \"$GITHUB_STEP_SUMMARY\" && test -d \"$GITHUB_WORKSPACE/scripts\" && test \"$GITHUB_REPOSITORY\" = sagemathinc/sagebrush\n      - run: test ! -s \"$GITHUB_STEP_SUMMARY\"\n      - id: long\n        run: echo 'v=a-much-longer-value' > \"$GITHUB_OUTPUT\"\n      - id: short\n        run: echo 'v=ok' > \"$GITHUB_OUTPUT\"\n      - run: test \"${{ steps.short.outputs.v }}\" = ok && test \"${{ steps.long.outputs.v }}\" = a-much-longer-value && test \"$(cat \"$RUNNER_TEMP/output-2\")\" = retained && test \"$(cat \"$RUNNER_TEMP/summary-3\")\" = kept\n  token:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo ${{ github.token }} > leaked.txt\n");
  const liveOut = join(live, "live.json");
  writeFileSync(liveOut + ".tmp", "another file's bytes");
  const lr2 = run(live, join(live, "scripts", "ci-local.py"), ["--keep-going", "--report-json", liveOut]);
  let lrep = null;
  try { lrep = JSON.parse(readFileSync(liveOut, "utf8")); } catch { /* checked below */ }
  const byName2 = Object.fromEntries((lrep?.jobs ?? []).map((j) => [j.name, j]));
  ok(byName2.outs?.ok === true, `a later step reads an earlier step's output and the matrix total, under an expression timeout, and writes the step summary in the workspace; each step gets fresh summary and output files (exit ${lr2.status}${lr2.stderr ? ", " + lr2.stderr.split("\n").slice(-2).join(" ") : ""})`);
  ok(byName2.token?.ok === false && !existsSync(join(live, "leaked.txt")), "a script that reads CI's own token isn't run");
  ok(readFileSync(liveOut + ".tmp", "utf8") === "another file's bytes", "the report's temporary file is its own: a file named like it is left alone");

  // ---- --only job#i: one matrix combination, with its own index and the job's total, so a scheduler can spread them
  const mx = scratch("name: t\non: push\njobs:\n  m:\n    runs-on: ubuntu-24.04\n    strategy:\n      matrix:\n        x: [a, b, c]\n    steps:\n      - run: echo \"${{ matrix.x }} ${{ strategy.job-index }} ${{ strategy.job-total }}\" >> ran.txt\n  n:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo n >> ran.txt\n");
  const mxOut = join(mx, "m.json");
  const m1 = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", "m#1,m#2", "--report-json", mxOut]);
  const ran = existsSync(join(mx, "ran.txt")) ? readFileSync(join(mx, "ran.txt"), "utf8").trim().split("\n") : [];
  let mrep = null;
  try { mrep = JSON.parse(readFileSync(mxOut, "utf8")); } catch { /* checked below */ }
  ok(m1.status === 0 && ran.join("|") === "b 1 3|c 2 3", `--only m#1,m#2 runs only those combinations, each with its own index and the job's total (${ran.join("|")})`);
  ok(mrep?.jobs.length === 2 && mrep.jobs.every((j) => j.name === "m") && mrep.jobs.map((j) => j.combo?.x).join() === "b,c" && mrep.jobs.map((j) => j.index).join() === "1,2", "the report has just those runs, under the job's name, with their combinations and their numbers (as job#i names them)");
  const m2 = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", "m,m#0", "--dry-run"]);
  ok(m2.status === 0 && (m2.stdout.match(/^--- m /gm) ?? []).length === 3, "a job named whole, too, runs all its combinations");
  const m4 = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", "m#x", "--dry-run"]);
  const m5 = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", "nope#0", "--dry-run"]);
  ok(m4.status !== 0 && /a number from 0/.test(m4.stderr) && m5.status !== 0 && /no such job: nope/.test(m5.stderr), "a combination that isn't a number, or a job that isn't there, is refused before anything runs");
  // (a scheduler plans from master's matrix, and a PR may change it: a combination this workflow doesn't have is
  //  skipped and said, and the last unit, #i+, also runs every combination the PR added)
  const mxOut3 = join(mx, "m3.json");
  rmSync(join(mx, "ran.txt"), { force: true });
  const m3 = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", "m#5,n", "--report-json", mxOut3]);
  let m3rep = null;
  try { m3rep = JSON.parse(readFileSync(mxOut3, "utf8")); } catch { /* checked below */ }
  ok(m3.status === 0 && m3rep?.jobs.map((j) => j.name).join() === "n" && m3rep.skipped.some((x) => x.name === "m#5" && /3 matrix combination/.test(x.why)), "a combination past the job's last is skipped and named in the report, the other jobs still run");
  rmSync(join(mx, "ran.txt"), { force: true });
  const m6 = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", "m#0,m#1+"]);
  const ran6 = existsSync(join(mx, "ran.txt")) ? readFileSync(join(mx, "ran.txt"), "utf8").trim().split("\n") : [];
  ok(m6.status === 0 && ran6.join("|") === "a 0 3|b 1 3|c 2 3", `m#1+ runs the 2nd combination and every one after it (${ran6.join("|")})`);
  rmSync(join(mx, "ran.txt"), { force: true });
  const m7 = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", "m#3+"]);
  ok(m7.status === 0 && !existsSync(join(mx, "ran.txt")), "m#3+ past the last runs nothing, and isn't a failure");

  // ---- the site's build once per commit: the first job builds, the next ones only install and copy it in
  const fakeBin = join(dir, "bin");
  mkdirSync(fakeBin, { recursive: true });
  writeFileSync(join(fakeBin, "pnpm"), '#!/bin/bash\necho "$*" >> "$PNPM_LOG"\nif [ "$1" = run ] && [ "$2" = build ] && [ -z "$PNPM_NOOUT" ]; then sleep "${PNPM_SLEEP:-0}"; mkdir -p web/dist; echo "built-$$" > web/dist/x.txt; if [ -n "$PNPM_DIST" ]; then mkdir -p dist; echo "new-$$" > dist/app.txt; fi; [ -z "$PNPM_FAIL" ]; fi\n', { mode: 0o755 });
  const bwf = "name: t\non: push\njobs:\n" + ["a", "b", "c"].map((j) => `  ${j}:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: pnpm install --frozen-lockfile && pnpm run build\n      - run: cat web/dist/x.txt >> seen.txt\n`).join("");
  const bfix = () => {
    const r2 = scratch(bwf);
    writeFileSync(join(r2, "tracked.txt"), "t\n");
    spawnSync("git", ["add", "tracked.txt"], { cwd: r2 });
    spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "-m", "tracked"], { cwd: r2 });
    return r2;
  };
  // (the fake pnpm logs outside the checkout: a file it made there would be part of the build)
  const benv = (r2, extra = {}) => ({ PATH: `${fakeBin}:${process.env.PATH}`, PNPM_LOG: `${r2}.pnpm.log`, ...extra });
  const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n") : []);
  const b1 = bfix();
  const br = run(b1, join(b1, "scripts", "ci-local.py"), ["--keep-going"], benv(b1));
  const seen = lines(join(b1, "seen.txt"));
  ok(br.status === 0 && lines(`${b1}.pnpm.log`).filter((l) => l === "run build").length === 1 && lines(`${b1}.pnpm.log`).filter((l) => l.startsWith("install")).length === 3,
    `three jobs with the site's build line: it's built once, and each job still runs its install (${lines(`${b1}.pnpm.log`).join(", ")})`);
  ok(seen.length === 3 && new Set(seen).size === 1 && /^built-/.test(seen[0]), "every job sees the one build, copied into its fresh checkout (web/dist is removed before each job)");
  ok(/the site's build, as this commit's first build of it made it/.test(br.stdout), "a job that didn't build says its build was copied in");
  // (shared by parallel runs of one commit: one builds, the others wait for it)
  const cache = join(dir, "build-cache");
  const shared = [bfix(), bfix()];
  // (two clones of one commit: the second is the first's tree)
  const same = bfix();
  const procs = [shared[0], same].map((r2) => new Promise((res) => {
    const p2 = spawn("python3", [join(r2, "scripts", "ci-local.py"), "--only", "a"], { cwd: r2, env: { ...process.env, ...benv(r2, { CI_LOCAL_BUILD_CACHE: cache, PNPM_SLEEP: "2" }) } });
    p2.on("close", (code) => res(code));
  }));
  const codes = await Promise.all(procs);
  const builds = [shared[0], same].flatMap((r2) => lines(`${r2}.pnpm.log`)).filter((l) => l === "run build").length;
  ok(codes.every((c) => c === 0) && builds === 1, `two runs of one commit at once, sharing CI_LOCAL_BUILD_CACHE: one builds, the other waits and copies it (${builds} builds)`);
  const later = run(shared[1], join(shared[1], "scripts", "ci-local.py"), ["--only", "b"], benv(shared[1], { CI_LOCAL_BUILD_CACHE: cache }));
  ok(later.status === 0 && lines(`${shared[1]}.pnpm.log`).join() === "install --frozen-lockfile", "a later run of that commit with the shared cache only installs");
  // (a checkout with tracked changes isn't a commit's: nothing kept, each job builds its own)
  const dirty = bfix();
  writeFileSync(join(dirty, "tracked.txt"), "changed\n");
  const dr = run(dirty, join(dirty, "scripts", "ci-local.py"), ["--keep-going"], benv(dirty, { CI_LOCAL_BUILD_CACHE: cache }));
  ok(dr.status === 0 && lines(`${dirty}.pnpm.log`).filter((l) => l === "run build").length === 3, "a checkout with tracked changes builds in every job, and keeps nothing");
  // (a kept build whose list leads out of the checkout is never used: the job builds its own)
  const evil = bfix();
  const evCache = join(dir, "cache-evil");
  const evTree = spawnSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: evil, encoding: "utf8" }).stdout.trim();
  const { createHash } = await import("node:crypto");
  const evKey = `${evTree}-${createHash("sha256").update("pnpm install --frozen-lockfile && pnpm run build").digest("hex").slice(0, 16)}`;
  mkdirSync(join(evCache, evKey, "files", "web", "dist"), { recursive: true });
  writeFileSync(join(evCache, evKey, "files", "web", "dist", "x.txt"), "planted\n");
  writeFileSync(join(evCache, evKey, "manifest.json"), JSON.stringify({ paths: ["web/dist", "../escaped"] }));
  const er = run(evil, join(evil, "scripts", "ci-local.py"), ["--only", "a"], benv(evil, { CI_LOCAL_BUILD_CACHE: evCache }));
  ok(er.status === 0 && lines(`${evil}.pnpm.log`).filter((l) => l === "run build").length === 1 && !lines(join(evil, "seen.txt")).includes("planted") && !existsSync(join(dir, "escaped")),
    "a kept build whose list has a path with .. isn't used: the job builds its own, and nothing is written outside the checkout");
  ok(!/the kept build can't be used/.test(er.stdout), "it's refused when its list is read, before any copy");
  // (and a list that's all plain paths, but leads out through a link an earlier path of it made: refused at the copy)
  const lk = bfix();
  const lkCache = join(dir, "cache-link");
  const lkTree = spawnSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: lk, encoding: "utf8" }).stdout.trim();
  const lkEntry = join(lkCache, `${lkTree}-${evKey.split("-")[1]}`);
  mkdirSync(join(lkEntry, "files", "web"), { recursive: true });
  // (web/link -> ../.. : in the kept files that's the entry itself, in a checkout it's the checkout's parent)
  symlinkSync("../..", join(lkEntry, "files", "web", "link"));
  writeFileSync(join(lkEntry, "outside-mark"), "planted\n");
  writeFileSync(join(lkEntry, "manifest.json"), JSON.stringify({ paths: ["web/link", "web/link/outside-dir/outside-mark"] }));
  mkdirSync(join(lkEntry, "outside-dir"));
  writeFileSync(join(lkEntry, "outside-dir", "outside-mark"), "planted\n");
  const lr3 = run(lk, join(lk, "scripts", "ci-local.py"), ["--only", "a"], benv(lk, { CI_LOCAL_BUILD_CACHE: lkCache }));
  ok(lr3.status === 0 && /the kept build can't be used/.test(lr3.stdout) && lines(`${lk}.pnpm.log`).filter((l) => l === "run build").length === 1 && !existsSync(join(dirname(lk), "outside-dir")),
    "a kept build that would write through a link out of the checkout isn't used, and no directory is made beyond the link: the job builds its own");
  // (an output directory a build writes into that was already there, ignored and left by an earlier build: what the
  //  build wrote into it is kept, and a run that restores it gets the new build, never its own old one)
  const distWf = bwf.replace(/cat web\/dist\/x\.txt >> seen\.txt/g, "cat dist/app.txt >> seen.txt");
  const oldDist = () => {
    const r2 = scratch(distWf);
    writeFileSync(join(r2, ".gitignore"), "dist/\n");
    spawnSync("git", ["add", ".gitignore"], { cwd: r2 });
    spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "-m", "ignore dist"], { cwd: r2 });
    mkdirSync(join(r2, "dist"));
    writeFileSync(join(r2, "dist", "app.txt"), "OLD\n");
    return r2;
  };
  const dCache = join(dir, "cache-dist");
  const [dA, dB] = [oldDist(), oldDist()];
  const dr1 = run(dA, join(dA, "scripts", "ci-local.py"), ["--only", "a"], benv(dA, { CI_LOCAL_BUILD_CACHE: dCache, PNPM_DIST: "1" }));
  const dr2 = run(dB, join(dB, "scripts", "ci-local.py"), ["--only", "a"], benv(dB, { CI_LOCAL_BUILD_CACHE: dCache, PNPM_DIST: "1" }));
  const sA = lines(join(dA, "seen.txt")), sB = lines(join(dB, "seen.txt"));
  ok(dr1.status === 0 && dr2.status === 0 && /^new-/.test(sA[0] ?? "") && sB[0] === sA[0] && lines(`${dB}.pnpm.log`).join() === "install --frozen-lockfile",
    `a build into an ignored directory both checkouts already had (an old build): the second gets the first's new build, not its own old one (${sA[0]} / ${sB[0]})`);
  // (a lock whose holder never wrote its pid, and is long gone: taken over)
  const st1 = bfix();
  const stCache = join(dir, "cache-stale");
  const stTree = spawnSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: st1, encoding: "utf8" }).stdout.trim();
  const stLock = join(stCache, `${stTree}-${evKey.split("-")[1]}.lock`);
  mkdirSync(stLock, { recursive: true });
  utimesSync(stLock, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  const t0 = Date.now();
  const sr = run(st1, join(st1, "scripts", "ci-local.py"), ["--only", "a"], benv(st1, { CI_LOCAL_BUILD_CACHE: stCache }));
  ok(sr.status === 0 && lines(`${st1}.pnpm.log`).includes("run build") && Date.now() - t0 < 30_000, `a lock left with no pid, a minute old, is taken over at once (${Math.round((Date.now() - t0) / 1000)} s)`);
  // (a lock held by a live process that never finishes: waited for half the job's time at most, then the job builds its own)
  const lv = scratch(bwf.replace("  a:\n    runs-on: ubuntu-24.04\n", "  a:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 0.3\n"));
  writeFileSync(join(lv, "tracked.txt"), "t\n");
  spawnSync("git", ["add", "tracked.txt"], { cwd: lv });
  spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "-m", "tracked"], { cwd: lv });
  const lvCache = join(dir, "cache-live");
  const lvTree = spawnSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: lv, encoding: "utf8" }).stdout.trim();
  const lvLock = join(lvCache, `${lvTree}-${evKey.split("-")[1]}.lock`);
  mkdirSync(lvLock, { recursive: true });
  writeFileSync(join(lvLock, "pid"), String(process.pid));
  const t1 = Date.now();
  const lvr = run(lv, join(lv, "scripts", "ci-local.py"), ["--only", "a"], benv(lv, { CI_LOCAL_BUILD_CACHE: lvCache }));
  ok(lvr.status === 0 && /took too long; building this job's own/.test(lvr.stdout) && lines(`${lv}.pnpm.log`).includes("run build") && Date.now() - t1 < 17_000,
    `a lock whose live holder never finishes is waited for at most half the job's time, then the job builds its own (${Math.round((Date.now() - t1) / 1000)} s)`);
  // (a build that made nothing is never kept: a restore of it would restore nothing)
  const nb = bfix();
  run(nb, join(nb, "scripts", "ci-local.py"), ["--keep-going"], benv(nb, { CI_LOCAL_BUILD_CACHE: join(dir, "cache-noout"), PNPM_NOOUT: "1" }));
  ok(lines(`${nb}.pnpm.log`).filter((l) => l === "run build").length === 3, "a build that made nothing is never kept: every job runs it again");
  // (a failed build is never kept: each job builds again)
  const fb = bfix();
  const fr = run(fb, join(fb, "scripts", "ci-local.py"), ["--keep-going"], benv(fb, { CI_LOCAL_BUILD_CACHE: join(dir, "cache-fail"), PNPM_FAIL: "1" }));
  ok(fr.status === 1 && lines(`${fb}.pnpm.log`).filter((l) => l === "run build").length === 3, "a build that fails (its exact line, failing) is never kept: every job runs it again");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
