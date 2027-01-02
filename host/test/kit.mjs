// The host's test kit: what every host suite needs, in one place (the landing plan's P0).
//   - check(): a suite's reporter. ok(cond, what, detail) prints "ok" or "FAIL" per row; done() prints the count and
//     exits 1 if any row failed. part() runs a section of a suite beside its others, in a process of its own; once()
//     makes what they share.
//   - tempHome(): a fresh HOME for one suite (never the real one), removed at exit unless KEEP=1.
//     (in the run's own folder: web/run-folder.mjs)
//   - freePort(): a port nothing listens on, from the OS.
//   - spawnTracked(): a child process in a process group of its own, which the kit kills (by its id) at exit, even
//     after the child itself has exited, so a failed or killed suite leaves nothing running; children also get SB_EXIT_WITH_PARENT=1, the host's own "exit when my
//     parent dies".
//     What a part starts, and its folders, are also noted for the suite's own process, which ends and removes them if the
//     part can't (it hangs, or is killed).
//   - until(fn, ms): wait for a condition, polling.
// Later slices add: a host started from source in a temp HOME, the stub agents (Claude, Codex), a fake gh and a fake
// model API, and the page through web/test-port.mjs and a headless browser.
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runFolder } from "../../web/run-folder.mjs";

// (a suite run in a terminal or by an agent of a host has what that host's service and starter set for it: a host of the
//  suite's own would take itself for theirs, and restart or update as they do)
delete process.env.SB_HOST_SERVICE;
delete process.env.SB_HOST_STARTER;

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
  let running = 0, inside = false;
  const waiting = [];
  const run = (part, k) => new Promise((resolve) => {
    const file = join(shareDir(), `part-${k}.json`), notes = join(shareDir(), `part-${k}.notes`), mark = randomUUID(), t0 = Date.now(), out = [];
    // (a process group of its own, as spawnTracked's; asked to end, it ends what it started itself)
    const p = spawn(process.execPath, [process.argv[1]], { stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, [MARK]: mark, SB_SUITE_PART: JSON.stringify({ part, file, notes, shared }) } });
    const me = { group: [p.pid, processes(p.pid).get(p.pid)?.start], notes, mark, seen: new Map() };
    if (p.pid) live.add(me);
    p.stdout.on("data", (d) => out.push(d)); p.stderr.on("data", (d) => out.push(d));
    let over = false, late = false;
    // (one that hangs: asked to end, with all it started; then made to)
    let timer = setTimeout(() => {
      late = true;
      signal([me], "SIGTERM");
      timer = setTimeout(() => end(""), GRACE_MS);
    }, limitMs);
    const end = (how) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (late) how = `stopped after ${limitMs / 1000} s`;
      const kept = p.pid ? endParts([me]) : [];
      // (its own result only: another part's isn't one)
      let r = null; try { r = JSON.parse(readFileSync(file, "utf8")); } catch {}
      if (r?.part !== part) r = null;
      const text = Buffer.concat(out).toString();
      process.stdout.write(`---- ${part} (${((Date.now() - t0) / 1000).toFixed(1)} s)\n${text}${text && !text.endsWith("\n") ? "\n" : ""}`);
      if (r) { n += r.n; failed += r.failed; }
      if (kept.length) ok(false, `the part "${part}": a folder of its own can't be removed`, kept);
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
   *  one of these processes: definitions and quick set-up only. A part has no parts of its own. */
  const part = async (what, fn) => {
    // (said as a row too: the error may be caught, or waited for by nobody)
    if (inside) { ok(false, `a part inside a part: "${what}"`); throw new Error(`"${what}" is a part inside the part "${PART.part}"`); }
    if (names.has(what)) throw new Error(`two parts named "${what}"`);
    names.add(what);
    if (PART === null) {
      const k = names.size, value = new Promise((resolve) => waiting.push(() => run(what, k).then(resolve)));
      all.push(value);
      next();
      return { value };
    }
    if (PART.part !== what) return { value: undefined };
    quiet = false; inside = true;
    // (an error nobody waits for, in a timer or a promise: Bun says it and goes on)
    for (const kind of ["uncaughtException", "unhandledRejection"]) process.on(kind, (e) => ok(false, `${what}: an error nobody waited for`, e?.stack ?? String(e)));
    let value;
    try { value = await fn(); await new Promise((r) => setTimeout(r, 0)); } catch (e) { ok(false, `${what}: threw`, e?.stack ?? String(e)); }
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
const shared = PART?.shared ?? {};
let share = null;
const shareDir = () => (share ??= tempHome("sbparts-"));
/** What every part needs and takes long to make (a build): made once, by the suite's own process, before its parts;
 *  they have what `fn` returned (as JSON). */
export async function once(name, fn) {
  if (PART === null) shared[name] = await fn();
  else if (!(name in shared)) throw new Error(`"${name}" was to be made before the parts`);
  return shared[name];
}

// (what a part starts and its folders, a line each, for the suite's own process: see left())
const note = (x) => { if (PART) appendFileSync(PART.notes, JSON.stringify(x) + "\n"); };
const homes = [];
export function tempHome(prefix = "sbhost-") {
  const d = mkdtempSync(join(tmpdir(), prefix));
  homes.push(d);
  note({ home: d });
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
  const p = spawn(cmd, args, { ...opts, detached: true, env: { ...(opts.env ?? process.env), SB_EXIT_WITH_PARENT: "1", ...(PART ? { [MARK]: process.env[MARK] } : {}) } });
  if (p.pid) { groups.add(p.pid); if (PART) note({ group: [p.pid, processes(p.pid).get(p.pid)?.start] }); }
  return p;
}

// ---- what a part leaves when it can't clean up itself. Its processes are found by the groups noted, by their parents,
//      and by the mark in their environment; each is signalled by its own number, and only if it's surely the part's: a
//      number is used again once its process has gone, so a process is told by its number and its start.
const MARK = "SB_SUITE_PART_MARK", GRACE_MS = 3000;
const live = new Set();
/** The processes there are, or only `one`: its parent, its group, its start, and whether it has ended (and waits to be
 *  noticed). Linux: from /proc, the start in clock ticks since boot; elsewhere (macOS): ps's, to the second. */
function processes(one) {
  const all = new Map();
  if (process.platform === "linux") {
    for (const d of one ? [one] : readdirSync("/proc")) {
      if (!/^\d+$/.test(d)) continue;
      try { const s = readFileSync(`/proc/${d}/stat`, "utf8"), f = s.slice(s.lastIndexOf(")") + 2).split(" "); all.set(Number(d), { ended: f[0] === "Z", parent: Number(f[1]), group: Number(f[2]), start: f[19] }); } catch {}
    }
    return all;
  }
  const r = spawnSync("ps", [...(one ? ["-p", String(one)] : ["-ax"]), "-o", "pid=,ppid=,pgid=,stat=,lstart="], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
  for (const l of (r.stdout ?? "").split("\n")) { const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*?)\s*$/.exec(l); if (m) all.set(Number(m[1]), { ended: m[4].startsWith("Z"), parent: Number(m[2]), group: Number(m[3]), start: m[5] }); }
  return all;
}
const noted = (p) => { let t = ""; try { t = readFileSync(p.notes, "utf8"); } catch {} return t.split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); };
/** The part's processes still running, of `now`'s. */
function left(p, now) {
  const mine = new Set(), same = ([pid, start]) => !!start && now.get(pid)?.start === start;
  // (a group whose first process is still that one, if only as ended, is the part's, all of it)
  const own = new Set([p.group, ...noted(p).map((x) => x.group)].filter((g) => g && same(g)).map(([pid]) => pid));
  for (const [pid, x] of now) {
    if (own.has(x.group) || (p.seen.has(pid) && same([pid, p.seen.get(pid)]))) mine.add(pid);
    // (one whose group's first process has gone, or left the group; macOS doesn't show it: there, such a one is left alone)
    else if (process.platform === "linux") try { if (readFileSync(`/proc/${pid}/environ`, "utf8").includes(`${MARK}=${p.mark}\0`)) mine.add(pid); } catch {}
  }
  for (let n = -1; n !== mine.size;) { n = mine.size; for (const [pid, x] of now) if (mine.has(x.parent)) mine.add(pid); }
  // (kept: once its parent has gone it's known by nothing else)
  for (const pid of mine) p.seen.set(pid, now.get(pid).start);
  return [...mine].filter((pid) => !now.get(pid).ended);
}
const signal = (parts, sig) => { const now = processes(), pids = parts.flatMap((p) => left(p, now)); if (sig) for (const pid of pids) { try { process.kill(pid, sig); } catch {} } return pids.length; };
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Nothing of these parts runs on, and their folders are gone (but those it returns). */
function endParts(parts) {
  for (const end = Date.now() + GRACE_MS; signal(parts, "SIGKILL") && Date.now() < end;) pause(10);
  for (const p of parts) live.delete(p);
  return process.env.KEEP === "1" ? [] : parts.flatMap(noted).flatMap((x) => (x.home && !remove(x.home) ? [x.home] : []));
}
// (one a test had made read-only as it was stopped, too)
function remove(d) {
  for (const again of [true, false]) {
    try { rmSync(d, { recursive: true, force: true }); return true; }
    catch (e) { if (again) spawnSync("chmod", ["-R", "u+rwx", d]); else console.log(`(not removed: ${d}: ${e.message})`); }
  }
  return false;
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
  // (parts still running: asked to end, then made to; waited for here, as the process ends after this)
  if (live.size) {
    signal([...live], "SIGTERM");
    for (const end = Date.now() + GRACE_MS; Date.now() < end && signal([...live]);) pause(50);
    endParts([...live]);
  }
  if (process.env.KEEP !== "1") for (const d of homes) remove(d);
}
process.on("exit", cleanup);
// (the run's own folder goes after what the kit itself ends and removes)
runFolder();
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
