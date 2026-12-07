// ci: web-sync.11 order=47
// gate.mjs: cloud-selfhost.yml builds a commit unless the release build would refuse it for one of its two ordinary
// states (pins pending; off master's first-parent line); a pin commit builds after a packaging change.
//   node --test web/cloud/portable/build/test-gate.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gate, OFF_LINE, PACKAGING } from "./gate.mjs";

// a repository of commits, each { path: text }, on one line; returns its dir
function repo(commits) {
  const dir = mkdtempSync(join(tmpdir(), "selfhost-gate-"));
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "master");
  for (const [i, files] of commits.entries()) {
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), text);
    }
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", `c${i}`);
  }
  return dir;
}
const ok = () => 99;
const current = () => "current";
const OFF = "e27cb7314b7e isn't on 5ae4733fc72e's first-parent line: not a master commit after the move";

test("the two ordinary refusals skip; every other state builds", async () => {
  const dir = repo([{ "a.txt": "1" }]);
  try {
    assert.match(OFF, OFF_LINE);
    // (off master's first-parent line: skipped, with the reason)
    const off = await gate(dir, "pull_request", { derive: () => { throw new Error(OFF); }, pinsState: current });
    assert.equal(off.build, false);
    assert.match(off.reason, /no release n: .*first-parent line/);
    // (pins pending: skipped)
    const pend = await gate(dir, "push", { derive: ok, pinsState: () => "pending" });
    assert.equal(pend.build, false);
    assert.match(pend.reason, /pins at [0-9a-f]{8} are pending/);
    // (anything else the release n or the pins can say: built, so the build fails red with its own reason)
    for (const derive of [() => { throw new Error("the clone is shallow: its first-parent count would be wrong"); }, () => { throw new Error(`${OFF} (and more)`); }]) {
      assert.equal((await gate(dir, "push", { derive, pinsState: current })).build, true);
    }
    for (const pinsState of [() => { throw new Error("no SOURCE_PATHS"); }, () => "unknown", () => undefined]) {
      assert.equal((await gate(dir, "push", { derive: ok, pinsState })).build, true, String(pinsState));
    }
    // (current pins on the line: built)
    assert.deepEqual(await gate(dir, "push", { derive: ok, pinsState: current }), { build: true, reason: "the pins are this commit's own build" });
    assert.equal((await gate(dir, "pull_request", { derive: ok, pinsState: current })).build, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a push of a pin commit builds only after a packaging change since the pin commit before it", async () => {
  const pin = (n) => ({ "wasm/pins.json": `{"n":${n}}` });
  for (const [what, between, want] of [
    ["a portable change", { "web/cloud/portable/server.ts": "x" }, true],
    ["build-release.sh", { "web/cloud/deploy/build-release.sh": "x" }, true],
    ["the workflow", { ".github/workflows/cloud-selfhost.yml": "x" }, true],
    ["an unrelated change", { "web/other.ts": "x" }, false],
  ]) {
    const dir = repo([{ "a.txt": "1" }, pin(1), between, pin(2)]);
    try {
      const r = await gate(dir, "push", { derive: ok, pinsState: current });
      assert.equal(r.build, want, `${what}: ${r.reason}`);
      // (the same commit as a pull request's head: no pin-commit rule, built)
      assert.equal((await gate(dir, "pull_request", { derive: ok, pinsState: current })).build, true, what);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // (a pin commit with none before it: built)
  const first = repo([{ "a.txt": "1" }, pin(1)]);
  try {
    assert.equal((await gate(first, "push", { derive: ok, pinsState: current })).build, true);
  } finally {
    rmSync(first, { recursive: true, force: true });
  }
});

test("the packaging paths are the workflow's push paths, less wasm/pins.json", () => {
  const wf = readFileSync(new URL("../../../../.github/workflows/cloud-selfhost.yml", import.meta.url), "utf8");
  const push = /\n  push:\n    branches: \[master\]\n(?:    #.*\n)*    paths:\n((?:      - .*\n)+)/.exec(wf);
  assert.ok(push, "the push trigger's paths");
  const paths = push[1].trim().split("\n").map((l) => l.trim().replace(/^- /, "").replace(/\/\*\*$/, ""));
  assert.deepEqual(paths.filter((p) => p !== "wasm/pins.json").sort(), [...PACKAGING].sort());
  assert.ok(paths.includes("wasm/pins.json"), "a pin commit's push reaches the gate");
});
