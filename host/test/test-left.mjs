// A host that was killed outright, and one that can't tell just now: what its agents' programs left running is ended
// (host/src/agents/left.ts), Claude Code's conversation goes on, and a sign-in check that got no answer isn't a no.
// (State files that can't be read: test-state-file.mjs; a relay that can't check: test-relay.mjs.)
//   bun host/test/test-left.mjs
// ci: checks.1 order=91 runner=bun
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ClaudeDriver } from "../src/agents/claude.ts";
import { runningPrograms } from "../src/agents/left.ts";
import { copyRecord } from "../src/agents/turn.ts";
import { startedAt } from "../src/kernels/started.ts";
import { openTools } from "../src/agents/openmodel/tools.ts";
import { Checker } from "../src/checks/checks.ts";
import { adminCall } from "../src/release/ask.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("left");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STUBS = new URL("./stubs/", import.meta.url).pathname, linux = process.platform === "linux";
const script = (name, text) => { const f = join(home, name); writeFileSync(f, `#!/bin/sh\n${text}\n`); chmodSync(f, 0o755); return f; };
const alive = (p) => startedAt(p) !== null;
// (on a Mac it once never ended, and nothing said where: after four minutes it's said what runs and where this test is, and
//  it's over, and red also if it ends by itself meanwhile. In a process of its own, for this one may be what's stuck; it
//  goes within two seconds of this one, and ends it only while the number is its own. Nothing it asks can hold it up)
if (!linux) {
  const me = process.pid, t0 = performance.now(), w = spawn("sh", ["-c", `for_() { perl -e 'alarm shift; exec @ARGV' "$@"; }; at() { for_ 10 ps -o lstart= -p ${me}; }; was=$(at)
mine() { kill -0 ${me} 2>/dev/null || return 1; now=$(at); [ -z "$was" ] || [ -z "$now" ] || [ "$now" = "$was" ]; }
i=0; while [ $i -lt 120 ]; do sleep 2; kill -0 ${me} 2>/dev/null || exit; i=$((i + 1)); done; mine || exit
echo "FAIL left: not over after four minutes. Where it is:"; for_ 60 sample ${me} 2 2>&1 | head -n 120
echo "What runs:"; for_ 10 ps -ax -o pid=,ppid=,pgid=,stat=,etime=,command= | cut -c1-160 | tail -n 60; mine && kill -9 ${me}`], { stdio: ["ignore", "inherit", "inherit"], detached: true });
  w.unref(); process.on("exit", () => { try { process.kill(-w.pid, "SIGKILL"); } catch {} if (performance.now() - t0 > 240_000) { console.log("FAIL left: it took over four minutes"); process.exitCode = 1; } });
}

