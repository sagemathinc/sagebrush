// ci: checks.6 order=36
// ci/pretest/oneshot.mjs (one PR's whole run on one VM, in lanes) and ci/pretest/table.mjs (the night's table), on a
// scratch repository with a copy of ci-local.py and a small workflow: a pass, a fail, a job that fails in its lane and
// passes alone (flaky), a macOS job (not planned), a conflict, and a PR that changes engine/.
//   node scripts/test-pretest-oneshot.mjs
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as O from "../ci/pretest/oneshot.mjs";
import * as T from "../ci/pretest/table.mjs";
import * as W from "../ci/pretest/worker-run.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const git = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};

// ---- arguments
{
  const good = ["--pr", "7", "--head", "b".repeat(40), "--master", "a".repeat(40), "--out", "/tmp/x"];
  const a = O.parseArgs(good);
  ok(a.pr === 7 && a.lanes === 8 && a.cpus === 32 && a.repo === O.REPO, "the defaults: 8 lanes, 32 CPUs, this repository");
  for (const [what, args] of [["a branch for head", ["--pr", "7", "--head", "main", "--master", "a".repeat(40), "--out", "x"]], ["no out", good.slice(0, 6)], ["0 lanes", [...good, "--lanes", "0"]], ["a PR that isn't a number", ["--pr", "7;x", ...good.slice(2)]]]) {
    let threw = false;
    try { O.parseArgs(args); } catch { threw = true; }
    ok(threw, `refused: ${what}`);
  }
}

