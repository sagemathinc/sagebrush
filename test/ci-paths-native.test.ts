import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// scripts/ci-paths.mjs: a full-ci pull request skips engine-native (plan_skip ",engine-native,") unless it changes the
// native addon or anything the job builds from or reads; fail-safe on unknown paths (the coordinator's ruling (d), Dec 14
// 2026: full-ci pull requests' engine-native legs crowded master's GitHub-runner jobs out).
const root = join(__dirname, "..", "..");
const script = join(root, "scripts", "ci-paths.mjs");
for (const name of ["GITHUB_BASE_REF", "GITHUB_HEAD_REF", "GITHUB_REF_NAME"]) delete process.env[name];
const dir = mkdtempSync(join(tmpdir(), "ci-paths-native-"));

function classify(files: string[], labels = "full-ci", env: Record<string, string> = {}): Record<string, string> {
  const list = join(dir, "files.txt");
  writeFileSync(list, files.join("\n") + "\n");
  const r = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge", GITHUB_HEAD_REF: "lane/x", CI_PR_LABELS: labels, CI_PATHS_PINS: "current", ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
}
const skips = (o: Record<string, string>) => (o.plan_skip ?? "").includes(",engine-native,");

test("full-ci pull request: native-free paths skip engine-native", () => {
  for (const files of [["lib/_sage_matrix.py"], ["lib/numpy/__init__.py", "test/numpy-x.test.ts"], ["web/notebook/x.ts", "design/x.md"], ["examples/a/b.py", "numpy-tests/expected-pass.json"]])
    assert.ok(skips(classify(files)), JSON.stringify(files));
});

test("full-ci pull request: any native input keeps engine-native", () => {
  for (const f of ["engine/arith/src/zpoly.rs", "engine/node/test/abi.test.mjs", "scripts/native-ci.sh", "scripts/build-cli.mjs", ".github/workflows/ci.yml",
    "scripts/ci-paths.mjs", "src/runtime/ops.ts", "src/cli.js", "web/build.ts", "package.json", "pnpm-lock.yaml", "rust-toolchain.toml", ".node-version",
    "sage-tests/a.txt", "magma-tests/a.m", "matlab-tests/a.m", "conformance/run.py", "test/doctest.test.ts", "test/doctest-coverage.json", "test/native-select.test.ts", "test/local-gateway.test.ts"])
    assert.ok(!skips(classify(["lib/a.py", f])), f);
});

test("Codex round 1: the job's own execution, build and setup paths keep engine-native", () => {
  for (const f of ["app/engine/native-load.mjs", "app/engine/thread.mjs", "app/engine/serve.mjs", "app/engine/frames.mjs", "packages/sagebrush/bin/sagebrush.cjs",
    "packages/registry.json", ".github/actions/wasm-modules/action.yml", "scripts/wasm-artifact.mjs", "scripts/ci-cpus.sh", "scripts/build-id.mjs",
    "scripts/lazy-lib.mjs", "scripts/packages.mjs", "lib/sagebrush/__init__.py", "web/worker.ts", "web/build.ts"])
    for (const pins of ["current", "pending"]) assert.ok(!skips(classify(["lib/a.py", f], "full-ci", { CI_PATHS_PINS: pins })), `${f} (${pins} pins)`);
});

test("web/: the worker bundle's inputs keep engine-native, derived from web/worker.ts's imports; the rest of web/ is native-free", async () => {
  const m = await import(script);
  const inputs = [...m.workerInputs()].filter((f: string) => f.startsWith("web/"));
  assert.ok(inputs.includes("web/worker.ts") && inputs.length > 5, JSON.stringify(inputs));
  for (const f of inputs) assert.ok(!skips(classify(["lib/a.py", f])), f);
  for (const f of ["web/notebook/x.ts", "web/board/b.ts"]) {
    assert.ok(!inputs.includes(f));
    assert.ok(skips(classify(["lib/a.py", f])), f);
  }
});

test("fail-safe: an import the worker walk can't resolve throws, and the classifier then keeps engine-native", async () => {
  const m = await import(script);
  const fake = mkdtempSync(join(tmpdir(), "ci-paths-worker-"));
  mkdirSync(join(fake, "web"));
  writeFileSync(join(fake, "web", "worker.ts"), 'import { x } from "./missing";\n');
  assert.throws(() => m.workerInputs(fake), /doesn't resolve/);
  writeFileSync(join(fake, "web", "worker.ts"), 'import { x } from "../../outside";\n');
  assert.throws(() => m.workerInputs(fake), /leaves the tree/);
});

test("fail-safe: an unknown path keeps engine-native", () => {
  for (const f of ["weird/thing", "Makefile", "flake.nix"]) assert.ok(!skips(classify(["lib/a.py", f])), f);
});

test("only a full-ci pull request: no label, a train, a master push and a merge group keep engine-native's selection", () => {
  assert.ok(!skips(classify(["lib/a.py"], "")));
  assert.ok(!skips(classify(["lib/a.py"], "full-ci", { GITHUB_HEAD_REF: "batch/auto-1" })));
  assert.ok(!skips(classify(["lib/a.py"], "full-ci", { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" })));
  assert.ok(!skips(classify(["lib/a.py"], "full-ci", { GITHUB_EVENT_NAME: "merge_group", GITHUB_REF: "refs/heads/gh-readonly-queue/master/x" })));
});

test("ci.yml's engine-native honours plan_skip", () => {
  const yml = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
  const job = yml.slice(yml.indexOf("\n  engine-native:\n"), yml.indexOf("\n  engine-cpython:\n"));
  assert.match(job, /!contains\(needs\.changes\.outputs\.plan_skip, ',engine-native,'\)/);
});
