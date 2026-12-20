// The test kit itself (host/test/kit.mjs): a temp HOME, a free port, and children killed with their process group at
// exit, so a suite never leaves a host running.
//   bun host/test/test-kit.mjs
// ci: checks.1 order=56 runner=bun
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { check, cleanup, freePort, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("kit");
const home = tempHome();
ok(existsSync(home) && home !== homedir() && !home.startsWith(homedir() + "/"), "tempHome: a fresh folder, never the real HOME", home);
const port = await freePort();
ok(Number.isInteger(port) && port > 1024, "freePort: a port from the OS", port);

if (process.argv[2] === "--child") {
  // (the inner run: start a sleeper with a grandchild, print their PIDs, then end without cleaning up by hand)
  const p = spawnTracked("bash", ["-c", "sleep 600 & echo $!; sleep 600"], { stdio: ["ignore", "pipe", "ignore"] });
  let out = ""; p.stdout.on("data", (b) => (out += b));
  await until(() => /\d+/.test(out), 5000);
  console.log(`PIDS ${p.pid} ${out.trim()}`);
  process.exit(0);
}
const inner = spawnSync(process.execPath, [new URL(import.meta.url).pathname, "--child"], { encoding: "utf8", timeout: 20_000 });
const pids = /PIDS (\d+) (\d+)/.exec(inner.stdout)?.slice(1).map(Number) ?? [];
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
ok(pids.length === 2, "the inner run started a child and a grandchild", inner.stdout + inner.stderr);
ok(await until(() => pids.length === 2 && pids.every((p) => !alive(p)), 5000), "at the inner run's exit, both are gone (killed by PID, with their group)", pids);
ok(!existsSync(home) || (cleanup(), !existsSync(home)), "the temp HOME is removed at cleanup");
done();