// ================= what a killed host left running
{
  const dir = join(home, "programs"), me = runningPrograms(dir);
  const start = (cmd) => spawn("sh", ["-c", cmd], { stdio: "ignore", detached: true });
  const under = (pid) => (linux ? spawnSync("ps", ["-o", "pid=", "--ppid", String(pid)], { encoding: "utf8" }).stdout.trim().split(/\s+/).filter(Boolean).map(Number) : []);
  const lists = () => readdirSync(dir).filter((n) => n.endsWith(".json")), kept = (n = lists()[0]) => JSON.parse(readFileSync(join(dir, n), "utf8"));
  const gone = { pid: process.ppid, started: "before" };
  /** (the lists as another host, now gone, wrote them) */
  const of = (x) => { for (const n of lists()) writeFileSync(join(dir, n), JSON.stringify({ ...kept(n), ...x })); };
  const fresh = (d = dir) => runningPrograms(d).endLeft();
  // (not this process's own: a host never ends what it has started itself)
  // (in a group of its own, so whatever becomes of it reaches nothing beside this test)
  const from = spawn("sh", ["-c", `sh -c "sleep 60 & sleep 60" >/dev/null 2>&1 </dev/null & echo $!`], { stdio: ["ignore", "pipe", "inherit"], detached: true });
  const a = { pid: Number(await new Promise((r) => { let t = ""; from.stdout.on("data", (d) => { t += d; }); from.stdout.on("end", () => r(t)); })) }, b = start("sleep 60"); await sleep(200);
  me.onProcess(a.pid, true); me.onProcess(b.pid, true); me.onProcess(b.pid, false);
  fresh(); ok(alive(a.pid) && lists().length === 1, "a host still running on this folder keeps its own");
  // (a second host on the folder: its start and end leave the first one's list as it is)
  const second = runningPrograms(dir); second.onProcess(b.pid, true); second.onProcess(b.pid, false);
  ok(lists().length === 1 && kept().runs.some((r) => r.pid === a.pid), "another host on the folder writes its own list, never over this one's");
  const first = kept().runs[0];
  of({ by: gone, runs: [{ ...first, started: "another start" }] }); fresh();
  ok(alive(a.pid) && !lists().length, "a process that was given the same id since isn't ended");
  const kids = under(a.pid), name = join(dir, "999-00000001.json");
  // (a list that can't be read)
  mkdirSync(name); fresh(); ok(alive(a.pid) && existsSync(name), "a list that can't be read is kept for the next start"); rmdirSync(name);
  // (a host that has ended, and whose parent hasn't taken note)
  const z = linux ? start("sleep 0.1 & exec sleep 60") : null; await sleep(300);
  const by = z ? { pid: under(z.pid)[0], started: "" } : gone;
  if (z) { const s = readFileSync(`/proc/${by.pid}/stat`, "utf8"); by.started = `${readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()} ${s.slice(s.lastIndexOf(")") + 2).split(" ")[19]}`; ok(/\) Z /.test(s), "(it's still listed by the system)"); }
  // (a host whose start isn't known, one that runs: they're its own)
  writeFileSync(name, JSON.stringify({ by: { pid: process.pid, started: "" }, runs: [first] })); fresh();
  ok(alive(a.pid) && existsSync(name), "a list that doesn't say when its host started, while that host runs: kept, and nothing is ended");
  const were = kids.every(alive);
  writeFileSync(name, JSON.stringify({ by, runs: [first] })); fresh();
  ok(were && await until(() => !alive(a.pid) && !kids.some(alive), 3000) && (!linux || kids.length > 0) && !existsSync(name), "what a host that's gone left running is ended, with what it had started", kids);
  ok(alive(b.pid), "…and one that was over for the host isn't");
  // (what's under an agent is still in the list when another program starts or ends before the next look)
  if (linux) {
    const at = join(home, "programs-both"), two = runningPrograms(at), c = start("sleep 60 & sleep 60"); await sleep(200);
    const list = () => { try { return JSON.parse(readFileSync(join(at, readdirSync(at).find((n) => n.endsWith(".json"))), "utf8")).runs.map((r) => r.pid); } catch { return []; } }, kids = under(c.pid);
    two.onProcess(c.pid, true);
    const seen = kids.length === 2 && await until(() => kids.every((k) => list().includes(k)), 5000);
    two.onProcess(b.pid, true); const on = list(); two.onProcess(b.pid, false); const off = list();
    ok(seen && on.includes(b.pid) && !off.includes(b.pid) && [on, off].every((l) => kids.every((k) => l.includes(k))), "another program started, or ended: what the first one runs stays in the list", { kids, on, off });
    two.onProcess(c.pid, false); try { process.kill(-c.pid, "SIGKILL"); } catch {}
  }
  for (const p of [b, z]) try { process.kill(-p.pid, "SIGKILL"); } catch {}
}
// ================= somebody else's program in the same process group as what was left (macOS: in a service's group the system
// sends a hangup to all of it if one ends while what's under it is held: not every time, so it's tried many times)
if (!linux) {
  const dir = join(home, "shared"), n = 40; mkdirSync(dir); let left = 0, gone = 0, tried = 0;
  for (let i = 0; i < n; i++) {
    const job = `sagebrush.test-left.${process.pid}.${i}`, f = join(dir, `${i}`), at = `${f}-lists`; mkdirSync(at);
    writeFileSync(`${f}.sh`, `sh -c "sh -c 'sleep 60 & sleep 60' & echo \\$! > ${f}.new"\n{ echo $$; sleep 60 & echo $!; } >> ${f}.new; mv ${f}.new ${f}; wait; sleep 60\n`);
    try {
      spawnSync("launchctl", ["submit", "-l", job, "--", "/bin/sh", `${f}.sh`], { stdio: "ignore" });
      if (!(await until(() => existsSync(f), 10_000))) continue;
      const [it, ...others] = readFileSync(f, "utf8").trim().split("\n").map(Number); await sleep(50);
      writeFileSync(join(at, "999-00000003.json"), JSON.stringify({ by: { pid: process.ppid, started: "before" }, runs: [{ pid: it, started: startedAt(it) }] }));
      if (![it, ...others].every(alive)) continue;
      tried++; runningPrograms(at).endLeft(); await sleep(50);
      if (alive(it)) left++; if (!others.every(alive)) gone++;
    } finally { spawnSync("launchctl", ["remove", job], { stdio: "ignore" }); }
  }
  ok(tried === n && !left && !gone, "what was left is ended, and somebody else's program in its process group goes on", { tried, left, gone });
}
// ================= Stop, on a computer where the list of processes can't always be read (here: no more files can be opened)
if (linux) {
  const code = join(home, "full.mjs"), left = JSON.stringify(new URL("../src/agents/left.ts", import.meta.url).pathname);
  writeFileSync(code, `import { spawn } from "node:child_process"; import { closeSync, openSync, readFileSync } from "node:fs"; import { commandsNow, holdCommands, programNow } from ${left};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), open = [], fill = () => { try { for (;;) open.push(openSync("/dev/null", "r")); } catch {} }, free = () => { for (const f of open.splice(0)) closeSync(f); };
    const state = (p) => { try { const s = readFileSync("/proc/" + p + "/stat", "utf8"); return s.slice(s.lastIndexOf(")") + 2)[0]; } catch { return "gone"; } };
    // (a program with one command, in a session of its own)
    const program = spawn("sh", ["-c", "setsid sleep 60 & echo $!; wait"], { stdio: ["ignore", "pipe", "inherit"] }), command = Number(await new Promise((r) => program.stdout.once("data", (b) => r(String(b))))); await wait(200);
    try {
      const before = commandsNow(program.pid); fill(); const full = commandsNow(program.pid), n = open.length; free();
      holdCommands(program.pid, full)(); await wait(100);
      const early = state(command), kill = process.kill.bind(process);
      // (the list can be read once more, till the command is held)
      process.kill = (p, s) => { const r = kill(p, s); if (s === "SIGSTOP") fill(); return r; };
      const end = holdCommands(program.pid, new Map()); end(); free(); process.kill = kill; await wait(100);
      const late = state(command);
      // (nothing could be read as Stop was pressed; it can by the end)
      const other = spawn("sh", ["-c", "setsid sleep 60 & echo $!; wait"], { stdio: ["ignore", "pipe", "inherit"] }), its = Number(await new Promise((r) => other.stdout.once("data", (b) => r(String(b))))); await wait(200);
      const begun = programNow(other.pid); fill(); const then = holdCommands(other.pid, begun); free(); then(); await wait(100);
      const after = state(its); for (const p of [its, other.pid]) try { process.kill(p, "SIGKILL"); } catch {}
      console.log(JSON.stringify({ knew: before?.has(command), n, full, early, late, after }));
    } finally { free(); for (const p of [command, program.pid]) if (p > 1) try { process.kill(p, "SIGKILL"); } catch {} }`);
  const r = spawnSync("sh", ["-c", `ulimit -n 200; exec "$0" "$1"`, process.execPath, code], { encoding: "utf8", timeout: 30_000 });
  let x = {}; try { x = JSON.parse(r.stdout); } catch {}
  ok(x.knew && x.n > 0 && x.full === null && x.early === "S", "what ran as a turn began couldn't be read: it isn't taken for nothing, and its Stop ends no command", x.early ? x : r.stderr);
  ok(["gone", "Z"].includes(x.late), "the list can't be read again after a command was held: it's ended all the same, never left standing", x.late);
  ok(["gone", "Z"].includes(x.after), "nothing could be read as Stop was pressed: its command is ended once it can be", x.after);
}
// (…and where it doesn't tell about one process, as the next turn begins)
if (linux) {
  const at = join(home, "untold"), src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"); for (const d of ["agents", "kernels"]) mkdirSync(join(at, d), { recursive: true });
  writeFileSync(join(at, "agents/left.ts"), src("agents/left.ts"));
  writeFileSync(join(at, "kernels/fs.mjs"), `import * as fs from "node:fs"; export const readFileSync = (f, ...a) => { if (f === "/proc/" + globalThis.untold + "/stat") throw Object.assign(new Error("not permitted"), { code: "EACCES" }); if (globalThis.full) throw Object.assign(new Error("too many open files"), { code: "EMFILE" });
    const s = fs.readFileSync(f, ...a); if (f !== "/proc/" + globalThis.later + "/stat") return s; const at = s.lastIndexOf(")") + 2, l = s.slice(at).split(" "); l[19] = String(Number(l[19]) + 30); return s.slice(0, at) + l.join(" "); };`);
  writeFileSync(join(at, "kernels/started.ts"), src("kernels/started.ts").replace('from "node:fs"', 'from "./fs.mjs"'));
  const { commandsNow, holdCommands, programNow } = await import(join(at, "agents/left.ts"));
  const two = "setsid sleep 60 & echo $!; read x; setsid sleep 60 & echo $!; wait", from = (cmd) => spawn("sh", ["-c", cmd], { stdio: ["pipe", "pipe", "inherit"] }), said = async (c) => { while (!/\n/.test((c.text ??= ""))) c.text += await new Promise((r) => c.stdout.once("data", (b) => r(String(b)))); const n = Number(c.text.slice(0, c.text.indexOf("\n"))); c.text = c.text.slice(c.text.indexOf("\n") + 1); return n; };
  const c = from(two), line = () => said(c);
  const first = await line(); await sleep(200);
  globalThis.untold = first; const before = commandsNow(c.pid); globalThis.untold = 0;
  c.stdin.write("\n"); const second = await line(); await sleep(200);
  holdCommands(c.pid, before)(); await sleep(100);
  const on = (p) => { try { return !/\) Z/.test(readFileSync(`/proc/${p}/stat`, "utf8")); } catch { return false; } };
  ok(first > 1 && second > 1 && on(first) && !on(second), "one command couldn't be told about as the turn began: it goes on, and the turn's own is ended", { first: on(first), second: on(second), before: [...before ?? []] });
  for (const p of [first, second, c.pid]) if (p > 1) try { process.kill(p, "SIGKILL"); } catch {}
  // (a helper of the program's, in no session of its own, that isn't told about as the turn begins)
  const h = from(`exec 3<&0; sh -c 'echo $$; ${two}' <&3 & wait`), helper = await said(h), was = await said(h); await sleep(200);
  globalThis.untold = helper; const then = commandsNow(h.pid); globalThis.untold = 0;
  h.stdin.write("\n"); const its = await said(h); await sleep(200);
  holdCommands(h.pid, then)(); await sleep(100);
  ok([helper, was, its].every((p) => p > 1) && on(helper) && on(was) && !on(its), "a helper couldn't be told about as the turn began: what it starts for this turn is ended, and it goes on, with what it had started before", { helper: on(helper), was: on(was), its: on(its) });
  for (const p of [was, its, helper, h.pid]) if (p > 1) try { process.kill(p, "SIGKILL"); } catch {}
  // (nothing can be read as Stop is pressed; then the program is gone, and another has its number)
  const g = from("setsid sleep 60 & echo $!; wait"), began = programNow(g.pid), theirs = await said(g); await sleep(200);
  globalThis.full = true; const end = holdCommands(g.pid, began); globalThis.full = false; globalThis.later = g.pid; end(); await sleep(100); globalThis.later = 0;
  const state = (p) => { try { return readFileSync(`/proc/${p}/stat`, "utf8").split(") ")[1][0]; } catch { return "gone"; } };
  ok(theirs > 1 && state(theirs) === "S", "another program was given the number of the one that was stopped: what it runs is never touched", state(theirs));
  holdCommands(g.pid, began)(); await sleep(100); ok(!on(theirs), "…and the stopped one's own command is ended");
  for (const p of [theirs, g.pid]) if (p > 1) try { process.kill(p, "SIGKILL"); } catch {}
}
{
  // (the host's own start, by a command of an agent that was left: it ends that agent, not itself)
  const dir = join(home, "programs-own"), said = join(home, "own"); mkdirSync(dir);
  const code = script("own.mjs", "").replace(/\.mjs$/, "-code.mjs");
  writeFileSync(code, `import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs"; import { runningPrograms } from ${JSON.stringify(new URL("../src/agents/left.ts", import.meta.url).pathname)}; import { startedAt } from ${JSON.stringify(new URL("../src/kernels/started.ts", import.meta.url).pathname)};
const mine = spawn("sleep", ["60"]); writeFileSync(${JSON.stringify(join(dir, "999-00000002.json"))}, JSON.stringify({ by: { pid: 999, started: "before" }, runs: [{ pid: process.ppid, started: startedAt(process.ppid) }] }));
runningPrograms(${JSON.stringify(dir)}).endLeft(); setTimeout(() => { writeFileSync(${JSON.stringify(said)}, mine.exitCode === null && mine.signalCode === null ? "both here" : "its own ended"); mine.kill(); }, 300);`);
  const p = spawn("sh", ["-c", `"$0" "$1" & sleep 60 & wait`, process.execPath, code], { stdio: "ignore", detached: true });
  ok(await until(() => existsSync(said), 10_000) && readFileSync(said, "utf8") === "both here" && p.signalCode === "SIGKILL", "a host started by an agent that was left ends that agent, never itself or what it has started", existsSync(said) && readFileSync(said, "utf8"));
}
{
  // (no list can be written: tried again till it can)
  const dir = join(home, "programs-late"), logs = []; writeFileSync(dir, "");
  const me = runningPrograms(dir, (l) => logs.push(l)), a = spawn("sh", ["-c", "sleep 60 & wait"], { stdio: "ignore", detached: true });
  me.onProcess(a.pid, true); await sleep(1500);
  const n = logs.length; rmSync(dir);
  // (its next look comes after 50 times what the last one took: many seconds on a busy Mac)
  ok(n === 1 && await until(() => existsSync(dir) && readdirSync(dir).length === 1, 60_000), "a list that couldn't be written is said once, and written as soon as it can be", logs);
  ok(await until(() => JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]), "utf8")).runs.length === 2, 60_000), "…with the commands under the program");
  me.onProcess(a.pid, false); ok(!readdirSync(dir).length, "…and gone with the program"); try { process.kill(-a.pid, "SIGKILL"); } catch {}
}
{
  // (an open model's command is in it too; a script's: the host's sensors)
  const seen = [], t = openTools("c", { cwd: home, strict: () => false, secrets: () => [], allow: new Set(["run"]), onProcess: (pid, on) => seen.push([pid, on]) });
  const r = await t.call("run", { command: "echo $$" }, new AbortController().signal), pid = Number(r.text.split("\n")[0]);
  ok(pid > 1 && JSON.stringify(seen) === JSON.stringify([[pid, true], [pid, false]]), "an open model's command is known while it runs", { r, seen });
}

