// The host's test kit: what every host suite needs, in one place (the landing plan's P0).
//   - check(): a suite's reporter. ok(cond, what, detail) prints "ok" or "FAIL" per row; done() prints the count and
//     exits 1 if any row failed. part() runs a section of a suite beside its others, in a process of its own; once()
//     makes what they share.
//   - tempHome(): a fresh HOME for one suite (never the real one), removed at exit unless KEEP=1.
//   - freePort(): a port nothing listens on, from the OS.
//   - spawnTracked(): a child process in a process group of its own, which the kit kills (by its id) at exit, even
//     after the child itself has exited, so a failed or killed suite leaves nothing running; children also get SB_EXIT_WITH_PARENT=1, the host's own "exit when my
//     parent dies".
//   - until(fn, ms): wait for a condition, polling.
// Later slices add: a host started from source in a temp HOME, the stub agents (Claude, Codex), a fake gh and a fake
// model API, and the page through web/test-port.mjs and a headless browser.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function check(name, { atOnce = 8, limitMs = 300_000 } = {}) {
  let n = 0, failed = 0, quiet = PART !== null;
  const ok = (cond, what, detail) => {
    if (quiet && cond) return true; // (outside its part, in a part's process: the suite's own process says it)
    n++;
    if (!cond) failed++;
    console.log(`${cond ? "ok  " : "FAIL"} ${what}${!cond && detail !== undefined ? `  ${JSON.stringify(detail)?.slice(0, 400)}` : ""}`);
    return !!cond;
  };
  const names = new Set(), all = [];
  let running = 0;
  const waiting = [];
  const run = (part, k) => new Promise((resolve) => {
    const file = join(shareDir(), `part-${k}.json`), t0 = Date.now(), out = [];
    // (a process group of its own, as spawnTracked's; asked to end, it ends what it started itself)
    const p = spawn(process.execPath, [process.argv[1]], { stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, SB_SUITE_PART: JSON.stringify({ part, file, shared }) } });
    if (p.pid) partGroups.add(p.pid);
    p.stdout.on("data", (d) => out.push(d)); p.stderr.on("data", (d) => out.push(d));
    let over = false;
    // (one that hangs: asked to end, so what it started ends too; then made to)
    const late = setTimeout(() => {
      try { process.kill(-p.pid, "SIGTERM"); } catch {}
      setTimeout(() => { try { process.kill(-p.pid, "SIGKILL"); } catch {} end(""); }, 3000);
    }, limitMs);
    const end = (how) => {
      if (over) return;
      over = true;
      clearTimeout(late);
      if (Date.now() - t0 >= limitMs) how = `stopped after ${limitMs / 1000} s`;
      if (p.pid) { partGroups.delete(p.pid); try { process.kill(-p.pid, "SIGKILL"); } catch {} }
      let r = null; try { r = JSON.parse(readFileSync(file, "utf8")); } catch {}
      if (r && r.part !== part) throw new Error(`"${part}" was given the result of "${r.part}"`);
      const text = Buffer.concat(out).toString();
      process.stdout.write(`---- ${part} (${((Date.now() - t0) / 1000).toFixed(1)} s)\n${text}${text && !text.endsWith("\n") ? "\n" : ""}`);
      if (r) { n += r.n; failed += r.failed; }
      // (a part that ended before its end, or did nothing, is a failure, whatever it said)
      if (!r || !r.n || (how !== 0) !== (r.failed > 0)) ok(false, `the part "${part}" didn't run to its end (${how})`);
      resolve(r?.value);
    };
    p.on("error", (e) => end(e.message));
    p.on("close", (code, signal) => end(signal ?? code));
  });
  const next = () => { while (running < atOnce && waiting.length) { running++; waiting.shift()().finally(() => { running--; next(); }); } };
  /** An independent section of a suite, in a process of its own (its own home folder, environment and limits), beside the
   *  suite's other parts. `await part(...)`: in that process, the section, to its end; in the suite's own, it's only
   *  begun: `(await part(...)).value` is a promise of what it returned (as JSON). What's outside the parts runs in every
   *  one of these processes: definitions and quick set-up only. */
  const part = async (what, fn) => {
    if (names.has(what)) throw new Error(`two parts named "${what}"`);
    names.add(what);
    if (PART === null) {
      const k = names.size, value = new Promise((resolve) => waiting.push(() => run(what, k).then(resolve)));
      all.push(value);
      next();
      return { value };
    }
    if (PART.part !== what) return { value: undefined };
    quiet = false;
    let value;
    try { value = await fn(); } catch (e) { ok(false, `${what}: threw`, e?.stack ?? String(e)); }
    writeFileSync(PART.file, JSON.stringify({ part: what, n, failed, value }));
    cleanup();
    process.exit(failed ? 1 : 0);
  };
  const done = () => {
    if (PART !== null) { console.log(`FAIL no part named "${PART.part}" was reached`); process.exit(1); }
    const say = () => {
      console.log(failed ? `${name}: ${failed} of ${n} FAILED` : `${name}: all ${n} passed`);
      cleanup();
      process.exit(failed ? 1 : 0);
    };
    if (!all.length) say();
    return Promise.all(all).then(say);
  };
  return { ok, done, part };
}

// (which part this process is, if any: not for what it starts to see)
const PART = process.env.SB_SUITE_PART ? JSON.parse(process.env.SB_SUITE_PART) : null;
delete process.env.SB_SUITE_PART;
const shared = PART?.shared ?? {}, partGroups = new Set();
let share = null;
const shareDir = () => (share ??= tempHome("sbparts-"));
/** What every part needs and takes long to make (a build): made once, by the suite's own process, before its parts;
 *  they have what `fn` returned (as JSON). */
export async function once(name, fn) {
  if (PART === null) shared[name] = await fn();
  else if (!(name in shared)) throw new Error(`"${name}" was to be made before the parts`);
  return shared[name];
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
  for (const pgid of partGroups) { try { process.kill(-pgid, "SIGTERM"); } catch {} }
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
