// ci: census order=40
// scripts/precheck.mjs runs CI's own commands: each step it marks ci: is a line of a workflow's run: script, verbatim,
// so a gate renamed or dropped in ci.yml fails here instead of passing locally while CI fails.  And
// scripts/engine-cache.mjs keys a build by its whole source (engine/, the build scripts, committed or not, and
// $RUSTFLAGS), fetches the pins only for their own source, builds once and copies from the cache after.
//   node scripts/test-precheck.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STEPS, enginePyTests, packageFor, packageMissing, workflowLines } from "./precheck.mjs";
import { SOURCE_PATHS, check, ensure, isPinnedSource, keepTargets, pruneTargets, sourceKey, targetFor } from "./engine-cache.mjs";
import { MODULES, formatPins, sourceOf } from "./wasm-modules.mjs";

let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));

// every ci: step is a whole line of some workflow (its run: script's lines, trimmed)
const lines = workflowLines();
for (const s of STEPS.filter((s) => s.ci)) ok(lines.has(s.run), `a workflow runs precheck's "${s.name}": ${s.run}`);
ok(STEPS.filter((s) => s.ci).length >= 20, "precheck runs at least 20 of CI's commands");
ok(new Set(STEPS.map((s) => s.name)).size === STEPS.length, "precheck's step names are distinct");

// a touched engine/py test runs as CI runs it: python3, with its line's arguments, and the CLI only where that is said
const runs = (f, text = "") => enginePyTests(f, text, lines).map((s) => s.run).join(" | ");
const audit = enginePyTests("engine/py/test_audit.py", "", lines);
ok(runs("engine/py/test_audit.py") === "python3 engine/py/test_audit.py" && audit[0].package && audit[0].inCI, "test_audit.py runs with python3 alone, and needs the package");
ok(runs("engine/py/test_python_floor.py") === "python3 engine/py/test_python_floor.py --wheel", "a test keeps its CI line's arguments");
ok(runs("engine/py/test_series_ops.py") === "node dist/src/cli.js engine/py/test_series_ops.py | python3 engine/py/test_series_ops.py", "one CI runs both ways runs both ways");
ok(runs("engine/py/test_matrix_checks.py") === "python3 engine/py/test_matrix_checks.py", "one whose CLI run is a step already isn't run by the CLI twice");
ok(runs("engine/py/test_new.py", "    node dist/src/cli.js engine/py/test_new.py\n").startsWith("node dist/src/cli.js engine/py/test_new.py | ") && !enginePyTests("engine/py/test_new.py", "", lines)[0].inCI, "a test no workflow runs: the CLI where its own text says so, and no claim that CI runs it");
ok(!enginePyTests("engine/py/test_chat.py", "", lines)[0].package, "a test that loads its files by path needs no package");
ok(enginePyTests("engine/py/test_sage_plot.py", "", lines)[0].package === "optional", "test_sage_plot.py runs without a package too");