// ================= Claude Code's conversation, as the host was killed
{
  const log = join(home, "claude-runs"), was = process.env.STUB_LOG, work = join(home, "work-s");
  const make = (id, bin, o) => new ClaudeDriver({ cwd: work, bin: () => bin, privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "x", session: () => ({ id, started: false }), started() {}, ...o });
  process.env.STUB_LOG = log; mkdirSync(work, { recursive: true });
  const folder = (c) => { const at = join(c, "projects", realpathSync(work).replace(/[^A-Za-z0-9]/g, "-")); mkdirSync(at, { recursive: true }); return at; };
  const how = async (id, line, o = {}, account = { id: "default", configDir: join(home, "claude-s") }) => {
    const at = line === null || line ? folder(account.configDir) : "";
    if (line) writeFileSync(join(at, `${id}.jsonl`), JSON.stringify(line) + "\n");
    const D = make(id, join(STUBS, "claude"), o), outcome = await D.turn("s", "t1", "hello", () => {}, account).done; D.stopAll();
    const argv = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).findLast((l) => l.argv).argv;
    return [outcome, argv.includes("--resume") ? "goes on" : argv.includes("--session-id") ? "begins" : ""].join();
  };
  const ids = [1, 2, 3, 4, 5].map((n) => `00000000-0000-4000-8000-00000000010${n}`);
  ok(await how(ids[0], { type: "user", message: { content: "before the host was killed" } }) === "completed,goes on", "the host killed before it noted that Claude Code had begun: the conversation goes on");
  ok(await how(ids[1], null) === "completed,begins", "…and one that never began does now");
  // (its projects folder can be used, not listed: root lists any)
  const shut = join(home, "claude-shut"), mine = { type: "user", message: { content: "x" } }, started = (id) => ({ session: () => ({ id, started: true }) });
  if (process.getuid?.()) {
    writeFileSync(join(folder(shut), `${ids[2]}.jsonl`), JSON.stringify(mine) + "\n"); chmodSync(join(shut, "projects"), 0o311);
    let lost = 0; const got = await how(ids[2], undefined, { ...started(ids[2]), onCompact: () => lost++ }, { id: "shut", configDir: shut });
    chmodSync(join(shut, "projects"), 0o700);
    ok(got === "completed,goes on" && !lost, "a transcript that's there, in a folder that can't be listed: it goes on", got);
  }
  // (killed at its first message, before the host's own copy; then another account is up)
  for (const [i, there] of [[3, "none yet"], [4, "empty"]]) {
    const was = join(home, `claude-was-${i}`), now = join(home, `claude-now-${i}`); mkdirSync(there === "empty" ? join(now, "projects") : now, { recursive: true });
    writeFileSync(join(folder(was), `${ids[i]}.jsonl`), JSON.stringify(mine) + "\n");
    const got = await how(ids[i], undefined, { ...started(ids[i]), kept: () => join(home, "no-copy"), configDirs: () => [undefined, was, now] }, { id: "now", configDir: now });
    ok(got === "completed,goes on", `the host killed at a conversation's first message, then another account (its folder of conversations: ${there}): it goes on there`, got);
  }
  // (a turn interrupted after Claude Code had written the message, which the host's own copy lacks; the other account is
  //  then used, and the first one again: neither of them loses it, whatever was copied when)
  {
    const id = "00000000-0000-4000-8000-000000000106", [one, two] = ["one", "two"].map((n) => ({ id: n, configDir: join(home, `claude-${n}`) })), copy = join(home, "copy.jsonl");
    const at = (a) => join(folder(a.configDir), `${id}.jsonl`), has = (f, w) => readFileSync(f, "utf8").includes(w), line = (w) => JSON.stringify({ type: "user", message: { content: w } }) + "\n", old = (f, s) => utimesSync(f, Date.now() / 1000 - s, Date.now() / 1000 - s);
    const o = { ...started(id), kept: () => copy, onTranscript: (_, f) => copyRecord(f, copy, 0o600), configDirs: () => [undefined, one.configDir, two.configDir] };
    writeFileSync(at(one), line("apple")); old(at(one), 60); copyRecord(at(one), copy, 0o600); const same = statSync(copy).mtimeMs - statSync(at(one)).mtimeMs;
    writeFileSync(at(one), line("apple") + line("pear")); old(at(one), 30);
    const D = make(id, join(STUBS, "claude"), o), turn = (a) => D.turn("s", "t", "hello", () => {}, a).done;
    ok(Math.abs(same) < 1 && await turn(two) === "completed" && has(at(two), "pear"), "a message whose turn was interrupted, then another account: it's there", readFileSync(at(two), "utf8"));
    writeFileSync(at(two), readFileSync(at(two), "utf8") + line("plum"));
    ok(await turn(one) === "completed" && ["apple", "pear", "plum"].every((w) => has(at(one), w)), "…and back in the first one, with what the other added", readFileSync(at(one), "utf8"));
    // (only the host's copy is newer in name: put there by an older host, or a clock)
    writeFileSync(copy, line("apple")); old(copy, 90); D.stopAll();
    ok(await make(id, join(STUBS, "claude"), o).turn("s", "t", "hello", () => {}, two).done === "completed" && has(at(two), "pear") && has(at(two), "plum"), "an older copy never replaces a newer transcript");
  }
  if (was === undefined) delete process.env.STUB_LOG; else process.env.STUB_LOG = was;
}

