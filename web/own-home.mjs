// An empty home for a suite that starts a host: import this first, before anything that runs. The suite is run again with
// HOME a temporary folder of its own, removed after (KEEP=1 keeps it), and exits as that run does. A host looks in
// ~/.claude and ~/.codex and keeps files in ~/.sagebrush-host-private, which are otherwise those of the person running the
// suite: what they have there changes what it sees, and it leaves its files with theirs. A new process, as Bun's
// os.homedir() is what HOME was when it started.
// (A module that starts something as it is loaded imports this first too: the first process loads a suite's modules, though
// never runs the suite itself.)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";

const env = process.env, remove = (home) => { if (env.KEEP !== "1") rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); };

// (one that a suite with such a home starts keeps that home)
if (!env.SB_TEST_OWN_HOME || env.HOME !== env.SB_TEST_OWN_HOME) {
  // (in /tmp, however long $TMPDIR is: a host may keep a socket in its home, whose path has at most 103 bytes)
  const home = mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "sb-home-"));
  process.on("exit", () => remove(home));
  const run = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...env, HOME: home, SB_TEST_OWN_HOME: home, SB_TEST_OWN_HOME_FOR: String(process.pid) } });
  // (stopped: passed on, and the home removed once the other has ended, which may not have come to doing that itself)
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => run.kill(sig));
  const code = await new Promise((done) => {
    run.on("error", (e) => { console.error(`FAIL: the suite could not be run again with a home of its own: ${e.message}`); done(1); });
    run.on("exit", (n, sig) => done(n ?? 128 + (constants.signals[sig] ?? 0)));
  });
  process.exit(code);
}
// (here and not in the environment it is given, as Bun reads a .env file anew at each start)
delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
const first = Number(env.SB_TEST_OWN_HOME_FOR);
delete env.SB_TEST_OWN_HOME_FOR;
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
