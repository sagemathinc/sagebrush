// ci: checks.6 order=33
// scripts/ci-local.py's structured output, read by ci/pretest: `--list-json` (the plan: each job with its runs and
// timeout, and what's skipped and why), `--report-json PATH` (each job run with its result and seconds, written whole
// and then renamed), and web-browser's include-only matrix, which is the changes job's output (scripts/ci-paths.mjs)
// and is planned as its entries.  The report rows run a copy of ci-local.py in a scratch directory, with a two-job
// workflow there: ci-local.py removes generated directories under its own root before each job, so it never runs in
// this checkout here.
//   node scripts/test-ci-local-json.mjs
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as W from "../ci/pretest/worker-run.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
// (the scheduler's variables never inherited: this suite runs inside pretest's jobs too (Codex on #7931))
const baseEnv = () => { const e = { ...process.env }; delete e.CI_LOCAL_CLEAN_IGNORED; delete e.CI_LOCAL_JOB_MARKERS; return e; };
const run = (cwd, script, args, env = {}) =>
  spawnSync("python3", [script, ...args], { cwd, encoding: "utf8", env: { ...baseEnv(), ...env }, timeout: 120_000 });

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
  // (with job markers, a failed run names its failing step inside its own markers, the passing run nothing extra; the
  //  failing step here is the first, and a later step's passing output follows it)
  const mk = scratch("name: t\non: push\njobs:\n  good:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo fine\n  bad:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: the failing one\n        run: exit 3\n      - name: after\n        if: always()\n        run: echo all passed\n");
  const m = run(mk, join(mk, "scripts", "ci-local.py"), ["--keep-going"], { CI_LOCAL_JOB_MARKERS: "1" });
  const sect = (j) => { const t = m.stdout; const a = t.indexOf(`::ci-local-job:: start ${j} 0`), b = t.indexOf(`::ci-local-job:: end ${j} 0`); return a >= 0 && b > a ? t.slice(a, b) : ""; };
  const lastOf = (j) => sect(j).trim().split("\n").pop();
  ok(m.status === 1 && /^ci-local: job bad FAILED \(3\): the failing one$/.test(lastOf("bad") ?? ""), `a failed run's last line inside its markers names its failing step (${JSON.stringify(lastOf("bad"))})`);
  ok(sect("good") && !/ci-local: job good/.test(sect("good")), "a passing run gets no such line");
  const plain = run(mk, join(mk, "scripts", "ci-local.py"), ["--keep-going"]);
  ok(!/ci-local: job bad FAILED/.test(plain.stdout), "without markers the output is as before");
  // (end to end through pretest's tailer and its tail bounds, as the worker keeps them (Codex on #7925): output with no
  //  newline of its own keeps its text and the line stays whole; a job named like a key (cache-key) isn't redacted; a
  //  block label of 42 lines still leaves the line last; marker text in a label doesn't cut it)
  {
    const yml = "name: t\non: push\njobs:\n" +
      "  art:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: compile\n        run: |\n          printf 'artifact: results-browser-suite-shard-0001'; exit 3\n" +
      "  long:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: compile\n        run: for i in $(seq 1 400); do printf 'trace line '; done; exit 3\n" +
      "  cache-key:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: compile\n        run: exit 3\n" +
      "  block:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: |\n          Compile C sources\n" + "          line break\n".repeat(41) + "        run: exit 3\n" +
      "  mark:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: \"Check ::ci-local-job:: boundary handling\"\n        run: exit 3\n" +
      "  urljob:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: \"Compile " + "unit ".repeat(49) + "https://userAAAAAAAAAAAA:passBBBBBBBBBBBB@example.invalid/x\"\n        run: exit 3\n" +
      "  fulljob:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: compile\n        run: |\n          echo 'setup completed'; echo 'compiler: unsupported target'; for i in $(seq 3 40); do echo $i; done; exit 3\n" +
      "  blankjob:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: |-\n\n          Compile sources\n        run: exit 3\n";
    const tw = scratch(yml);
    const tails = join(tw, "tails.json");
    spawnSync("python3", ["-I", "-c", W.TAILER, tails, String(W.TAILER_KEEP), String(W.TAIL_JOBS), "python3", join(tw, "scripts", "ci-local.py"), "--keep-going"],
      { cwd: tw, encoding: "utf8", env: { ...process.env, CI_LOCAL_JOB_MARKERS: "1" }, timeout: 120_000 });
    let kept = [];
    try { kept = JSON.parse(readFileSync(tails, "utf8")); } catch { /* checked below */ }
    const tail = (j) => W.boundTail((kept.find((k) => k.name === j)?.lines ?? []).map(String), j);
    const last = (j) => tail(j).at(-1) ?? "";
    ok(tail("art").includes("artifact: results-browser-suite-shard-0001") && last("art") === "ci-local: job art FAILED (3): compile", `output with no newline keeps its text, and the line is whole (${JSON.stringify(tail("art").slice(-2))})`);
    ok(last("long") === "ci-local: job long FAILED (3): compile", `after a long unterminated line too (${JSON.stringify(last("long"))})`);
    ok(last("cache-key") === "ci-local: job cache-key FAILED (3): compile", `a job named like a key keeps its code and step (${JSON.stringify(last("cache-key"))})`);
    ok(last("block") === "ci-local: job block FAILED (3): Compile C sources", `a block label: its first line, and the line last (${JSON.stringify(last("block"))})`);
    ok(last("mark") === "ci-local: job mark FAILED (3): Check ci-local-job boundary handling", `marker text in a label doesn't cut the line (${JSON.stringify(last("mark"))})`);
    // (Codex's final round: a long label isn't cut, so a URL's userinfo in it is still redacted whole; a full tail of 40
    //  lines loses only one line to the diagnostic, none to its separator; a label whose first line is blank)
    const url = last("urljob");
    ok(url.startsWith("ci-local: job urljob FAILED (3): Compile ") && url.includes("://[redacted]@") && !/userAAAA|passBBBB/.test(url), `a long label with a URL: not cut, its userinfo redacted (${JSON.stringify(url.slice(-60))})`);
    const full = tail("fulljob");
    ok(full.length === 40 && full.includes("compiler: unsupported target") && !full.includes("setup completed") && full.at(-1) === "ci-local: job fulljob FAILED (3): compile", `a full tail: 39 of its own lines and the diagnostic, the separator takes no place (${full.length}; ${JSON.stringify(full.slice(0, 2))})`);
    ok(last("blankjob") === "ci-local: job blankjob FAILED (3): Compile sources", `a label whose first line is blank gives its next (${JSON.stringify(last("blankjob"))})`);
  }
  // (CI_LOCAL_CLEAN_IGNORED=1: before each job every git-ignored path goes but installed packages, the engine modules in
  //  wasm/ and cargo's target; a tracked or untracked-but-not-ignored file stays; without it, nothing ignored is removed)
  {
    const cw = scratch("name: t\non: push\njobs:\n  look:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: ls -d web/dist-cocalc app.tmp.js node_modules web/x/node_modules wasm/m.wasm wasm/.installed.json engine/target notes.txt keep.txt 2>/dev/null | sort | tr '\\n' ' '; echo\n");
    writeFileSync(join(cw, ".gitignore"), "web/dist-cocalc/\napp.tmp.js\nnode_modules/\nnode_modules\nwasm/*.wasm\nwasm/.installed.json\nengine/target/\nlink-out\n");
    for (const d of ["web/dist-cocalc", "node_modules", "web/x/node_modules", "wasm", "engine/target", "outside"]) mkdirSync(join(cw, d), { recursive: true });
    for (const f of ["web/dist-cocalc/index.html", "app.tmp.js", "node_modules/p.js", "web/x/node_modules/q.js", "wasm/m.wasm", "wasm/.installed.json", "engine/target/t.o", "notes.txt", "keep.txt", "outside/precious.txt", "web/new-notes.txt"]) writeFileSync(join(cw, f), "x");
    spawnSync("git", ["add", "keep.txt", ".gitignore"], { cwd: cw });
    spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "-m", "k"], { cwd: cw });
    // (an ignored symlink to a directory outside: unlinked, never followed)
    symlinkSync(join(cw, "outside"), join(cw, "link-out"));
    const lr = run(cw, join(cw, "scripts", "ci-local.py"), ["--list-clean"]);
    let listed = [];
    try { listed = lr.stdout.trim().split("\n").map((l) => JSON.parse(l)).sort(); } catch { listed = [`(not one JSON name a line: ${lr.stdout.slice(0, 80)} ${lr.stderr.trim().split("\n").pop()})`]; }
    ok(listed.join() === "app.tmp.js,link-out,web/dist-cocalc/", `--list-clean names the build output and nothing kept (${listed.join()})`);
    ok(existsSync(join(cw, "app.tmp.js")) && existsSync(join(cw, "web/dist-cocalc/index.html")), "--list-clean removes nothing");
    const without = run(cw, join(cw, "scripts", "ci-local.py"), ["--keep-going"]);
    ok(/web\/dist-cocalc/.test(without.stdout) && existsSync(join(cw, "app.tmp.js")), "without CI_LOCAL_CLEAN_IGNORED, nothing ignored is removed (as before)");
    const withIt = run(cw, join(cw, "scripts", "ci-local.py"), ["--keep-going"], { CI_LOCAL_CLEAN_IGNORED: "1" });
    const seen = (withIt.stdout.split("\n").find((l) => /keep\.txt/.test(l)) ?? "").trim();
    ok(withIt.status === 0 && seen === "engine/target keep.txt node_modules notes.txt wasm/.installed.json wasm/m.wasm web/x/node_modules", `with it, the job sees only what a fresh runner's setup gives (${seen})`);
    ok(!existsSync(join(cw, "link-out")) && existsSync(join(cw, "outside/precious.txt")), "an ignored symlink is unlinked, its target untouched");
    // (an untracked file that isn't ignored, beside ignored output in a directory git lists whole (web/ is untracked
    //  here): uncommitted source, never listed or removed: the test review on #7931)
    ok(!listed.some((p) => p.startsWith("web/new-notes")) && existsSync(join(cw, "web/new-notes.txt")) && !existsSync(join(cw, "web/dist-cocalc")), "an untracked file that isn't ignored, beside ignored output in the same directory, is kept (and the output beside it goes)");
    // (and when git does list such a directory whole (its --directory form for an untracked directory), the walk takes
    //  only what is ignored: the listing given as web/, the call made directly: the test review on #7931)
    mkdirSync(join(cw, "web", "dist-cocalc"), { recursive: true });
    writeFileSync(join(cw, "web", "dist-cocalc", "index.html"), "x");
    const wr = spawnSync("python3", ["-c", `import importlib.util, json, subprocess
spec = importlib.util.spec_from_file_location("cl", ${JSON.stringify(join(cw, "scripts", "ci-local.py"))})
cl = importlib.util.module_from_spec(spec); spec.loader.exec_module(cl)
real = cl._git
cl._git = lambda *a, data=None: subprocess.CompletedProcess(a, 0, b"web/\\0", b"") if a[0] == "ls-files" else real(*a, data=data)
print(json.dumps(cl.ignored_to_clean()))`], { cwd: cw, encoding: "utf8", env: baseEnv() });
    let walked = null;
    try { walked = JSON.parse(wr.stdout); } catch { /* checked below */ }
    ok(walked && JSON.stringify(walked) === JSON.stringify(["web/dist-cocalc/"]), `a directory listed whole is walked: its ignored output taken, its untracked source not (${wr.stdout.trim()} ${wr.stderr.trim().split("\n").pop()})`);
  }
  // (Codex on #7931: a kept path inside an ignored directory, ignored files beside tracked ones in node_modules/ and
  //  engine/target/, names git would read as pathspecs, names with a newline, a step's own ci-local, a removal that fails)
  {
    const k = scratch("name: t\non: push\njobs:\n  look:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo \"inherited=${CI_LOCAL_CLEAN_IGNORED:-none}\"; touch ran.txt\n");
    writeFileSync(join(k, ".gitignore"), "/cache/\nnode_modules/\nengine/target/\n/:cache/\n/:(cache)/\nnode_modules?\nwasm/*\n!wasm/.keep\n/out/\nran.txt\n");
    for (const d of ["cache/node_modules/pkg", "node_modules/pkg", "engine/target/release", ":cache", ":(cache)", "wasm"]) mkdirSync(join(k, d), { recursive: true });
    for (const f of ["cache/stale.js", "cache/node_modules/pkg/index.js", "node_modules/.keep", "node_modules/pkg/index.js", "engine/target/.keep", "engine/target/release/lib.rlib", ":cache/stale.tmp", ":(cache)/stale.tmp", "wasm/.keep", "node_modules\n", "wasm/\nengine.wasm"]) writeFileSync(join(k, f), "x");
    spawnSync("git", ["add", "-f", ".gitignore", "node_modules/.keep", "engine/target/.keep", "wasm/.keep"], { cwd: k });
    spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "-m", "k"], { cwd: k });
    const lc = run(k, join(k, "scripts", "ci-local.py"), ["--list-clean"]);
    const lines = lc.stdout.trim().split("\n");
    let names = null;
    try { names = lines.map((l) => JSON.parse(l)).sort(); } catch { /* checked below */ }
    ok(lc.status === 0 && names && JSON.stringify(names) === JSON.stringify([":(cache)/", ":cache/", "cache/stale.js", "node_modules\n"]), `--list-clean: one JSON name a line; a kept node_modules inside an ignored cache/ stays, pathspec-like names are names, a name with a newline is itself (${lc.stdout.trim()} ${lc.stderr.trim().split("\n").pop()})`);
    const w = run(k, join(k, "scripts", "ci-local.py"), ["--keep-going"], { CI_LOCAL_CLEAN_IGNORED: "1" });
    const gone = (f) => !existsSync(join(k, f));
    ok(w.status === 0 && gone("cache/stale.js") && gone(":cache") && gone(":(cache)") && gone("node_modules\n"), `the ignored output goes (${w.status} ${w.stderr.trim().split("\n").pop()})`);
    ok(["cache/node_modules/pkg/index.js", "node_modules/pkg/index.js", "engine/target/release/lib.rlib", "wasm/\nengine.wasm", "node_modules/.keep", "wasm/.keep"].every((f) => existsSync(join(k, f))), "kept: node_modules anywhere (inside an ignored directory too, and beside a tracked file), cargo's target, wasm/'s ignored contents");
    ok(/inherited=none/.test(w.stdout), "a step's environment doesn't carry CI_LOCAL_CLEAN_IGNORED (a ci-local it runs isn't told to clean)");
    // (another repository inside, ignored (:cache/) or deeper in an ignored directory (gen/repo/, gen/ holding nothing kept): left whole, its own
    //  commit and all, as git clean -X leaves it: Codex's final round on #7931)
    writeFileSync(join(k, ".gitignore"), readFileSync(join(k, ".gitignore"), "utf8") + "/gen/\n");
    for (const d of [":cache", "gen/repo"]) {
      mkdirSync(join(k, d), { recursive: true });
      spawnSync("git", ["init", "-q"], { cwd: join(k, d) });
      writeFileSync(join(k, d, "work.txt"), "w");
      spawnSync("git", ["add", "work.txt"], { cwd: join(k, d) });
      spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "-m", "local only"], { cwd: join(k, d) });
    }
    writeFileSync(join(k, "gen", "stale2.js"), "x");
    const nl = run(k, join(k, "scripts", "ci-local.py"), ["--list-clean"]).stdout;
    const nw = run(k, join(k, "scripts", "ci-local.py"), ["--keep-going"], { CI_LOCAL_CLEAN_IGNORED: "1" });
    const kept2 = [":cache", "gen/repo"].every((d) => existsSync(join(k, d, ".git")) && existsSync(join(k, d, "work.txt")) && spawnSync("git", ["log", "--oneline"], { cwd: join(k, d), encoding: "utf8" }).stdout.includes("local only"));
    ok(nw.status === 0 && kept2 && !/:cache|gen\/repo/.test(nl) && !existsSync(join(k, "gen", "stale2.js")), `a repository inside, ignored or deeper in an ignored directory, is left whole, and the output beside it goes (${nl.trim().split("\n").join(" ")})`);
    // (a removal that fails: the run stops before the job, never runs beside the stale output)
    if (process.getuid?.() !== 0) {
      mkdirSync(join(k, "out"), { recursive: true });
      writeFileSync(join(k, "out", "stale.js"), "x");
      spawnSync("chmod", ["0555", join(k, "out")]);
      rmSync(join(k, "ran.txt"), { force: true });
      const f = run(k, join(k, "scripts", "ci-local.py"), ["--keep-going"], { CI_LOCAL_CLEAN_IGNORED: "1" });
      spawnSync("chmod", ["0755", join(k, "out")]);
      ok(f.status !== 0 && !existsSync(join(k, "ran.txt")) && /couldn't remove the ignored 'out\/'/.test(f.stdout + f.stderr), `a removal that fails stops the run before the job (${f.status})`);
    }
  }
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
  // (a matrix by the long tier's choice, as web-runner-sync's parts: a list or refused, never another context's guess)
  const lc = py(`res = []
for long in (False, True):
    cl.LONG = long
    res.append(cl.values_of("\${{ fromJSON(needs.changes.outputs.long == 'true' && '[1, 2]' || '[1]') }}"))
for bad in ("\${{ fromJSON(vars.T == 'x' && '[1, 2]' || '[1]') }}", "\${{ fromJSON('[]') }}", "\${{ fromJSON('3') }}", "\${{ needs.changes.outputs.long }}", "x"):
    try:
        cl.values_of(bad); res.append("accepted")
    except cl.Unsupported:
        res.append("refused")
print(json.dumps(res))`);
  ok(lc.stdout.trim() === '[[1], [1, 2], "refused", "refused", "refused", "refused", "refused"]', `a matrix by the long tier's choice is read as GitHub reads it, and nothing else is guessed (${lc.stdout.trim()}${lc.stderr.split("\n").slice(-2).join(" ")})`);
  // (what GitHub alone knows is refused in both tiers, in words: app-mobile-selftest.yml's matrix by the event would
  //  otherwise lose a part and end green, and a commit's name isn't known here)
  const evt = py(`res = []
for long in (False, True):
    cl.LONG = long
    for bad in ("\${{ fromJSON((github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && '[\\"image\\", \\"current\\"]' || '[\\"image\\"]') }}",
                "\${{ fromJSON(format('[\\"{0}\\"]', github.sha)) }}", "\${{ fromJSON(format('[{0}]', 1)) }}", "\${{ fromJSON(github.sha) }}",
                "\${{ fromJSON(needs.changes.outputs.long == 'true' && '[1, 2]' || github.event_name == 'push' && '[1]' || '[3]') }}"):
        try:
            cl.values_of(bad); res.append("accepted")
        except cl.Unsupported as e:
            res.append("refused" if "a matrix value that isn't" in str(e) and bad in str(e) else str(e))
    try:
        cl.job_timeout({"timeout-minutes": "\${{ github.event_name == 'schedule' && 60 || 20 }}"}); res.append("accepted")
    except cl.Unsupported:
        res.append("refused")
print(json.dumps(res))`);
  ok(evt.stdout.trim() === JSON.stringify(Array(12).fill("refused")).replaceAll(",", ", "), `a matrix or timeout by the event, the commit or format() is refused in words (${evt.stdout.trim()}${evt.stderr.split("\n").slice(-2).join(" ")})`);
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

  // ---- a matrix from the resolver (ci-paths.mjs) is resolved once per job, however many combinations it has
  {
    const rv = scratch("name: t\non: push\njobs:\n  m:\n    runs-on: ubuntu-24.04\n    strategy:\n      matrix:\n        x: ${{ fromJSON(needs.changes.outputs.mx) }}\n    steps:\n      - run: echo ${{ matrix.x }}\n");
    writeFileSync(join(rv, "scripts", "ci-paths.mjs"), 'import { appendFileSync } from "node:fs";\nappendFileSync(process.env.CALLS, "x\\n");\nconsole.log("mx=" + JSON.stringify(["a", "b", "c", "d", "e"]));\n');
    const calls = join(rv, "calls.txt");
    const count = () => { try { return readFileSync(calls, "utf8").split("\n").filter(Boolean).length; } catch { return 0; } };
    const counts = [];
    for (const args of [["--list"], ["--list-json"], ["--dry-run"], ["--only", "m#1+", "--list-json"]]) {
      rmSync(calls, { force: true });
      const r = run(rv, join(rv, "scripts", "ci-local.py"), args, { CALLS: calls });
      counts.push(`${args.join(" ")}:${r.status}:${count()}`);
    }
    ok(counts.every((c) => /:0:1$/.test(c)), `a resolver matrix of 5 is resolved once for --list, --list-json, --dry-run and a unit pick (${counts.join(", ")})`);
  }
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
  // (a malformed unit is refused before anything runs; a job named whole runs whole)
  for (const bad of ["m#", "m#+", "m#1x", "m#-1"]) {
    rmSync(join(mx, "ran.txt"), { force: true });
    const rb = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", bad]);
    ok(rb.status !== 0 && /a number from 0/.test(rb.stderr) && !existsSync(join(mx, "ran.txt")), `--only ${bad} is refused before anything runs`);
  }
  rmSync(join(mx, "ran.txt"), { force: true });
  const mw = run(mx, join(mx, "scripts", "ci-local.py"), ["--only", "m#9,m"]);
  ok(mw.status === 0 && readFileSync(join(mx, "ran.txt"), "utf8").trim().split("\n").length === 3, "a job named whole runs whole, whatever units of it are named too");
  // (the plan says what this run runs: the chosen combinations only)
  const lj = (only) => { try { return JSON.parse(run(mx, join(mx, "scripts", "ci-local.py"), ["--list-json", "--only", only]).stdout).jobs.find((j) => j.name === "m")?.runs; } catch { return null; } };
  const lt = run(mx, join(mx, "scripts", "ci-local.py"), ["--list", "--only", "m#1"]).stdout;
  ok(lj("m#1") === 1 && lj("m#1+") === 2 && lj("m#9") === 0 && lj("m") === 3 && /^m: 1 run\(s\)/m.test(lt), `--list-json and --list count the combinations chosen (m#1: ${lj("m#1")}, m#1+: ${lj("m#1+")}, m#9: ${lj("m#9")}, m: ${lj("m")})`);
  // (a TERM after one combination finished: the JSON report still has that combination, with its number)
  const slow = scratch("name: t\non: push\njobs:\n  s:\n    runs-on: ubuntu-24.04\n    strategy:\n      matrix:\n        x: [a, b]\n    steps:\n      - run: test \"${{ matrix.x }}\" = a || sleep 30\n");
  const sOut = join(slow, "s.json");
  const sp = spawn("python3", [join(slow, "scripts", "ci-local.py"), "--report-json", sOut], { cwd: slow, stdio: ["ignore", "pipe", "pipe"] });
  let seenB = false;
  sp.stdout.on("data", (d) => { if (!seenB && /--- s \{'x': 'b'\}/.test(String(d))) { seenB = true; setTimeout(() => sp.kill("SIGTERM"), 500); } });
  await new Promise((res) => sp.on("close", res));
  let srep = null;
  try { srep = JSON.parse(readFileSync(sOut, "utf8")); } catch { /* checked below */ }
  ok(seenB && srep?.interrupted === "SIGTERM" && srep.jobs.length === 1 && srep.jobs[0].index === 0 && srep.jobs[0].ok === true, `a TERM after the first combination: the JSON report keeps it, with its number (${JSON.stringify(srep?.jobs)})`);

} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