// ================= gh that doesn't answer in time isn't signed out
{
  const state = join(home, "gh-state"), gh = script("gh", `[ "$(cat ${state})" = slow ] && sleep 2; [ "$1" = auth ] && exit 0; echo '{"state":"OPEN"}'`);
  let now = Date.now();
  const C = new Checker({ gh: () => gh, timeoutMs: 500, now: () => now, resolvePath: () => null, inside: () => false, log() {} });
  writeFileSync(state, "fast");
  const get = (n) => C.ghJson(["pr", "view", String(n)], 0);
  ok((await get(1)).status === "ok", "gh answers");
  writeFileSync(state, "slow"); now += 11 * 60_000; await get(2); writeFileSync(state, "fast");
  ok((await get(3)).status === "ok", "its sign-in check too late once: what was known stands");
  const D = new Checker({ gh: () => script("gh-long", `yes | head -c 270000`), resolvePath: () => null, inside: () => false, log() {} });
  const long = (await D.ghJson(["pr", "view", "1"], 0)).error;
  ok(/over 256 KB/.test(long) && !/in time/.test(long), "a sign-in check whose answer is too long is said as that", long);
}

// ================= the whole host, killed while its agents work
{
  const dir = join(home, "state"), pids = join(home, "pids");
  // (stand-ins that start a command, wait for it, and never answer)
  // (one of them ends as the host does, its command staying)
  const agent = script("busy-agent", `case "$*" in *--version*) echo "9.9.9"; exit 0;; esac\necho "\${SB_KEEPER:-none}" >> ${pids}.marks\nsleep 300 </dev/null &\necho "$$ $!" >> ${pids}\ncase "$*" in *app-server*) wait;; *) cat >/dev/null;; esac`);
  let port = 0;
  // (what it says is kept, and said if it doesn't come up. Its port was free a moment ago; taken since by something else on
  //  this computer, another is tried)
  // (with the switch on it's on for this host too: one without it ends what runs under a keeper)
  const start = async () => {
    for (let i = 0; ; i++) {
      port = await freePort();
      const t0 = Date.now(), p = spawnTracked(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, "run", ...(globalThis.KEPT ? ["--keepers=on"] : []), "--dir", dir, "--work", join(home, "w"), "--port", String(port), "--name", "left"], { env: { ...process.env, SB_KEEPER: "a".repeat(24), HOME: home, SB_CLAUDE: agent, SB_CODEX: agent, ...(globalThis.KEPT ? { SB_KEEPER_PROGRAM: process.env.KEEPER } : {}) }, stdio: ["ignore", "pipe", "pipe"] });
      let out = "", last = null;
      for (const f of [p.stdout, p.stderr]) f.on("data", (d) => { out += d; });
      const over = () => p.exitCode !== null || p.signalCode !== null;
      const up = await until(async () => { last = await adminCall(dir, "status").catch((e) => String(e?.message ?? e)); return last?.pid === p.pid || over(); }, 30_000);
      if (over() && /^sagebrush-host: port \d+ .* is taken/m.test(out) && i < 8) continue;
      ok(up && !over(), "(the host is up)", { ms: Date.now() - t0, exit: p.exitCode ?? p.signalCode, last, out: out.slice(-1500) });
      if (!up || over()) throw new Error("the host didn't come up");
      return p;
    }
  };
  const H = await start(), q = new URLSearchParams((await adminCall(dir, "pair")).link.split("#")[1]);
  const { client: c } = await pairedClient({ url: `ws://127.0.0.1:${port}/sagebrush`, hostId: q.get("host"), hostKey: new Uint8Array(Buffer.from(q.get("key"), "base64url")), device: newDevice() }, { code: q.get("pair") });
  for (const agent of ["claude", "codex"]) await c.call("chat.send", { conversation: (await c.call("chat.create", { agent })).result.conversation.id, id: `m-${agent}`, text: "work" });
  const list = () => (existsSync(pids) ? readFileSync(pids, "utf8").trim().split(/\s+/).map(Number) : []);
  ok(await until(() => list().length === 4, 15_000) && list().every(alive), "(both agents at work, each with a command)", list());
  const marks = readFileSync(`${pids}.marks`, "utf8").trim().split("\n");
  ok(marks.length === 2 && !marks.includes("a".repeat(24)), "a host that another's agent started under a keeper: its own agents don't have that one's mark, which they'd be ended by", marks);
  // (whatever becomes of the host)
  process.on("exit", () => { for (const p of list()) try { process.kill(p, "SIGKILL"); } catch {} });
  await sleep(2500); // (the list is looked over every second)
  const claudes = readFileSync(pids, "utf8").trim().split("\n").map((l) => l.split(" ").map(Number));
  H.kill("SIGKILL"); await until(() => H.signalCode === "SIGKILL");
  if (globalThis.KEPT) { await sleep(1000); ok(claudes.flat().every(alive), "(neither agent ended with it: one's keeper holds its input, the other doesn't look)"); }
  else ok(await until(() => claudes.filter(([p]) => !alive(p)).length === 1, 5000), "(one agent ended with it, its command stayed)");
  const commands = [list()[1], list()[3]];
  ok(commands.every(alive), "killed outright: its agents' commands still run");
  // (what they never took is given to new ones)
  const old = list(); await start();
  // (under keepers Claude Code's isn't left: it goes on, its command too)
  if (globalThis.KEPT === "on") { await until(() => claudes.some((x) => !x.some(alive)), 5000); await sleep(1500); ok(claudes.filter((x) => x.every(alive)).length === 1 && claudes.filter((x) => !x.some(alive)).length === 1, "started again: what it had left running is ended, and what goes on isn't", claudes.map((x) => x.map(alive))); }
  else ok(await until(() => !old.some(alive), 5000), "started again: what it had left running is ended", old.filter(alive));
}
done();
