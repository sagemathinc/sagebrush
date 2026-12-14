import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
