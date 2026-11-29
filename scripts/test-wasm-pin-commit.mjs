// ci: checks.6 order=37
// scripts/wasm-pin-commit.mjs, master's pin commit (design/wasm-artifacts.md section 13), on a scratch repository
// whose origin is a local bare repository: it commits exactly wasm/pins.json for this run's build with this source,
// as a fast-forward of the run's commit; does nothing when the pins already are that; refuses another event, another
// checkout, another run's artifact and pins of this source with other bytes; and, when master moved, pins on master's
// head only when that head's own source is this run's (one more attempt when it moves again), else pushes nothing.
//   node scripts/test-wasm-pin-commit.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pack } from "./wasm-artifact.mjs";
import { REBASES, pinCommit } from "./wasm-pin-commit.mjs";
import { MODULES, formatPins, loadPinsSource, sha256, sourceOf } from "./wasm-modules.mjs";

let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const refused = (fn, pattern, what) => {
  try {
    fn();
    ok(false, `${what} (no error)`);
  } catch (e) {
    ok(pattern.test(e.message), `${what}${pattern.test(e.message) ? "" : `: wrong error: ${e.message}`}`);
  }
};
const dir = mkdtempSync(join(tmpdir(), "wasm-pin-commit-"));
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const gitIn = (cwd) => (...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: gitEnv }).trim();
try {
  const remote = join(dir, "origin.git"), repo = join(dir, "repo"), other = join(dir, "other");
  execFileSync("git", ["init", "-q", "--bare", "-b", "master", remote]);
  mkdirSync(join(repo, "wasm"), { recursive: true });
  mkdirSync(join(repo, "engine"));
  const git = gitIn(repo);
  git("init", "-q", "-b", "master");
  // (the repository's own identity, as the wasm-pins job sets one: pinCommit's git has no other, on a runner)
  git("config", "user.name", "pins");
  git("config", "user.email", "pins@example.invalid");
  git("remote", "add", "origin", remote);
  const old = Object.fromEntries(MODULES.map((n) => [n, { sha256: "0".repeat(64), bytes: 1 }]));
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() {}\n");
  writeFileSync(join(repo, ".gitignore"), "wasm/*.wasm\n");
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(old, "f".repeat(64)));
  git("add", "-A");
  git("commit", "-qm", "an engine change, its pins pending");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const sha = git("rev-parse", "HEAD");
  // this run's build: the modules, packed as the wasm-modules job does
  const mods = Object.fromEntries(MODULES.map((n) => [n, Buffer.from(`\0asm\x01\0\0\0 ${n} build`)]));
  const run = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master", GITHUB_SHA: sha, GITHUB_RUN_ID: "41" };
  const artifact = (env) => {
    const src = mkdtempSync(join(dir, "build-")), out = join(src, "artifact");
    mkdirSync(join(src, "wasm"));
    for (const n of MODULES) writeFileSync(join(src, "wasm", n), mods[n]);
    pack(out, { root: src, env });
    return out;
  };
  const art = artifact(run);
  const source = sourceOf(repo);

  refused(() => pinCommit(art, { root: repo, env: { ...run, GITHUB_EVENT_NAME: "pull_request" } }), /only on a push to master/, "a pull request's run: refused");
  refused(() => pinCommit(art, { root: repo, env: { ...run, GITHUB_REF: "refs/heads/track/math" } }), /only on a push to master/, "a track's push: refused");
  refused(() => pinCommit(art, { root: repo, env: { ...run, GITHUB_SHA: "e".repeat(40) } }), /isn't this run's commit/, "a checkout that isn't the run's commit: refused");
  refused(() => pinCommit(artifact({ ...run, GITHUB_RUN_ID: "40" }), { root: repo, env: run }), /not this run/, "another run's artifact: refused");
  ok(git("rev-parse", "HEAD") === sha && gitIn(remote)("rev-parse", "master") === sha, "...and none of them committed or pushed anything");

  const r = pinCommit(art, { root: repo, env: run });
  const pin = git("rev-parse", "HEAD");
  const want = Object.fromEntries(MODULES.map((n) => [n, { sha256: sha256(mods[n]), bytes: mods[n].length }]));
  ok(r.action === "pinned" && gitIn(remote)("rev-parse", "master") === pin, "pending pins: the pin commit is pushed to master");
  ok(git("rev-parse", "HEAD^") === sha && git("diff", "--name-only", "HEAD^", "HEAD") === "wasm/pins.json", "...a fast-forward of the run's commit, changing exactly wasm/pins.json");
  ok(readFileSync(join(repo, "wasm", "pins.json"), "utf8") === formatPins(want, source) && loadPinsSource(repo) === sourceOf(repo), "...whose pins are this run's build, recording this source (unchanged by the commit)");

  // the pin commit's own run: nothing to do
  const again = pinCommit(artifact({ ...run, GITHUB_SHA: pin }), { root: repo, env: { ...run, GITHUB_SHA: pin } });
  ok(again.action === "current" && git("rev-parse", "HEAD") === pin, "the pin commit's own run: already current, nothing committed");

  // pins that record this source with other bytes: never committed over
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(old, source));
  git("commit", "-qam", "pins of this source edited by hand");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const edited = git("rev-parse", "HEAD");
  refused(() => pinCommit(artifact({ ...run, GITHUB_SHA: edited }), { root: repo, env: { ...run, GITHUB_SHA: edited } }), /records this source with other bytes/, "pins of this source with other bytes: refused, not committed over");
  ok(git("rev-parse", "HEAD") === edited, "...and nothing committed");

  // ...and so are pins of this source whose sha256 differs but whose byte counts are the build's (a rebuild with other
  // bytes of the same length is never read as current)
  const sameSize = Object.fromEntries(MODULES.map((n) => [n, { sha256: "e".repeat(64), bytes: mods[n].length }]));
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(sameSize, source));
  git("commit", "-qam", "pins of this source: the build's sizes, other sha256");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const sized = git("rev-parse", "HEAD");
  refused(() => pinCommit(artifact({ ...run, GITHUB_SHA: sized }), { root: repo, env: { ...run, GITHUB_SHA: sized } }), /records this source with other bytes/, "pins of this source with the build's sizes but another sha256: refused, not read as current");
  ok(git("rev-parse", "HEAD") === sized, "...and nothing committed");

  // master moved past the run's commit
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(old, "f".repeat(64)));
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() { 2; }\n");
  git("commit", "-qam", "another engine change");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const behind = git("rev-parse", "HEAD");
  const behindSource = sourceOf(repo);
  execFileSync("git", ["clone", "-q", remote, other], { env: gitEnv });
  const g2 = gitIn(other);
  // (another commit lands on master: `files` written in the other clone, pushed as master's new head)
  const land = (files, msg) => {
    g2("fetch", "-q", "origin");
    g2("reset", "-q", "--hard", "origin/master");
    for (const [f, t] of Object.entries(files)) {
      mkdirSync(join(other, f, ".."), { recursive: true });
      writeFileSync(join(other, f), t);
    }
    g2("add", "-A");
    g2("commit", "-qm", msg);
    g2("push", "-q", "origin", "HEAD:refs/heads/master");
    return g2("rev-parse", "HEAD");
  };
  const reset = () => {
    git("checkout", "-q", "--detach", behind);
    git("reset", "-q", "--hard", behind);
  };
  const runAt = (opts = {}) => pinCommit(artifact({ ...run, GITHUB_SHA: behind }), { root: repo, env: { ...run, GITHUB_SHA: behind }, ...opts });

  // ...by a commit that changes nothing the build reads: the pin lands on master's head, as a fast-forward of it
  const readme = land({ README: "moved\n" }, "master moves on (no engine source)");
  const r1 = runAt();
  const top = gitIn(remote)("rev-parse", "master");
  ok(r1.action === "pinned" && gitIn(remote)("rev-parse", "master^") === readme && top !== readme, "master moved on, the same source: the pin is pushed on master's head");
  ok(gitIn(remote)("diff", "--name-only", "master^", "master") === "wasm/pins.json" && gitIn(remote)("show", "master:wasm/pins.json") === formatPins(want, behindSource).trimEnd(), "...changing exactly wasm/pins.json, to this build with this source");
  ok(sourceOf(remote, "master") === behindSource && sourceOf(remote, "master") !== source, "...and the head's own source is the run's (recomputed from its tree)");

  // ...by a commit that changes the engine source: nothing is pushed, the head's own run pins it
  reset();
  const eng = land({ "engine/lib.rs": "fn f() { 4; }\n" }, "master moves on (an engine change)");
  const r2 = runAt();
  ok(r2.action === "moved" && /another source/.test(r2.lines[0]) && gitIn(remote)("rev-parse", "master") === eng, "master moved on, another source: not pushed, master untouched (its own run pins it)");
  // ...a build script is a source too
  reset();
  land({ "engine/lib.rs": "fn f() { 2; }\n", "wasm/pins.json": formatPins(old, "f".repeat(64)) }, "master: back to the run's engine");
  const scr = land({ "scripts/build-engine.mjs": "// changed\n" }, "master moves on (a build script)");
  const r3 = runAt();
  ok(r3.action === "moved" && gitIn(remote)("rev-parse", "master") === scr, "master moved on, a build script changed (SOURCE_PATHS): not pushed");

  // ...and its head already carries this build's pins (another run pinned it first): nothing to commit
  reset();
  land({ "scripts/build-engine.mjs": "" }, "x");
  execFileSync("git", ["-C", other, "rm", "-q", "scripts/build-engine.mjs"], { env: gitEnv });
  g2("commit", "-qm", "master: the build script as at the run");
  g2("push", "-q", "origin", "HEAD:refs/heads/master");
  ok(sourceOf(other) === behindSource, "(fixture: master's head has the run's source again)");
  const pinnedHead = land({ "wasm/pins.json": formatPins(want, behindSource) }, "another run pinned this source first");
  const r4 = runAt();
  ok(r4.action === "current" && gitIn(remote)("rev-parse", "master") === pinnedHead, "master's head already pins this build: nothing committed or pushed");
  // ...or pins this source with other bytes: refused, never committed over
  reset();
  const badHead = land({ "wasm/pins.json": formatPins(old, behindSource) }, "master's head: this source, other bytes");
  refused(() => runAt(), /at master's head .* records this source with other bytes/, "master's head pins this source with other bytes: refused");
  ok(gitIn(remote)("rev-parse", "master") === badHead, "...and nothing pushed");

  // master moves again during each push on its head: one more attempt (REBASES in all), then it stops without a pin
  reset();
  land({ "wasm/pins.json": formatPins(old, "f".repeat(64)) }, "master: pins pending again");
  let pushes = 0;
  const racing = () => {
    pushes++;
    land({ [`notes/${pushes}`]: "moved\n" }, `master moves during push ${pushes}`);
    gitIn(repo)("push", "-q", "origin", "HEAD:refs/heads/master");
  };
  const r5 = runAt({ push: racing });
  const raced = gitIn(remote)("rev-parse", "master");
  ok(r5.action === "moved" && pushes === 1 + REBASES && /kept moving/.test(r5.lines[0]), `master moves during every push: ${1 + REBASES} pushes (the run's commit, then ${REBASES} on the head), then no pin`);
  ok(gitIn(remote)("diff", "--name-only", `${raced}^`, raced) !== "wasm/pins.json" && gitIn(remote)("show", "master:wasm/pins.json") === formatPins(old, "f".repeat(64)).trimEnd(), "...and no pin reached master");
  // ...and when it stops moving after the first, the second attempt lands
  reset();
  let once = 0;
  const r6 = runAt({ push: () => { if (once++ < 2) { land({ [`notes/r${once}`]: "x\n" }, `moves ${once}`); gitIn(repo)("push", "-q", "origin", "HEAD:refs/heads/master"); } else gitIn(repo)("push", "-q", "origin", "HEAD:refs/heads/master"); } });
  ok(r6.action === "pinned" && gitIn(remote)("diff", "--name-only", "master^", "master") === "wasm/pins.json", "master moves during the first attempt on its head, then stops: the second attempt pins");

  // a push that fails for another reason fails the job
  git("reset", "-q", "--hard", behind);
  git("fetch", "-q", "origin");
  refused(() => pinCommit(artifact({ ...run, GITHUB_SHA: behind }), { root: repo, env: { ...run, GITHUB_SHA: behind }, push: () => { throw Object.assign(new Error("x"), { stderr: "remote: denied by a rule" }); }, git: (a) => (a[0] === "ls-remote" ? `${behind}\trefs/heads/master` : gitIn(repo)(...a)) }), /the push failed: remote: denied by a rule/, "a push refused for another reason (master not moved): the job fails");
  // a change besides wasm/pins.json is never committed
  git("reset", "-q", "--hard", behind);
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() { 3; }\n");
  refused(() => pinCommit(artifact({ ...run, GITHUB_SHA: behind }), { root: repo, env: { ...run, GITHUB_SHA: behind } }), /uncommitted changes/, "a checkout with another change: refused before writing");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