// the package python3 would import: none, another tree's, one with no engine, this tree's; and one built in place
{
  const dir = mkdtempSync(join(tmpdir(), "precheck-package-"));
  try {
    const root = join(dir, "tree"), src = join(root, "engine/py/python/sagebrush"), got = join(dir, "site", "sagebrush");
    for (const d of [src, got]) mkdirSync(d, { recursive: true });
    const put = (text, ...at) => writeFileSync(join(...at), text);
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: join(dir, "site") };
    const suffix = execFileSync("python3", ["-c", "import importlib.machinery as m; print(m.EXTENSION_SUFFIXES[-1])"], { encoding: "utf8" }).trim();
    const why = () => packageMissing(root, env);
    put("", src, "__init__.py");
    put("old = 1\n", got, "__init__.py");
    ok(/not this tree's: __init__\.py differs/.test(why()), "a package with another version's file is refused");
    put("", got, "__init__.py");
    put("", got, "_native.py");
    put("", src, "_native.py");
    ok(/no compiled engine/.test(why()), "a package without its engine is refused");
    put("", got, `_native${suffix}`);
    ok(why() === null, "this tree's package with an engine is taken");
    put("", got, "old.py");
    ok(/not this tree's: old\.py differs/.test(why()), "a file the tree has deleted, still installed: refused");
    rmSync(join(got, "old.py"));
    put("", src, "new.py");
    ok(/not this tree's: new\.py differs/.test(why()), "a file the tree has added, not installed: refused");
    rmSync(join(src, "new.py"));
    for (const d of [src, got]) put("import no_such_module\n", d, "__init__.py");
    ok(why() === null, "this tree's package that breaks on import isn't skipped: its test runs and fails");
    const step = { package: true }, optional = { package: "optional" };
    rmSync(got, { recursive: true });
    put("", dir, "site", "sagebrush.py"); // (a sagebrush python3 has installed doesn't show)
    ok(why() === "python3 has no sagebrush package" && packageFor(step, root, env).why === why(), "no package: a reason, not a red test");
    ok(packageFor(optional, root, env).env === env && packageFor({ package: false }, root, env).env === env, "a test that can do without the package runs without it");
    put("", src, `_native${suffix}`);
    ok(packageFor(step, root, env).env?.PYTHONPATH.startsWith(join(root, "engine/py/python")), "an engine built in place: the source tree's package is used");
    rmSync(join(src, `_native${suffix}`));
    mkdirSync(got);
    put("old = 1\n", got, "__init__.py");
    ok(!!packageFor(optional, root, env).why, "a test that would pick up another tree's package doesn't run");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// what scripts/build-engine.mjs reads besides engine/ (the test's own list: SOURCE_PATHS must cover it)
const BUILD_SCRIPTS = ["scripts/build-engine.mjs", "scripts/build-nd.mjs", "scripts/build-raster.mjs", "scripts/build-mp.mjs", "scripts/build-skltree.mjs", "scripts/build-algos.mjs", "scripts/algos-archive.mjs", "scripts/install-engine-wasm.mjs", "scripts/build-cloud-core.mjs"];

// the engine key and the dispatch: a scratch repository with the source paths, a stub fetch and a stub build
const repo = mkdtempSync(join(tmpdir(), "engine-cache-test-"));
try {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  mkdirSync(join(repo, "engine", "web", "src"), { recursive: true });
  mkdirSync(join(repo, "scripts"));
  mkdirSync(join(repo, "wasm"));
  writeFileSync(join(repo, "engine", "web", "src", "lib.rs"), "pub fn f() {}\n");
  for (const p of BUILD_SCRIPTS) writeFileSync(join(repo, p), "// build\n");
  writeFileSync(join(repo, "README"), "a\n");
  git("add", "-A");
  git("commit", "-qm", "the source");
  // (pins that record this source: wasm/pins.json is no source path, so committing it keeps the source)
  const fakePins = Object.fromEntries(MODULES.map((n) => [n, { sha256: "c".repeat(64), bytes: 1 }]));
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(fakePins, sourceOf(repo)));
  git("add", "-A");
  git("commit", "-qm", "pins with their source");
  git("branch", "base");
  const cache = join(repo, ".cache");
  const E = { SAGEBRUSH_PINS_REF: "base", SAGEBRUSH_ENGINE_CACHE: cache, PATH: process.env.PATH };
  const F = { ...E, RUSTFLAGS: "-Cdebuginfo=2" };
  const pinned = (env = E) => isPinnedSource(repo, env);
  const calls = { fetch: 0, build: 0 };
  const stubs = {
    log: () => {},
    fetch: () => calls.fetch++,
    // (a build writes the four modules, its bytes naming the build)
    build: (root, env) => {
      calls.build++;
      calls.target = env.CARGO_TARGET_DIR;
      for (const name of MODULES) writeFileSync(join(repo, "wasm", name), `${name} build ${calls.build}\n`);
    },
  };

  const k0 = sourceKey(repo, E);
  ok(!k0.dirty && pinned(), "a tree whose engine is the pins' commit's is the pinned source");
  writeFileSync(join(repo, "README"), "b\n");
  git("commit", "-qam", "not the engine");
  ok(sourceKey(repo, E).key === k0.key && pinned(), "a change outside the engine's source keeps its key and its pins");
  ok(sourceKey(repo, F).key !== k0.key, "RUSTFLAGS is part of the key");
  ok(!pinned(F), "with RUSTFLAGS set the source is never the pins' (CI builds them without)");

  // dispatch: pinned -> fetch; RUSTFLAGS -> build once, then the cache
  ok(ensure({ root: repo, env: E, ...stubs }) === "pinned" && calls.fetch === 1 && calls.build === 0, "no flags, the pins' source: the pinned modules are fetched, nothing is built");
  ok(ensure({ root: repo, env: F, ...stubs }) === "built" && calls.fetch === 1 && calls.build === 1, "non-default RUSTFLAGS: built, not fetched");
  const c1 = check({ root: repo, env: F });
  ok(c1.ok && c1.mode === "local", "after the build, --check finds wasm/ is this tree's engine (local)");
  for (const name of MODULES) writeFileSync(join(repo, "wasm", name), "something else\n");
  ok(!check({ root: repo, env: F }).ok, "a module replaced after the build fails --check");
  ok(ensure({ root: repo, env: F, ...stubs }) === "cached" && calls.build === 1, "the same source again: copied from the cache, not rebuilt");
  ok(check({ root: repo, env: F }).ok, "the cache's copy passes --check");
  ok(readFileSync(join(repo, "wasm", MODULES[0]), "utf8") === `${MODULES[0]} build 1\n`, "the cache's copy is the build's bytes");
  writeFileSync(join(cache, sourceKey(repo, F).key, MODULES[1]), "tampered\n");
  ok(ensure({ root: repo, env: F, ...stubs }) === "built" && calls.build === 2, "a cache entry whose bytes don't match its manifest is rebuilt, never installed");
  ok(check({ root: repo, env: F }).ok, "after the rebuild, wasm/ is this tree's engine");
  ok(MODULES.every((name) => readFileSync(join(repo, "wasm", name), "utf8") === `${name} build 2\n`), "the rebuild's bytes are installed, not the corrupt entry's");
  ok(ensure({ root: repo, env: F, ...stubs }) === "cached" && calls.build === 2 && check({ root: repo, env: F }).ok, "the repaired entry is reused");

  // the source: engine edits, committed or not
  writeFileSync(join(repo, "engine", "web", "src", "lib.rs"), "pub fn f() { g() }\n");
  const k1 = sourceKey(repo, E);
  ok(k1.dirty && k1.key !== k0.key && !pinned(), "an uncommitted engine edit (a mutant) is its own key, never the pins'");
  ok(!check({ root: repo, env: F }).ok, "an engine edit after the build fails --check (wasm/ is stale)");
  writeFileSync(join(repo, "engine", "web", "src", "new.rs"), "pub fn g() {}\n");
  const k2 = sourceKey(repo, E);
  ok(k2.dirty && k2.key !== k1.key, "an untracked engine file is part of the key");
  git("add", "-A");
  git("commit", "-qm", "engine moves");
  const k3 = sourceKey(repo, E);
  ok(!k3.dirty && k3.key !== k0.key && !pinned(), "a committed engine change leaves the pins' source (a track's engine)");

  // every build script is part of the key: each edited alone, on the same tree, committed
  for (const p of BUILD_SCRIPTS) {
    const before = sourceKey(repo, E).key;
    writeFileSync(join(repo, p), `// build, ${p} changed\n`);
    const dirtyKey = sourceKey(repo, E).key;
    git("commit", "-qam", `${p} changes`);
    ok(dirtyKey !== before && sourceKey(repo, E).key !== before, `${p} is part of the key (uncommitted and committed)`);
  }
  ok(["engine", ...BUILD_SCRIPTS].every((p) => SOURCE_PATHS.includes(p)), "the source paths name engine/ and every build script");

  // each checkout builds in its own cargo target (a shared one let cargo keep another checkout's module), under the
  // cache's targets/ or $CARGO_TARGET_DIR, named by the checkout's real path
  const tgt = targetFor(repo, E);
  ok(tgt.startsWith(join(cache, "targets", "checkout-")), "a checkout's target is under the cache's targets/");
  ok(calls.target === targetFor(repo, F), "the build ran in that target");
  const alias = join(tmpdir(), `engine-cache-alias-${process.pid}`);
  symlinkSync(repo, alias);
  try {
    ok(targetFor(alias, E) === tgt, "the same checkout through a symlink: the same target");
  } finally {
    rmSync(alias, { force: true });
  }
  const other = mkdtempSync(join(tmpdir(), "engine-cache-other-"));
  try {
    ok(targetFor(other, E) !== tgt, "another checkout: another target");
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
  ok(targetFor(repo, { ...E, CARGO_TARGET_DIR: "/t" }).startsWith("/t/checkout-"), "under $CARGO_TARGET_DIR when it is set");
  ok(keepTargets({}) === 6 && keepTargets({ SAGEBRUSH_ENGINE_TARGETS: "2" }) === 2 && keepTargets({ SAGEBRUSH_ENGINE_TARGETS: "0" }) === 6 && keepTargets({ SAGEBRUSH_ENGINE_TARGETS: "x" }) === 6, "the targets kept: $SAGEBRUSH_ENGINE_TARGETS, default 6");
  // pruning: the most recently used kept; a target whose lock a build holds is kept (the remover reports it busy);
  // one gone meanwhile is no error; and a pruning failure never fails the build it follows
  const tp = join(repo, ".targets");
  const names = [...Array(7).keys()].map((i) => `checkout-${String(i).padStart(16, "0")}`);
  names.forEach((n, i) => {
    mkdirSync(join(tp, n, "deps"), { recursive: true });
    writeFileSync(join(tp, n, "deps", "x.rlib"), Buffer.alloc(1 << 20));
    const t = new Date(Date.now() - (i + 1) * 3600e3); // (names[0] the most recently used)
    utimesSync(join(tp, n), t, t);
  });
  const logs = [];
  const remove = (path) => {
    if (path.endsWith(names[5])) return "busy";
    if (path.endsWith(names[2])) rmSync(join(tp, names[3]), { recursive: true, force: true }); // (another pruner)
    rmSync(path, { recursive: true, force: true });
    return "removed";
  };
  pruneTargets(join(tp, names[6]), { SAGEBRUSH_ENGINE_TARGETS: "2" }, (m) => logs.push(m), remove);
  const left = readdirSync(tp).filter((n) => n.startsWith("checkout-")).sort();
  ok(JSON.stringify(left) === JSON.stringify([names[0], names[1], names[5], names[6]].sort()), `pruned to the 2 most recently used, the one a build holds and the one just built (${left.join(" ")})`);
  ok(logs.filter((m) => /removed the cargo target checkout-0+[24] \(1 MiB, last used /.test(m)).length === 2 && logs.some((m) => /removed the cargo target checkout-0+3 \(0 MiB/.test(m)), "each removed target is logged with its size and last use; one gone meanwhile is 0 MiB, no error");
  ok(logs.some((m) => /kept the cargo target checkout-0+5: a build holds it/.test(m)), "a target a build holds is kept, and said so");
  ok(/4 checkout targets in .*, 4 MiB$/.test(logs.at(-1)), `the total kept is logged (${logs.at(-1)})`);
  // (no lock tool: pruning stops at the first target, saying so once, and removes nothing)
  const ulogs = [];
  let calls2 = 0;
  pruneTargets(join(tp, names[6]), { SAGEBRUSH_ENGINE_TARGETS: "1" }, (m) => ulogs.push(m), () => (calls2++, "unsupported"));
  ok(calls2 === 1 && ulogs.filter((m) => /not pruned/.test(m)).length === 1 && readdirSync(tp).filter((n) => n.startsWith("checkout-")).length === 4, "no lock tool: pruning stops at once, said once, nothing removed");
  const G = { ...E, RUSTFLAGS: "-Cdebuginfo=1" }, glogs = [];
  const built = ensure({ root: repo, env: G, ...stubs, log: (m) => glogs.push(m), prune: () => { throw new Error("EACCES (injected)"); } });
  ok(built === "built" && check({ root: repo, env: G }).ok && glogs.some((m) => /pruning the cargo targets failed: EACCES/.test(m)), "a pruning failure is logged, after the build is stored and installed");
  // (another checkout's pruning removes this target right after its build: no error, the build is stored and installed)
  const H = { ...E, RUSTFLAGS: "-Cdebuginfo=0" };
  let gone = false;
  const pruned = ensure({ root: repo, env: H, ...stubs, build: (root, env) => {
    stubs.build(root, env);
    rmSync(env.CARGO_TARGET_DIR, { recursive: true, force: true });
    gone = true;
  } });
  ok(gone && pruned === "built" && check({ root: repo, env: H }).ok, "a target removed by another pruner right after the build: the build is stored and installed all the same");
  git("checkout", "-q", "--", "wasm"); // (the tree as committed again, for the branch below)

  git("checkout", "-q", "-b", "side", "base");
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(fakePins, "f".repeat(64)));
  git("commit", "-qam", "a branch moves the pins");
  ok(!pinned(), "pins that record another source are not the pinned source");
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(fakePins));
  git("commit", "-qam", "pins without their source");
  ok(!pinned(), "pins that record no source are not the pinned source");
  // an engine change, then master's pin commit recording its source (design/wasm-artifacts.md section 13)
  writeFileSync(join(repo, "engine", "web", "src", "lib.rs"), "pub fn f() { let _ = 3; }\n");
  git("commit", "-qam", "an engine change");
  ok(!pinned(), "an engine change leaves its pins pending");
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(fakePins, sourceOf(repo)));
  git("commit", "-qam", "its pin commit");
  ok(pinned(), "the pin commit that records the new source makes it the pinned source again");
} finally {
  rmSync(repo, { recursive: true, force: true });
}

if (failures) {
  console.log(`${failures} failed`);
  process.exit(1);
}
