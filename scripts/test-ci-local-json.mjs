// ci: checks.6 order=33
// scripts/ci-local.py's structured output, read by ci/pretest: `--list-json` (the plan: each job with its runs and
// timeout, and what's skipped and why), `--report-json PATH` (each job run with its result and seconds, written whole
// and then renamed), and web-browser's include-only matrix, which is the changes job's output (scripts/ci-paths.mjs)
// and is planned as its entries.  The report rows run a copy of ci-local.py in a scratch directory, with a two-job
// workflow there: ci-local.py removes generated directories under its own root before each job, so it never runs in
// this checkout here.
//   node scripts/test-ci-local-json.mjs
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  ok(rep?.jobs.every((j) => typeof j.seconds === "number" && j.seconds >= 0 && j.combo === null), "each job run has its seconds, and no combination without a matrix");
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
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
