// ci: checks.5 order=13
// .github/actions/current-master's script on local git fixtures (no network): a shallow checkout of a pull request
// gets current master merged in with master as the first parent; a conflict fails, saying so; an empty or malformed
// sha (a fork's run, which gets no pin) fails before anything is fetched.
//   node scripts/test-current-master.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const action = readFileSync(join(root, ".github", "actions", "current-master", "action.yml"), "utf8");
// (the run: block of the action's one step, de-indented)
const run = /\n      run: \|\n((?: {8}.*\n?)+)/.exec(action)[1].split("\n").map((l) => l.slice(8)).join("\n");
let passed = 0, failures = 0;
const check = (name, ok, detail = "") => { if (ok) passed++; else { failures++; console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`); } };

const dir = mkdtempSync(join(tmpdir(), "sb-current-master-"));
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=master", ...args], { cwd, encoding: "utf8" }).trim();
try {
  const origin = join(dir, "origin");
  git(dir, "init", "-q", origin);
  writeFileSync(join(origin, "a.txt"), "one\n");
  writeFileSync(join(origin, "b.txt"), "base\n");
  git(origin, "add", "."); git(origin, "commit", "-qm", "base");
  // (the pull request branches here, then master moves on)
  git(origin, "checkout", "-qb", "pr");
  writeFileSync(join(origin, "c.txt"), "pr\n");
  git(origin, "add", "."); git(origin, "commit", "-qm", "pr");
  const head = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-qb", "conflict", "master");
  writeFileSync(join(origin, "b.txt"), "theirs\n");
  git(origin, "add", "."); git(origin, "commit", "-qm", "conflict");
  const conflictHead = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "master");
  writeFileSync(join(origin, "a.txt"), "two\n");
  writeFileSync(join(origin, "b.txt"), "ours\n");
  git(origin, "add", "."); git(origin, "commit", "-qm", "master moves");
  const master = git(origin, "rev-parse", "HEAD");
  git(origin, "config", "uploadpack.allowFilter", "true");
  git(origin, "config", "uploadpack.allowAnySHA1InWant", "true");

  // (a depth-1 checkout of the pull request's head, as actions/checkout leaves one)
  const work = (name, sha) => {
    const w = join(dir, name);
    git(dir, "clone", "-q", "--no-local", "--depth", "1", "--branch", "pr", `file://${origin}`, w);
    if (sha !== head) { git(w, "fetch", "-q", "--depth", "1", "origin", sha); git(w, "checkout", "-q", sha); }
    return w;
  };
  const act = (cwd, env) => spawnSync("bash", ["-c", run], { cwd, encoding: "utf8", env: { ...process.env, ...env } });

  const w1 = work("w1", head);
  const r1 = act(w1, { MASTER: master, HEAD_SHA: head });
  check("a clean merge succeeds", r1.status === 0, r1.stderr + r1.stdout);
  check("master is the first parent (the base, as GitHub's merge ref)", git(w1, "rev-parse", "HEAD^1") === master);
  check("the pull request is the second parent", git(w1, "rev-parse", "HEAD^2") === head);
  check("the tree has master's change and the pull request's", readFileSync(join(w1, "a.txt"), "utf8") === "two\n" && readFileSync(join(w1, "c.txt"), "utf8") === "pr\n");

  // (a pull request already based on this master: the merge is still a merge commit, master its first parent; a fast
  //  forward would make HEAD^1 the pull request's own previous commit, Codex on #3722)
  git(origin, "checkout", "-qb", "uptodate", master);
  writeFileSync(join(origin, "d.txt"), "one\n"); git(origin, "add", "."); git(origin, "commit", "-qm", "on master 1");
  writeFileSync(join(origin, "e.txt"), "two\n"); git(origin, "add", "."); git(origin, "commit", "-qm", "on master 2");
  const upHead = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "master");
  const w3 = work("w3", upHead);
  const r3 = act(w3, { MASTER: master, HEAD_SHA: upHead });
  check("a pull request already on master: still a merge commit", r3.status === 0 && git(w3, "rev-parse", "HEAD^1") === master && git(w3, "rev-parse", "HEAD^2") === upHead, r3.stderr + r3.stdout);

  const w2 = work("w2", conflictHead);
  const r2 = act(w2, { MASTER: master, HEAD_SHA: conflictHead });
  check("a conflict fails, saying so", r2.status !== 0 && /doesn't merge cleanly with current master/.test(r2.stdout + r2.stderr), r2.stdout + r2.stderr);

  for (const [what, env] of [["an empty master (a fork's run gets no pin)", { MASTER: "", HEAD_SHA: head }], ["a malformed head", { MASTER: master, HEAD_SHA: "HEAD" }]]) {
    const w = work(`w-${passed + failures}`, head);
    const before = git(w, "rev-parse", "HEAD");
    const r = act(w, env);
    check(`${what} fails before fetching`, r.status !== 0 && /no master or head sha/.test(r.stdout + r.stderr) && git(w, "rev-parse", "HEAD") === before, r.stdout + r.stderr);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`test-current-master: ${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
