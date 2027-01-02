// An empty home for a suite that starts a host: import this first, before anything that runs. The suite is run again with
// HOME a temporary folder of its own, removed after (KEEP=1 keeps it), and exits as that run does. A host looks in
// ~/.claude and ~/.codex and keeps files in ~/.sagebrush-host-private, which are otherwise those of the person running the
// suite: what they have there changes what it sees, and it leaves its files with theirs. A new process, as Bun's
// os.homedir() is what HOME was when it started.
// (A module that starts something as it is loaded imports this first too: the first process loads a suite's modules, though
// never runs the suite itself.)
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { runFolder } from "./run-folder.mjs";

// (the first process's id, for the one it starts, which takes the file away: a suite started by that one has the same
//  environment, even what was deleted from it, as Bun gives a new process the one it started with itself)
const FIRST = ".sb-test-first-process";
const env = process.env, remove = (home) => { if (env.KEEP !== "1") rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); };

// (one that a suite with such a home starts keeps that home)
if (!env.SB_TEST_OWN_HOME || env.HOME !== env.SB_TEST_OWN_HOME) {
  // (stopped: passed on, and the home removed once the other has ended, which may not have come to doing that itself. From
  //  before there is a home: a stop until the other runs is told once it does)
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => run.kill(sig));
  // (in the run's folder; in /tmp if that one's path is long: a host may keep a socket in its home, whose path has at most
  //  103 bytes)
  runFolder();
  const home = mkdtempSync(join(process.platform === "win32" || tmpdir().length < 30 ? tmpdir() : "/tmp", "sb-home-"));
  process.on("exit", () => remove(home));
  writeFileSync(join(home, FIRST), String(process.pid));
  const run = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...env, HOME: home, SB_TEST_OWN_HOME: home } });
  const code = await new Promise((done) => {
    run.on("error", (e) => { console.error(`FAIL: the suite could not be run again with a home of its own: ${e.message}`); done(1); });
    run.on("exit", (n, sig) => done(n ?? 128 + (constants.signals[sig] ?? 0)));
  });
  process.exit(code);
}
// (here and not in the environment it is given, as Bun reads a .env file anew at each start)
delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
let first = 0;
try { const file = join(env.HOME, FIRST); first = Number(readFileSync(file, "utf8")); rmSync(file); } catch { /* taken: this is a suite started by the one that took it */ }
if (first) {
  // (the first process killed can't pass that on, or remove the home: this one looks whether it is still there, ends as it
  //  would have been ended itself, and removes the home whatever ends it)
  const home = env.HOME;
  process.on("exit", () => remove(home));
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    const end = () => {
      if (process.listenerCount(sig) > 1) return; // (the suite's own: it exits)
      remove(home);
      process.off(sig, end);
      process.kill(process.pid, sig);
    };
    process.on(sig, end);
  }
  const look = () => { if (process.ppid !== first) process.kill(process.pid, "SIGTERM"); };
  look();
  setInterval(look, 500).unref();
}
