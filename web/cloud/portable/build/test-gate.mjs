// ci: web-sync.11 order=47
// gate.mjs: cloud-selfhost.yml builds a commit unless the release build would refuse it for one of its two ordinary
// states (pins pending; off master's first-parent line); a pin commit builds after a packaging change.
//   node --test web/cloud/portable/build/test-gate.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gate, OFF_LINE, PACKAGING, runsFromApi } from "./gate.mjs";

// a repository of commits, each { path: text }, on one line; returns its dir (repoShas: and the commits' shas)
function repo(commits) {
  return repoShas(commits).dir;
}
function repoShas(commits) {
  const dir = mkdtempSync(join(tmpdir(), "selfhost-gate-")), shas = [];
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "master");
  for (const [i, files] of commits.entries()) {
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), text);
    }
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", `c${i}`);
    shas.push(git("rev-parse", "HEAD").trim());
  }
  return { dir, shas, git };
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
    assert.match(off.reason, /no release n: .*first-parent line.*rebase it onto master/);
    // (pins pending: skipped)
    const pend = await gate(dir, "push", { derive: ok, pinsState: () => "pending" });
    assert.equal(pend.build, false);
    assert.match(pend.reason, /pins at [0-9a-f]{8} are pending/);
    // (anything else the release n or the pins can say: built, so the build fails red with its own reason)
    // (Codex #5762 r1 item 4: the off-line message with any other wording, before or after it, builds)
    for (const derive of [() => { throw new Error("the clone is shallow: its first-parent count would be wrong"); }, () => { throw new Error(`${OFF} (and more)`); }, () => { throw new Error(`cannot audit release: ${OFF}`); }]) {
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

test("a push of a pin commit builds only after a packaging change since the last pin-current commit before it", async () => {
  const pin = (n) => ({ "wasm/pins.json": `{"n":${n}}` });
  const PKG = { "web/cloud/portable/server.ts": "x" };
  // (each case: the commits, which of them are pin-current (by index), and whether the last one builds)
  // (each case: the commits, which are pin-current, which this workflow ran on and passed (every push tip a push path
  // matched, a skip included), and whether the last one builds)
  for (const [what, commits, current, ranOn, want] of [
    ["a portable change", [{ "a.txt": "1" }, PKG, pin(1)], [0, 2], [0, 1], true],
    ["build-release.sh", [{ "a.txt": "1" }, { "web/cloud/deploy/build-release.sh": "x" }, pin(1)], [0, 2], [0, 1], true],
    ["the workflow", [{ "a.txt": "1" }, { ".github/workflows/cloud-selfhost.yml": "x" }, pin(1)], [0, 2], [0, 1], true],
    ["an unrelated change", [{ "a.txt": "1" }, { "web/other.ts": "x" }, pin(1)], [0, 2], [0], false],
    // (Codex #5762 r1 item 2: a stale pin (itself pending) between the packaging push and the current pin)
    ["a stale pin after the packaging push", [{ "a.txt": "1" }, PKG, pin(1), pin(2)], [0, 3], [0, 1, 2], true],
    // (a packaging change at a pin-current commit was built there: not again at the next pin)
    ["a packaging change already built", [{ "a.txt": "1" }, PKG, pin(1)], [0, 1, 2], [0, 1], false],
    ["no pin-current commit before it", [{ "a.txt": "1" }, PKG, pin(1)], [2], [0, 1], true],
    // (Codex #5762 r2: an engine-only revert makes the old pins current, but no push path matched it, so it built
    // nothing: the packaging change before it still builds at the next pin)
    ["an engine-only revert after the packaging push", [pin(0), { ...PKG, "engine/a.rs": "B" }, { "engine/a.rs": "A" }, { "engine/a.rs": "B" }, pin(1)], [0, 2, 4], [0, 1], true],
    ["an engine-only revert, the packaging unchanged", [pin(0), { "engine/a.rs": "B" }, { "engine/a.rs": "A" }, { "engine/a.rs": "B" }, pin(1)], [0, 2, 4], [0], false],
    // (Codex #5762 r2, final: a batched push (packaging v1, then engine B) runs only at its tip, where the pins are
    // pending; packaging v2, an engine-only revert, v1 and engine B again, then B's pins. The v1 commit inside the batch
    // is pin-current and touches the packaging, but no run saw it: v1 was never built, so the pin builds)
    ["a batched push hiding a pin-current packaging commit", [pin(0), { "web/cloud/portable/v": "1" }, { "engine/a.rs": "B" }, { "web/cloud/portable/v": "2" }, { "engine/a.rs": "A" }, { "web/cloud/portable/v": "1", "engine/a.rs": "B" }, pin(1)], [0, 1, 4, 6], [0, 2, 3, 5], true],
  ]) {
    const { dir, shas } = repoShas(commits);
    const cur = new Set(current.map((i) => shas[i]));
    const stateAt = (_, c) => ({ state: cur.has(c) ? "current" : "pending" });
    const runs = async () => new Set(ranOn.map((i) => shas[i]));
    try {
      const r = await gate(dir, "push", { derive: ok, pinsState: current.includes(shas.length - 1) ? () => "current" : () => "pending", stateAt, runs });
      assert.equal(r.build, want, `${what}: ${r.reason}`);
      // (the same commit as a pull request's head: no pin-commit rule, built)
      assert.equal((await gate(dir, "pull_request", { derive: ok, pinsState: () => "current", stateAt, runs })).build, true, what);
      // (the runs unreadable: no checkpoint known, so a pin commit builds)
      if (current.includes(shas.length - 1)) {
        const u = await gate(dir, "push", { derive: ok, pinsState: () => "current", stateAt, runs: async () => null });
        assert.deepEqual([u.build, u.reason], [true, "this workflow's runs can't be read, so no checkpoint is known"], what);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // (a pin commit with no parent at all: built)
  const first = repo([pin(1)]);
  try {
    assert.equal((await gate(first, "push", { derive: ok, pinsState: () => "current", stateAt: () => ({ state: "current" }) })).build, true);
  } finally {
    rmSync(first, { recursive: true, force: true });
  }
});

test("a pin commit merged with a merge commit reads by its first-parent diff (Codex #5762 r1 item 1)", async () => {
  const { dir, shas, git } = repoShas([{ "a.txt": "1" }, { "web/other.ts": "x" }]);
  try {
    git("checkout", "-q", "-b", "pins", shas[0]);
    mkdirSync(join(dir, "wasm"), { recursive: true });
    writeFileSync(join(dir, "wasm/pins.json"), '{"n":1}');
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "pin");
    git("checkout", "-q", "master");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "merge", "-q", "--no-ff", "-m", "merge pins", "pins");
    const cur = new Set([shas[0], shas[1]]);
    const r = await gate(dir, "push", { derive: ok, pinsState: () => "current", stateAt: (_, c) => ({ state: cur.has(c) ? "current" : "pending" }), runs: async () => new Set([shas[0]]) });
    assert.equal(r.build, false, r.reason);
    assert.match(r.reason, /a pin commit, and the packaging is unchanged since [0-9a-f]{8}, the last pin-current commit this workflow ran on/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runsFromApi: the successful master pushes' head_shas (a dispatch's says nothing of what it built), page by page; anything unreadable is null", async () => {
  const S = (c) => c.repeat(40);
  const pages = { 1: Array.from({ length: 100 }, (_, i) => ({ event: "push", head_sha: i ? S("a") : S("b") })), 2: [{ event: "push", head_sha: S("c") }, { event: "push", head_sha: "not-a-sha" }, { event: "workflow_dispatch", head_sha: S("d") }] };
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push([url, init.headers.authorization]);
    const page = Number(new URL(url).searchParams.get("page"));
    return { status: 200, json: async () => ({ workflow_runs: pages[page] ?? [] }) };
  };
  const got = await runsFromApi({ repo: "o/r", token: "t", fetchFn });
  assert.deepEqual([...got].sort(), [S("a"), S("b"), S("c")]);
  assert.equal(calls.length, 2, "stops at a short page");
  assert.match(calls[0][0], /^https:\/\/api\.github\.com\/repos\/o\/r\/actions\/workflows\/cloud-selfhost\.yml\/runs\?branch=master&status=success&per_page=100&page=1$/);
  assert.equal(calls[0][1], "Bearer t");
  for (const bad of [async () => ({ status: 403, json: async () => ({}) }), async () => ({ status: 200, json: async () => ({}) }), async () => { throw new Error("down"); }]) {
    assert.equal(await runsFromApi({ repo: "o/r", token: "t", fetchFn: bad }), null);
  }
  assert.equal(await runsFromApi({ repo: "o/r", token: "", fetchFn }), null);
});

test("the workflow's gate step: only a JSON object with a boolean build decides; anything else fails the job (Codex #5762 r1 item 3)", () => {
  const wf = readFileSync(new URL("../../../../.github/workflows/cloud-selfhost.yml", import.meta.url), "utf8");
  const m = /      - name: build or skip\n[\s\S]*?        run: \|\n((?:          .*\n|\n)+)/.exec(wf);
  assert.ok(m, "the gate step's script");
  const script = m[1].split("\n").map((l) => l.slice(10)).join("\n");
  for (const [what, file, stdout, want] of [
    ["a build", '{"build":true,"reason":"r"}', "", { status: 0, out: "build=yes" }],
    ["a skip", '{"build":false,"reason":"pins pending"}', "", { status: 0, out: "build=no" }],
    ["a module's line on stdout, a build in the file", '{"build":true,"reason":"r"}', "informational line", { status: 0, out: "build=yes" }],
    ["not JSON", "informational line\n{\"build\":true}", "", { status: 1, out: "" }],
    ["a string build", '{"build":"false","reason":"r"}', "", { status: 1, out: "" }],
    ["no build", '{"reason":"r"}', "", { status: 1, out: "" }],
    ["an empty file", "", "", { status: 1, out: "" }],
  ]) {
    const d = mkdtempSync(join(tmpdir(), "selfhost-step-"));
    try {
      mkdirSync(join(d, "bin"));
      writeFileSync(join(d, "answer"), file);
      writeFileSync(join(d, "bin/node"), `#!/bin/bash\necho ${JSON.stringify(stdout)}\ncp "${join(d, "answer")}" "$4"\n`, { mode: 0o755 });
      const r = spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { PATH: `${join(d, "bin")}:${process.env.PATH}`, EVENT: "push", RUNNER_TEMP: d, GITHUB_OUTPUT: join(d, "output") } });
      assert.equal(r.status === 0 ? 0 : 1, want.status, `${what}: ${r.stdout}${r.stderr}`);
      let out = "";
      try { out = readFileSync(join(d, "output"), "utf8").trim(); } catch {}
      assert.equal(out, want.out, what);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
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