const dir = mkdtempSync(join(tmpdir(), "pretest-oneshot-"));
try {
  const origin = join(dir, "origin");
  mkdirSync(join(origin, "scripts"), { recursive: true });
  mkdirSync(join(origin, ".github", "workflows"), { recursive: true });
  mkdirSync(join(origin, "engine"), { recursive: true });
  copyFileSync(join(root, "scripts", "ci-local.py"), join(origin, "scripts", "ci-local.py"));
  writeFileSync(join(origin, "scripts", "wasm-fetch.mjs"), "\n");
  // (the build of M's modules: each one says what it was built from; an engine marked broken doesn't build)
  writeFileSync(join(origin, "scripts", "build-engine.mjs"), 'import { mkdirSync, readFileSync, writeFileSync } from "node:fs";\nconst e = readFileSync("engine/e.txt", "utf8");\nif (e.includes("broken")) { console.log("error[E0425]: the engine is broken"); process.exit(101); }\nif (e.includes("shared")) { const { spawn } = await import("node:child_process"); const k = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true, env: { PATH: process.env.PATH } }); writeFileSync("helper.pid", String(k.pid)); writeFileSync(process.env.SHARED_PID, String(k.pid)); k.unref(); }\nif (e.includes("stall")) { const { spawn } = await import("node:child_process"); const k = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true, env: { PATH: process.env.PATH } }); writeFileSync(process.env.STALL_PID, String(k.pid)); setInterval(() => {}, 1000); }\nmkdirSync("wasm", { recursive: true });\nfor (const m of ["sagebrush-engine.wasm", "sagebrush-mp.wasm"]) writeFileSync(`wasm/${m}`, `built from ${e}`);\nwriteFileSync("wasm/notes.txt", "not a module");\n');
  // (a helper the build left for the check: it must still be running, as it would under CI's one job; with
  //  engine/e.txt saying "exit", the check ends it and waits for it to be gone, reaped, not left a zombie)
  writeFileSync(join(origin, "scripts", "check-fresh-wasm.mjs"), 'import { existsSync, readFileSync } from "node:fs";\nif (existsSync("helper.pid")) {\n  const pid = Number(readFileSync("helper.pid", "utf8"));\n  try { process.kill(pid, 0); } catch { console.log("the build helper is gone"); process.exit(1); }\n  if (readFileSync("engine/e.txt", "utf8").includes("exit")) {\n    process.kill(pid, "SIGTERM");\n    const end = Date.now() + 3000;\n    for (;;) { try { process.kill(pid, 0); } catch { break; } if (Date.now() > end) { console.log("the helper is still there (a zombie?)"); process.exit(1); } await new Promise((r) => setTimeout(r, 50)); }\n  }\n}\n');
  // (master's pins record its own engine source here; a master with pending pins is made below)
  writeFileSync(join(origin, "scripts", "wasm-pins.mjs"), 'console.log(process.argv.includes("--state") ? "current" : "")\n');
  writeFileSync(join(origin, ".github", "workflows", "ci.yml"),
    "name: t\non: push\njobs:\n" +
    "  good:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: test -z \"$TMP_LOG\" || echo \"$TMPDIR\" >> \"$TMP_LOG\"\n      - run: test -f a.txt && test -f b.txt\n" +
    "  bad:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: test -z \"$TMP_LOG\" || echo \"$TMPDIR\" >> \"$TMP_LOG\"\n      - run: \"false\"\n" +
    // (fails the first time anywhere on this machine, then passes: a clash between lanes, as the night run sees one)
    "  shaky:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: test -z \"$WASM_LOG\" || { echo \"shaky $(cat wasm/sagebrush-engine.wasm 2>/dev/null || echo none)\" >> \"$WASM_LOG\"; }\n      - run: test -f \"$SHAKY_MARK\" || { touch \"$SHAKY_MARK\"; false; }\n" +
    "  sees:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: test -z \"$WASM_LOG\" || { echo \"sees $(cat wasm/sagebrush-engine.wasm 2>/dev/null || echo none) $(cat wasm/sagebrush-mp.wasm 2>/dev/null || echo none)\" >> \"$WASM_LOG\"; }\n" +
    "  mac:\n    runs-on: macos-15\n    steps:\n      - run: \"false\"\n" +
    // (rebuilt only when a PR changes engine/; here it fails, so a rebuild shows)
    "  engine-wasm:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: \"false\"\n");
  writeFileSync(join(origin, "a.txt"), "a\n");
  writeFileSync(join(origin, "c.txt"), "base\n");
  writeFileSync(join(origin, "engine", "e.txt"), "base\n");
  git(origin, "init", "-q", "-b", "master");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "base");
  const branch = (name, file, text) => {
    git(origin, "checkout", "-q", "-b", name, "master");
    writeFileSync(join(origin, file), text);
    git(origin, "add", ".");
    git(origin, "commit", "-q", "-m", name);
    const h = git(origin, "rev-parse", "HEAD");
    git(origin, "checkout", "-q", "master");
    return h;
  };
  const plain = branch("plain", "b.txt", "pr\n");
  const conflicting = branch("conflicting", "c.txt", "theirs\n");
  const engine = branch("engine", "engine/e.txt", "changed\n");
  const broken = branch("broken", "engine/e.txt", "broken\n");
  const stall = branch("stall", "engine/e.txt", "stall\n");
  const shared = branch("shared", "engine/e.txt", "shared\n");
  const sharedExit = branch("shared-exit", "engine/e.txt", "shared exit\n");
  // (a PR whose workflow no longer has the good job: master's plan still does, so it comes back missing)
  const wf = join(origin, ".github", "workflows", "ci.yml");
  const drops = branch("drops", ".github/workflows/ci.yml", readFileSync(wf, "utf8").replace(/  good:\n(?:    .*\n|      .*\n)*/, ""));
  // (a PR whose workflow has none of master's jobs: every planned job comes back missing)
  const nojobs = branch("nojobs", ".github/workflows/ci.yml", "name: t\non: push\njobs:\n  other:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: \"true\"\n");
  writeFileSync(join(origin, "c.txt"), "ours\n");
  writeFileSync(join(origin, "b.txt"), "on master\n");
  git(origin, "commit", "-q", "-am", "ours");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "b on master");
  const master = git(origin, "rev-parse", "HEAD");
  rmSync(join(origin, "b.txt"));
  git(origin, "commit", "-q", "-am", "no b on master");
  const master2 = git(origin, "rev-parse", "HEAD");

  const at = (name, pr, head, extra = {}) => ({ pr, head, master: master2, out: join(dir, `${name}.json`), work: join(dir, `work-${name}`), lanes: 2, cpus: 4, repo: origin, budgetMin: 150, ...extra });
  const marks = join(dir, "marks");
  mkdirSync(marks);

  // the plain PR: 2 lanes, a pass, a fail, a flaky job, macOS not planned
  const r = await O.run(at("plain", 7, plain), Date.now, { SHAKY_MARK: join(marks, "shaky"), TMP_LOG: join(marks, "tmpdirs") });
  ok(r.outcome === "fail" && r.tree && r.engine === "pinned" && r.lanes === 2, `a PR with a failing job: fail, against the pinned engine (${r.outcome}${r.why ? ", " + r.why : ""})`);
  ok(r.jobs.good?.[0] === "pass" && r.jobs.bad?.[0] === "fail" && r.jobs.shaky?.[0] === "flaky" && !("mac" in r.jobs) && !("engine-wasm" in r.jobs),
    "good passes, bad fails, shaky failed in its lane and passed alone (flaky); macOS and engine-wasm (the engine is pinned) aren't planned");
  ok(r.fail.join() === "bad" && r.flaky.join() === "shaky" && r.missing.length === 0, "the result lists the failed and the flaky jobs by name");
  ok(existsSync(join(dir, "work-plain", "lane-0")) && existsSync(join(dir, "work-plain", "lane-1")), "each lane has its own clone");
  const tmps = [...new Set(readFileSync(join(marks, "tmpdirs"), "utf8").trim().split("\n"))];
  ok(tmps.length >= 2 && tmps.every((t) => t.startsWith(join(dir, "work-plain", "tmp-"))), `each lane's jobs get the lane's own TMPDIR (${tmps.join(" ")})`);
  ok(existsSync(join(dir, "work-plain", "lane-0.ci-local-report.json")) && existsSync(join(dir, "work-plain", "lane-1.ci-local-report.json")), "each lane's ci-local report is named for its own clone, never shared");
  const line = O.writeOut(at("plain", 7, plain).out, r);
  ok(line.length <= 4000 && JSON.parse(readFileSync(at("plain", 7, plain).out, "utf8")).pr === 7 && !existsSync(at("plain", 7, plain).out + ".tmp"), "the result is one line of at most 4 KB, written whole");
  const big = O.resultLine({ ...r, jobs: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`job-${i}-xxxxxxxx`, ["pass", 100]])) });
  ok(big.length <= 4000 && JSON.parse(big).truncated === true && JSON.parse(big).fail.join() === "bad", "a line over 4 KB drops the per-job map, never the outcome or the failed names");
  const parses = (t) => { try { return JSON.parse(t); } catch { return null; } };
  const huge = O.resultLine({ ...r, fail: Array.from({ length: 500 }, (_, i) => `job-${i}-${"x".repeat(30)}`) });
  ok(huge.length <= 4000 && parses(huge)?.truncated === true && parses(huge)?.outcome === "fail" && parses(huge)?.head === r.head, "a line still over 4 KB with its name lists cut is whole JSON, outcome and head kept");

  // a zero budget: no second run, so the shaky job is a fail
  const z = await O.run(at("zero", 7, plain, { budgetMin: -1 }), Date.now, { SHAKY_MARK: join(marks, "shaky-zero") });
  ok(z.jobs.shaky?.[0] === "fail" && z.flaky.length === 0, "with no budget left, a failed job isn't run again (fail, not flaky)");

  // a conflict: nothing runs
  const c = await O.run(at("conflict", 8, conflicting));
  ok(c.outcome === "conflict" && Object.keys(c.jobs).length === 0 && !existsSync(join(dir, "work-conflict", "lane-0")), "a conflicting PR is a conflict, and no lane is made");

  // a PR that changes engine/: the engine is rebuilt (its jobs together)
  const e = await O.run(at("engine", 9, engine), Date.now, { SHAKY_MARK: join(marks, "shaky-e"), WASM_LOG: join(marks, "wasm-e") });
  const seen = readFileSync(join(marks, "wasm-e"), "utf8").trim().split("\n");
  ok(seen.includes("sees built from changed built from changed"), `with the engine rebuilt, a job in another lane tests M's own modules, every one of them (${JSON.stringify(seen)})`);
  ok(seen.filter((l) => l.startsWith("shaky ")).length === 2 && seen.filter((l) => l.startsWith("shaky ")).every((l) => l === "shaky built from changed"), "and so does a failed job's retry, alone: it runs again on M's engine");
  ok(existsSync(join(dir, "work-engine", "engine-build", "wasm", "sagebrush-engine.wasm")) && !existsSync(join(dir, "work-engine", "lane-0", "wasm", "notes.txt")), "M's modules are built once, in a clone of their own; only the modules are laid into the lanes");
  ok(e.jobs.shaky?.[0] === "flaky", "a job that failed then passed on the rebuilt engine is flaky (the retry isn't refused for an engine run)");
  // (engine-wasm is planned; here ci-local refuses its lane, as there are no pinned modules in this scratch repository,
  // so that lane never reaches its report: the run is infra, never a pass)
  ok(e.engine === "rebuilt" && "engine-wasm" in e.jobs && e.jobs["engine-wasm"][0] !== "pass" && e.outcome === "infra" && /^lane \d+: /.test(e.why ?? ""), `a PR that changes engine/ gets the engine rebuilt (engine-wasm is planned); its refused lane makes the run infra (${e.outcome}, ${e.why})`);
  // a job the PR's own workflow dropped: missing, so the PR isn't a pass
  const d = await O.run(at("drops", 12, drops), Date.now, { SHAKY_MARK: join(marks, "shaky-d") });
  ok(d.jobs.good?.[0] === "missing" && d.missing.join() === "good" && d.outcome === "fail", "a job the PR's workflow no longer has is missing, and the PR fails");
  ok(O.touchesEngine(join(dir, "work-plain", "base"), master2, plain) === false, "a PR that doesn't change engine/ doesn't");
  git(origin, "checkout", "-q", "-b", "moveout", "master");
  git(origin, "mv", "engine/e.txt", "e-moved.txt");
  git(origin, "commit", "-q", "-m", "move out of engine");
  const moveout = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "master");
  ok(O.touchesEngine(origin, master2, moveout) === true, "a PR that moves a file out of engine/ changes engine/ (the rename's old path counts)");
  git(origin, "checkout", "-q", "-b", "accent", "master");
  writeFileSync(join(origin, "engine", "r\u00e9sum\u00e9.txt"), "x\n");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "an accented name in engine");
  const accentBase = git(origin, "rev-parse", "HEAD");
  git(origin, "mv", "engine/r\u00e9sum\u00e9.txt", "r\u00e9sum\u00e9.txt");
  git(origin, "commit", "-q", "-m", "moved out");
  const accentHead = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "master");
  ok(O.touchesEngine(origin, accentBase, accentHead) === true, "a non-ASCII name moved out of engine/ counts too (paths unquoted)");
  // (the browser cloud core's crate is a pinned module's source too: a change only there rebuilds, never tests the pinned bytes)
  git(origin, "checkout", "-q", "-b", "cloudonly", "master");
  mkdirSync(join(origin, "cloud-core", "src"), { recursive: true });
  writeFileSync(join(origin, "cloud-core", "src", "lib.rs"), "compile_error!(\"x\");\n");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "a cloud-core-only change");
  const cloudOnly = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "master");
  ok(O.touchesEngine(origin, master2, cloudOnly) === true, "a PR that changes only cloud-core/ changes the engine (its module is rebuilt, never the stale pinned one)");
  const nj = await O.run(at("nojobs", 15, nojobs, { budgetMin: -1 }));
  ok(nj.outcome === "infra" && /no job ran/.test(nj.why ?? "") && nj.missing.length > 0 && nj.fail.length === 0, `a run in which no planned job ran is infra, never a fail (${nj.outcome}, ${nj.why})`);

  // a head that isn't there: infra, never pass or fail
  const i = await O.run(at("missing", 10, "f".repeat(40)));
  ok(i.outcome === "infra" && /^fetch: /.test(i.why) && !/[<>@"'`]/.test(i.why), `a head that can't be fetched is infra, saying so in plain words (${i.why})`);

  // a master whose own ci-local.py predates --list-json: infra without --ci-local; with it, the trusted copy plans
  // and runs every lane
  const old = join(dir, "old-ci-local");
  git(dir, "clone", "-q", origin, old);
  git(old, "checkout", "-q", "master");
  writeFileSync(join(old, "scripts", "ci-local.py"), "import sys\nsys.exit('ci-local.py: error: unrecognized arguments: ' + ' '.join(sys.argv[1:]))\n");
  git(old, "commit", "-q", "-am", "an old ci-local");
  const oldMaster = git(old, "rev-parse", "HEAD");
  git(old, "update-ref", "refs/heads/plain", plain);
  const trusted = join(dir, "trusted-ci-local.py");
  copyFileSync(join(root, "scripts", "ci-local.py"), trusted);
  const o1 = await O.run({ ...at("old1", 7, plain), master: oldMaster, repo: old, budgetMin: -1 });
  ok(o1.outcome === "infra" && /list-json/.test(o1.why ?? ""), `an old master's ci-local.py can't plan: infra, saying why (${(o1.why ?? "").slice(0, 60)})`);
  const o2 = await O.run({ ...at("old2", 7, plain), master: oldMaster, repo: old, budgetMin: -1, ciLocal: trusted }, Date.now, { SHAKY_MARK: join(marks, "shaky-old") });
  ok(o2.outcome === "fail" && o2.jobs.good?.[0] === "pass" && o2.jobs.bad?.[0] === "fail" && o2.missing.length === 0, "with --ci-local, the trusted copy plans and runs every lane over the old one");
  const o3 = await O.run({ ...at("old3", 7, plain), master: oldMaster, repo: old, ciLocal: join(dir, "nope.py") });
  ok(o3.outcome === "infra" && /^ci-local: /.test(o3.why ?? ""), "a --ci-local file that isn't there is infra, before planning");
  // (a master whose pins are pending: its pinned modules are an older engine's, so the run builds the engine, as make
  //  test does, though the PR doesn't change engine/)
  const pend = join(dir, "pending-pins");
  git(dir, "clone", "-q", origin, pend);
  git(pend, "checkout", "-q", "master");
  writeFileSync(join(pend, "scripts", "wasm-pins.mjs"), 'console.log("pending")\n');
  git(pend, "commit", "-q", "-am", "pins pending");
  const pendMaster = git(pend, "rev-parse", "HEAD");
  git(pend, "update-ref", "refs/heads/plain", plain);
  const pp = await O.run({ ...at("pend", 7, plain), master: pendMaster, repo: pend, budgetMin: -1 }, Date.now, { SHAKY_MARK: join(marks, "shaky-pend"), WASM_LOG: join(marks, "wasm-pend") });
  ok(readFileSync(join(marks, "wasm-pend"), "utf8").includes("sees built from base"), "with master's pins pending, every job tests M's own build, not the pinned modules");
  ok(pp.engine === "rebuilt" && pp.pins === "pending" && "engine-wasm" in pp.jobs, `with master's pins pending, the run rebuilds the engine though the PR doesn't touch engine/ (${pp.engine}, pins ${pp.pins})`);
  ok(r.engine === "pinned" && r.pins === "current", "with master's pins current and engine/ untouched, the pinned engine is tested");
  ok(JSON.stringify(O.BUILD_STEPS) === JSON.stringify([["scripts/build-engine.mjs"], ["scripts/check-fresh-wasm.mjs"]]), "the build is CI's: build-engine, then check-fresh-wasm");
  {
    // (a build that stalls is killed at its bound, its whole process group with it, and says so)
    const pidFile = join(marks, "stall-pid");
    process.env.STALL_PID = pidFile;
    const tree = git(origin, "merge-tree", "--write-tree", master2, stall).split("\n")[0];
    const t0 = Date.now();
    mkdirSync(join(dir, "work-stall"));
    // (the row's own bound: a build that is never killed fails the row instead of hanging the suite)
    const s = await Promise.race([O.buildModules({ work: join(dir, "work-stall"), master: master2, head: stall, cpus: 2 }, origin, tree, { timeoutMs: 1500 }),
      new Promise((r) => setTimeout(() => r({ ok: true, why: "never killed", log: pidFile }), 20_000).unref())]);
    delete process.env.STALL_PID;
    const kid = Number(readFileSync(pidFile, "utf8"));
    await new Promise((r) => setTimeout(r, 300));
    let kidAlive = true;
    try { process.kill(kid, 0); } catch { kidAlive = false; }
    ok(!s.ok && /timed out/.test(s.why) && Date.now() - t0 < 15_000 && !kidAlive && /passed its bound/.test(readFileSync(s.log, "utf8")),
      `a stalled engine build is killed at its bound, with everything it started (a helper in a process group of its own too), and says it timed out (${s.why}, ${Date.now() - t0} ms, child ${kidAlive ? "alive" : "gone"})`);
  }
  {
    // (a helper the build leaves for its next step is still there for it; at the build's end it's gone)
    const pidFile = join(marks, "shared-pid");
    process.env.SHARED_PID = pidFile;
    const tree = git(origin, "merge-tree", "--write-tree", master2, shared).split("\n")[0];
    mkdirSync(join(dir, "work-shared"));
    const s = await O.buildModules({ work: join(dir, "work-shared"), master: master2, head: shared, cpus: 2 }, origin, tree, { timeoutMs: 20_000 });
    delete process.env.SHARED_PID;
    const kid = Number(readFileSync(pidFile, "utf8"));
    await new Promise((r) => setTimeout(r, 300));
    let kidAlive = true;
    try { process.kill(kid, 0); } catch { kidAlive = false; }
    if (kidAlive) process.kill(kid, "SIGKILL");
    // (and one the next step ends is reaped at once: the step sees it gone, not a zombie)
    process.env.SHARED_PID = join(marks, "shared-exit-pid");
    const tree2 = git(origin, "merge-tree", "--write-tree", master2, sharedExit).split("\n")[0];
    mkdirSync(join(dir, "work-shared-exit"));
    const s2 = await O.buildModules({ work: join(dir, "work-shared-exit"), master: master2, head: sharedExit, cpus: 2 }, origin, tree2, { timeoutMs: 20_000 });
    delete process.env.SHARED_PID;
    ok(s2.ok, `a helper that a later step ends is reaped at once, so that step sees it gone (${s2.ok ? "built" : s2.why}: ${s2.ok ? "" : readFileSync(s2.log, "utf8").trim().split("\n").pop()})`);
    ok(s.ok && !kidAlive, `a helper the build starts (its own group, its own environment) serves the build's next step, and is gone at the build's end (${s.ok ? "built" : s.why}, helper ${kidAlive ? "left running" : "gone"})`);
  }
  {
    const b = await O.run(at("broken", 13, broken), Date.now, { SHAKY_MARK: join(marks, "shaky-b"), WASM_LOG: join(marks, "wasm-b") });
    ok(b.outcome === "fail" && /didn't build/.test(b.why) && !existsSync(join(marks, "wasm-b")) && b.diag.some((l) => /E0425/.test(l)),
      `a PR whose engine doesn't build fails, no job runs on a stale engine, and the build's own error is shown (${b.outcome}, ${b.why})`);
  }
  ok(O.pinsState(join(dir, "nowhere")) === "unknown", "pins that can't be read are unknown, so the engine is rebuilt, never trusted");
  const o4 = await O.run({ ...at("old4", 7, plain), master: oldMaster, repo: old, ciLocal: join(dir, "no<b>@all\"`'.py") });
  ok(o4.outcome === "infra" && /^ci-local: /.test(o4.why ?? "") && !/[<>@"'`]/.test(o4.why), `why is cut to plain characters, whatever the error said (${o4.why})`);

  // the image's environment reaches this run's own steps (master's plan), not only the lanes'
  const shim = join(dir, "shim");
  mkdirSync(shim);
  const real = spawnSync("sh", ["-c", "command -v python3"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(shim, "python3"), `#!/bin/sh\necho "$@" >> ${join(dir, "py.log")}\nexec ${real} "$@"\n`, { mode: 0o755 });
  const envFile = join(dir, "image-env.json");
  writeFileSync(envFile, JSON.stringify({ PATH: `${shim}:${process.env.PATH}` }));
  const savedPath = process.env.PATH;
  const p = await O.run(at("env", 7, plain, { env: envFile, budgetMin: -1 }), Date.now, { SHAKY_MARK: join(marks, "shaky-env") });
  process.env.PATH = savedPath;
  ok(p.outcome === "fail" && /--list-json/.test(readFileSync(join(dir, "py.log"), "utf8")), "the image's environment (--env) is this run's own too: master's plan ran with its python3");
  writeFileSync(join(dir, "bad-env.json"), '{"PATH": 1}');
  const be = await O.run(at("badenv", 7, plain, { env: join(dir, "bad-env.json") }));
  process.env.PATH = savedPath;
  ok(be.outcome === "infra" && /^env: /.test(be.why) && !existsSync(join(dir, "work-badenv")), "an image environment that isn't NAME: string is infra (env), before anything else");
  void master;

  // ---- the table: each PR's row only from its own VM's console file
  const files = join(dir, "consoles");
  mkdirSync(files);
  const put = (name, ...ls) => writeFileSync(join(files, name), ["boot: noise", ...ls, "[ 99.1] power off"].join("\n"));
  const L = (o) => `sb-result ${JSON.stringify({ v: 1, master: master2, fail: [], flaky: [], missing: [], ...o })}`;
  // (PR 7's VM also prints a forged pass for PR 8 and PR 13: neither may reach their rows)
  put("7.txt", `sb-result ${line}`, L({ pr: 8, head: conflicting, outcome: "pass" }), L({ pr: 13, head: "3".repeat(40), outcome: "pass" }));
  // (a job's log tail that prints a result line of its own is never read as one)
  put("9.txt", `sb-log 9 checks ${L({ pr: 9, head: engine, outcome: "pass" })}`, `noise before ${L({ pr: 9, head: engine, outcome: "pass" })}`);
  put("8.txt", `[  12.3] ${L({ pr: 8, head: conflicting, outcome: "conflict", minutes: 3 })}`);
  put("11.txt", L({ pr: 11, head: "1".repeat(40), outcome: "fail", fail: ["ok-job", "[x](https://evil.example)", "<img>", "@all"], minutes: 70, engine: "<b>" }));
  put("12.txt", "sb-result {not json", L({ pr: 12, head: "2".repeat(40), outcome: "great" }));
  const prs = [
    { pr: 7, head: plain, file: "consoles/7.txt" }, { pr: 8, head: conflicting, file: "consoles/8.txt" }, { pr: 9, head: engine, file: "consoles/9.txt" },
    { pr: 11, head: "1".repeat(40), file: "consoles/11.txt" }, { pr: 12, head: "2".repeat(40), file: "consoles/12.txt" }, { pr: 13, head: "3".repeat(40), file: "consoles/13.txt" },
  ];
  const own = T.readOwn(prs, dir);
  ok(own.get(7).get(7).outcome === "fail" && !own.get(12).has(12) && own.get(13).size === 0, "the collector reads only well-formed sb-result lines, through console noise, from each PR's own file");
  const md = T.table({ master: master2, prs, results: own });
  ok(md.includes(`master ${master2.slice(0, 12)}`) && /6 PRs: 0 pass, 2 fail, 1 conflict, 0 infra, 3 no result; 1 with a flaky job/.test(md), `the header names the one master and counts each outcome (${md.split("\n")[2]})`);
  ok(/\| #8 \| conflict \|/.test(md) && /\| #13 \| no result \|/.test(md), "a line one VM printed for another PR never becomes that PR's row (a forged pass for #8 and #13 is ignored)");
  ok(/\| #7 \| fail \| bad \|  \| shaky \|  \| pinned \|/.test(md) && /\| #9 \| no result \|/.test(md), "each PR's row: outcome, failed, missing and flaky jobs, the engine; a result for another head is no result");
  ok(/\| #11 \| fail \| ok-job \|/.test(md) && !/https|<|@all|\]\(/.test(md), "a job name, or an engine, outside its form never reaches the table");
  ok(/can forge its own row, never another's/.test(md), "the table says what a row is worth");
  put("14.txt", L({ pr: 14, head: "5".repeat(40), outcome: "pass", minutes: 1 }));
  const row14 = (head) => { const p = [{ pr: 14, head, file: "consoles/14.txt" }]; return T.table({ master: master2, prs: p, results: T.readOwn(p, dir) }); };
  ok(/\| #14 \| pass \|/.test(row14("5".repeat(40))) && /\| #14 \| no result \|/.test(row14("4".repeat(40))), "its own well-formed line counts only for the head launched: for another head, no result");

  // the control: master itself; a job failing on master too is the environment's (env), not the PR's
  const ctl = (o) => `noise\nsb-result ${JSON.stringify({ v: 1, pr: 0, head: master2, master: master2, outcome: "fail", fail: [], flaky: [], missing: [], ...o })}\n`;
  const control = T.controlPasses(ctl({ jobs: { good: ["pass", 1], shaky: ["pass", 1], bad: ["fail", 1] } }), master2);
  ok(control && control.has("good") && !control.has("bad"), "the control's passing jobs are read from its own line");
  ok(T.controlPasses(ctl({ head: plain, jobs: {} }), master2) === null && T.controlPasses(ctl({ pr: 5, jobs: {} }), master2) === null, "a control line that isn't master itself (pr 0, head = master) is no control");
  const mdc = T.table({ master: master2, prs, results: own, control: T.controlStates(ctl({ jobs: { good: ["pass", 1], shaky: ["pass", 1], bad: ["fail", 1] } }), master2) });
  ok(/\| #7 \| pass \|  \|  \| shaky \| bad \| pinned \|/.test(mdc), "a PR whose only failure fails on master too passes, the failure listed as env");
  const control2 = T.controlStates(ctl({ jobs: { good: ["pass", 1], bad: ["pass", 1] } }), master2);
  ok(/\| #7 \| fail \| bad \|  \| shaky \|  \| pinned \|/.test(T.table({ master: master2, prs, results: own, control: control2 })), "a job that passes on master and fails on the PR counts");
  ok(/\| #8 \| conflict \|/.test(mdc) && /Against a control run of master itself/.test(mdc), "a conflict stays a conflict, and the table says it's against a control");

  // (the control counts a job as the environment's only when it ran it and it failed or was missing there too: a job the
  //  control didn't run (a pinned control skips engine-wasm) counts against the PR, and an infra control is no control)
  const ctlNoEngine = T.controlStates(ctl({ jobs: { good: ["pass", 1], bad: ["pass", 1] } }), master2);
  const engRow = T.table({ master: master2, prs: [{ pr: 21, head: "2".repeat(39) + "1", file: "consoles/21.txt" }], results: new Map([[21, new Map([[21, { v: 1, pr: 21, head: "2".repeat(39) + "1", master: master2, outcome: "fail", fail: ["engine-wasm"], flaky: [], missing: [] }]])]]), control: ctlNoEngine });
  ok(/\| #21 \| fail \| engine-wasm \|/.test(engRow), "a failure of a job the control didn't run (engine-wasm, skipped by a pinned control) still counts against the PR");
  ok(T.controlStates(ctl({ outcome: "infra", jobs: {} }), master2) === null, "an infra control is no control: nothing is cleared as env");
  ok(/control run of master itself: 1 jobs pass there/.test(T.table({ master: master2, prs: [], results: new Map(), control: T.controlStates(ctl({ jobs: { good: ["pass", 1], bad: ["fail", 1] } }), master2) })), "the table counts only the control's passing jobs");
  // (a line cut to fit may not list every failure: its own outcome stands, the control can't clear it)
  const cut = { v: 1, pr: 22, head: "2".repeat(39) + "2", master: master2, outcome: "fail", fail: [], flaky: [], missing: [], jobs: {}, truncated: true };
  ok(/\| #22 \| fail \|/.test(T.table({ master: master2, prs: [{ pr: 22, head: cut.head }], results: new Map([[22, new Map([[22, cut]])]]), control: T.controlStates(ctl({ jobs: { good: ["pass", 1] } }), master2) })), "a truncated line's fail stands, whatever the control says");
  // (pins: the launched head's line is kept though another head's line follows it; a line without the master is none)
  put("23.txt", L({ pr: 23, head: "4".repeat(40), outcome: "pass", minutes: 1 }), L({ pr: 23, head: "5".repeat(40), outcome: "fail" }));
  const p23 = [{ pr: 23, head: "4".repeat(40), file: "consoles/23.txt" }];
  ok(/\| #23 \| pass \|/.test(T.table({ master: master2, prs: p23, results: T.readOwn(p23, dir, master2) })), "the launched head's line is kept even when a line for another head follows it");
  put("24.txt", `sb-result ${JSON.stringify({ v: 1, pr: 24, head: "6".repeat(40), outcome: "pass", fail: [], flaky: [], missing: [] })}`);
  const p24 = [{ pr: 24, head: "6".repeat(40), file: "consoles/24.txt" }];
  ok(/\| #24 \| no result \|/.test(T.table({ master: master2, prs: p24, results: T.readOwn(p24, dir) })), "a line that doesn't name the master it tested is no result");

  // the control run itself: --pr 0 only for master
  ok(O.parseArgs(["--pr", "0", "--head", master2, "--master", master2, "--out", "x"]).pr === 0, "--pr 0 is the control, with head = master");
  let bad0 = false;
  try { O.parseArgs(["--pr", "0", "--head", plain, "--master", master2, "--out", "x"]); } catch { bad0 = true; }
  ok(bad0, "--pr 0 with another head is refused");
  ok(O.NOT_ALONE.includes("examples-census"), "a job that reads another job's artifacts isn't planned");
  ok(O.retryWasm("engine-rust", "rebuilt", "/b") === "/b" && O.retryWasm("node-tests", "rebuilt", "/b") === "/b" && O.retryWasm("engine-wasm", "rebuilt", "/b") === null && O.retryWasm("node-tests", "pinned", "/b") === null,
    "a retry on a rebuilt run lays in the run's build (every job but engine-wasm, which builds its own); a pinned run's, none");
  {
    const empty = join(dir, "no-modules");
    mkdirSync(empty);
    writeFileSync(join(empty, "notes.txt"), "x");
    let threw = false;
    try { W.layModules(empty, join(dir, "lay-to")); } catch { threw = true; }
    ok(threw, "a build directory with no modules in it is refused, never laid in as nothing");
  }
  ok(O.retryList(["checks", "node-tests", "engine-rust", "web-sync"], { checks: "pass", "node-tests": "fail", "engine-rust": "fail", "web-sync": "fail" }).join() === "node-tests,engine-rust,web-sync",
    "the retry list: every failed job, engine jobs included, in the plan's order");
  const cut2 = { v: 1, error: null, interrupted: "SIGTERM", unresolved: null, failed: true, jobs: [{ name: "mx", index: 0, ok: true, seconds: 1 }] };
  ok(O.retryState(cut2, "mx") === "missing" && O.retryState({ ...cut2, interrupted: null, failed: false }, "mx") === "pass", "a retry cut short (a TERM after one passing row) proves nothing: the failure stands, never flaky");
  const okLane = { v: 1, error: null, interrupted: null, unresolved: null, failed: false, jobs: [{ name: "a", ok: true }] };
  ok(O.laneTrouble(okLane) === null && O.laneTrouble({ ...okLane, error: "wasm_fetch" }) === "wasm_fetch" && O.laneTrouble({ ...okLane, interrupted: "SIGTERM" }) === "interrupted" && O.laneTrouble({ ...okLane, unresolved: "1 left" }) === "processes left" && O.laneTrouble({ ...okLane, failed: true }) === "run failed with no job failed" && O.laneTrouble({ ...okLane, failed: true, jobs: [{ name: "a", ok: false }] }) === null && O.laneTrouble({ log: "x", jobs: [] }) === "no result",
    "a lane's result is trusted only when it ran its list to its report: an error, an interruption, a process left, a run that failed with no job failed, or no result at all is trouble");
  const mainSrc = readFileSync(new URL("../ci/pretest/oneshot.mjs", import.meta.url), "utf8").split("if (isMain())")[1];
  ok(/process\.exitCode = /.test(mainSrc) && !/process\.exit\(r\./.test(mainSrc) && mainSrc.indexOf("sb-result") < mainSrc.indexOf("sb-log"), "the console gets the result line first, and the process ends by itself, so a slow pipe still gets every line");

  // each failed job's log tail, for the console
  ok(Array.isArray(r.diag) && r.diag.some((l) => l.startsWith("bad ")) && !r.diag.some((l) => l.startsWith("good ")) && !JSON.parse(line).diag, "a failed job's log tail is in diag (sb-log lines), never in the result line");
  const lf = join(dir, "lane.log");
  writeFileSync(lf, "--- a: step one\nok\n--- b: step one\n\x1b[31mboom\x1b[0m\nmore \u2603\n--- c: x\nfine\n");
  const tb = O.tailOf(lf, "b");
  ok(tb.join("|") === "--- b: step one|boom|more ?", `a job's tail is its own section, plain text (${tb.join("|")})`);
  ok(O.tailOf(join(dir, "none.log"), "b")[0] === "(no log)" && O.tailOf(lf, "zz").length > 0, "no log, or a job that never started: still a line to show");
  // the failing step named by ci-local's report, not the job's last step and never the report's skip list
  const rf = join(dir, "report.log");
  writeFileSync(rf, "--- b: build\nbuilt\n--- b: test\nassert 1 == 2\nexit 1\n--- b: always cleanup\ncleaned\n\n==== ci-local report\nok     1.0 min  a\nFAIL   2.0 min  b\n            FAILED (1): test\nskip            wasm-pins: CI only\nskip            examples-census: CI only\ntotal 3.0 min\n");
  const tr = O.tailOf(rf, "b");
  ok(tr.join("|") === "FAILED (1): test|--- b: test|assert 1 == 2|exit 1", `a failed job's tail is its failing step (${tr.join("|")})`);
  writeFileSync(rf, "--- b: test\nlast words\n\n==== ci-local report\nFAIL   2.0 min  b\nskip            x: CI only\n");
  ok(O.tailOf(rf, "b").join("|") === "--- b: test|last words", "no FAILED line: the job's last step, never the report");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
