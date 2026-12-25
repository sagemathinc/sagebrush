// An empty home for a suite that starts a host: import this first, before anything that runs. The suite is run again with
// HOME a temporary folder of its own, removed after (KEEP=1 keeps it), and exits as that run does. A host looks in
// ~/.claude and ~/.codex and keeps files in ~/.sagebrush-host-private, which are otherwise those of the person running the
// suite: what they have there changes what it sees, and it leaves its files with theirs. A new process, as Bun's
// os.homedir() is what HOME was when it started.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// (one that a suite with such a home starts keeps that home)
if (!process.env.SB_TEST_OWN_HOME || process.env.HOME !== process.env.SB_TEST_OWN_HOME) {
  const home = mkdtempSync(join(tmpdir(), "sb-test-home-")), env = { ...process.env, HOME: home, SB_TEST_OWN_HOME: home };
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
  const run = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  if (run.error) console.error(`FAIL: the suite could not be run again with a home of its own: ${run.error.message}`);
  process.exit(run.status ?? 1);
} else {
  // (whoever stops the suite stops the first process, which can't pass that on while it waits: this one looks whether it
  //  is still there, and ends as it would have been ended itself)
  const parent = process.ppid;
  setInterval(() => { if (process.ppid !== parent) process.kill(process.pid, "SIGTERM"); }, 500).unref();
}
