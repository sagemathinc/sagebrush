// An empty home for a suite that starts a host: import this first, before anything that runs. The suite is run again with
// HOME a temporary folder of its own, removed after (KEEP=1 keeps it), and exits as that run does. A host looks in
// ~/.claude and ~/.codex and keeps files in ~/.sagebrush-host-private, which are otherwise those of the person running the
// suite: what they have there changes what it sees, and it leaves its files with theirs. A new process, as Bun's
// os.homedir() is what HOME was when it started.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const env = process.env, remove = (home) => { if (env.KEEP !== "1") rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); };

// (one that a suite with such a home starts keeps that home)
if (!env.SB_TEST_OWN_HOME || env.HOME !== env.SB_TEST_OWN_HOME) {
  // (in /tmp, however long $TMPDIR is: a host may keep a socket in its home, whose path has at most 103 bytes)
  const home = mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "sb-home-"));
  const run = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...env, HOME: home, SB_TEST_OWN_HOME: home, SB_TEST_OWN_HOME_FOR: String(process.pid) } });
  remove(home);
  if (run.error) console.error(`FAIL: the suite could not be run again with a home of its own: ${run.error.message}`);
  process.exit(run.status ?? 1);
}
// (here and not in the environment it is given, as Bun reads a .env file anew at each start)
delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
const first = Number(env.SB_TEST_OWN_HOME_FOR);
delete env.SB_TEST_OWN_HOME_FOR;
if (first) {
  // (whoever stops the suite stops the first process, which can't pass that on, or remove the home, while it waits: this
  //  one looks whether it is still there, ends as it would have been ended itself, and removes the home whatever ends it)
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
