// The host's test kit: what every host suite needs, in one place (the landing plan's P0).
//   - check(): a suite's reporter. ok(cond, what, detail) prints "ok" or "FAIL" per row; done() prints the count and
//     exits 1 if any row failed.
//   - tempHome(): a fresh HOME for one suite (never the real one), removed at exit unless KEEP=1.
//   - freePort(): a port nothing listens on, from the OS.
//   - spawnTracked(): a child process in a process group of its own, which the kit kills (by its id) at exit, even
//     after the child itself has exited, so a failed or killed suite leaves nothing running; children also get SB_EXIT_WITH_PARENT=1, the host's own "exit when my
//     parent dies".
//   - until(fn, ms): wait for a condition, polling.
// Later slices add: a host started from source in a temp HOME, the stub agents (Claude, Codex), a fake gh and a fake
// model API, and the page through web/test-port.mjs and a headless browser.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function check(name) {
  let n = 0, failed = 0;
  const ok = (cond, what, detail) => {
    n++;
    if (!cond) failed++;
    console.log(`${cond ? "ok  " : "FAIL"} ${what}${!cond && detail !== undefined ? `  ${JSON.stringify(detail)?.slice(0, 400)}` : ""}`);
    return !!cond;
  };
  const done = () => {
    console.log(failed ? `${name}: ${failed} of ${n} FAILED` : `${name}: all ${n} passed`);
    cleanup();
    process.exit(failed ? 1 : 0);
  };
  return { ok, done };
}

const homes = [];
export function tempHome(prefix = "sbhost-") {
  const d = mkdtempSync(join(tmpdir(), prefix));
  homes.push(d);
  return d;
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

// (each child leads its own process group (detached); the group is remembered apart from the child, so what a child
//  left running in it (a daemon, "sleep &") is killed at cleanup even after the child itself has exited)
const groups = new Set();
export function spawnTracked(cmd, args, opts = {}) {
  const p = spawn(cmd, args, { ...opts, detached: true, env: { ...(opts.env ?? process.env), SB_EXIT_WITH_PARENT: "1" } });
  if (p.pid) groups.add(p.pid);
  return p;
}

export async function until(fn, ms = 10_000, every = 50) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, every));
  }
}

let cleaned = false;
export function cleanup() {
  if (cleaned) return;
  cleaned = true;
  // (every group, by its id, never by a name pattern; ESRCH: that group is already gone)
  for (const pgid of groups) { try { process.kill(-pgid, "SIGKILL"); } catch {} }
  if (process.env.KEEP !== "1") for (const d of homes) rmSync(d, { recursive: true, force: true });
}
process.on("exit", cleanup);
process.on("SIGINT", () => { cleanup(); process.exit(130); });
process.on("SIGTERM", () => { cleanup(); process.exit(143); });

/** What's wrong with the commands in `text` as something to copy: each is on a line of its own, indented by two spaces,
 *  and each block of them is shell. (a link, or a log's line after a |, is indented too) [] when nothing is. */
export function badCommands(text) {
  const bad = [], blocks = [[]];
  for (const l of text.split("\n")) {
    if (/^  \S/.test(l) && !/^  (\||https?:)/.test(l)) blocks.at(-1).push(l); else if (blocks.at(-1).length) blocks.push([]);
    // (a command named in a sentence)
    if (!/^  \S/.test(l) && /(\/bin\/current|sagebrush-host) (pair|install|upgrade|uninstall|rollback)\b|\bloginctl enable|journalctl --|launchctl boot|ssh -L|rm -rf|docker exec|systemctl --user (enable|daemon-reload)(?! failed)/.test(l)) bad.push(l);
  }
  for (const b of blocks.filter((x) => x.length)) if (Bun.spawnSync(["sh", "-n", "-c", b.join("\n")]).exitCode !== 0 || b.some((l) => /\s{2,}\(|\s#\s/.test(l.trim()))) bad.push(b.join("\n"));
  return bad;
}
