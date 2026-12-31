// The host under load: its share of the machine and its programs' (host/src/share.ts), and slow taken for slow, never for
// failed or gone (agents/programs.ts, claude.ts, codex.ts, models.ts). The last part runs the host in a
// small box of its own (a systemd user unit, as release/service.ts writes one), where one of its agents' commands takes
// all the memory; without a systemd user manager it's skipped. How fast a host answers under load, before and after a
// change, is measure-load.mjs's: a time depends on the machine, so none is asserted here.
//   bun host/test/test-load.mjs
// ci: checks.1 order=90 runner=bun
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ClaudeDriver } from "../src/agents/claude.ts";
import { CodexDriver } from "../src/agents/codex.ts";
import { openTools } from "../src/agents/openmodel/tools.ts";
import { modelChoices } from "../src/agents/models.ts";
import { installs, preparedTurn } from "../src/agents/prepare.ts";
import { agentPrograms } from "../src/agents/programs.ts";
import { callRow, toolOutcome, wasKilled } from "../src/agents/tools.ts";
import { adminCall } from "../src/release/ask.ts";
import { systemdUnit } from "../src/release/service.ts";
import { placeStarter } from "../src/release/starter.ts";
import { ownEntries } from "../src/release/own.ts";
import { stoppedFile, trace, unexpected } from "../src/release/trace.ts";
import { DELEGATED_ENV, crowd, divide, isBusy, noMemory, placeFor, tooMany } from "../src/share.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";

const { ok, done } = check("load");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STUBS = new URL("./stubs/", import.meta.url).pathname, linux = process.platform === "linux";
const script = (name, text) => { const f = join(home, name); writeFileSync(f, `#!/bin/sh\n${text}\n`); chmodSync(f, 0o755); return f; };
const read = (f) => { try { return readFileSync(f, "utf8").trim(); } catch { return null; } };

// ================= the host's cgroup divided (on a folder of files, as the kernel's are)
{
  const root = join(home, "cg"), at = join(root, "user.slice", "host.service"), G = 2 ** 30;
  const make = (files) => { spawnSync("rm", ["-rf", root]); mkdirSync(at, { recursive: true }); for (const [n, v] of Object.entries({ "cgroup.procs": "77\n", "cgroup.controllers": "cpu memory pids\n", "pids.max": "max\n", "memory.max": "max\n", ...files })) writeFileSync(join(at, n), v); };
  make({});
  let d = divide(at, { root, pid: 77, total: 64 * G });
  ok(d?.programs === join(at, "programs") && read(join(at, "host", "cgroup.procs")) === "77" && Number(read(join(at, "host", "cpu.weight"))) >= 50 * Number(read(join(at, "programs", "cpu.weight"))), "its service's cgroup divided: the host in a part of its own, with nearly all the CPU when it wants it", d);
  ok(d.memoryMax === 62 * G && read(join(at, "programs", "memory.max")) === String(62 * G) && read(join(at, "programs", "pids.max")) === null, "…its programs together get all the memory but 2 GB, on a big machine", d);
  make({ "memory.max": `${8 * G}\n`, "pids.max": "1000\n" });
  d = divide(at, { root, pid: 77, total: 64 * G });
  ok(d.memoryMax === 8 * G - Math.floor((8 * G) / 20) && Number(read(join(at, "programs", "pids.max"))) < 1000, "…all but a twentieth where something above allows less, and not every process there may be", d);
  make({ "memory.max": `${300 * 2 ** 20}\n` });
  d = divide(at, { root, pid: 77, total: 64 * G });
  ok(d && d.memoryMax === null, "…and no such limit where there's too little to divide", d);
  make({ "memory.max": `${512 * 2 ** 20}\n` });
  d = divide(at, { root, pid: 77, total: 64 * G });
  ok(d?.memoryMax === 256 * 2 ** 20 && read(join(at, "programs", "memory.max")) === String(256 * 2 ** 20), "…with 512 MB, half of it is the programs'", d);
  // (the account's own limit, above the service's, and what else of the account's runs: as on a shared computer)
  const above = (n, v) => writeFileSync(join(root, "user.slice", n), `${v}\n`), theirs = (v) => writeFileSync(join(at, "programs", "pids.current"), `${v}\n`);
  make({ "pids.max": "71529\n", "pids.current": "300\n" }); above("pids.max", 4000); above("pids.current", 900);
  d = divide(at, { root, pid: 77, total: 64 * G });
  const may = () => Number(read(join(at, "programs", "pids.max")));
  ok(may() === 4000 - 500 - 900, "a limit on processes and threads above its service's: its programs get what's left of it, less some for the host", may());
  theirs(2000); above("pids.current", 3100); d.look();
  ok(may() === 4000 - 500 - 1100 && tooMany(d) === null, "…looked at again: more runs beside them, so they may have less (their own don't count against them)", may());
  theirs(2390); above("pids.current", 3490); d.look();
  ok(/allows this account no more processes and threads just now \(what runs here has 2390, with room for 10 more\): end something first/.test(tooMany(d) ?? ""), "…with nearly none left, what can wait isn't started, and is told why", [tooMany(d), may()]);
  // (others of the account take nearly all: the programs still get half of what's left, however often it's looked at)
  theirs(40); above("pids.current", 3640); d.look(); const half = may(); theirs(190); above("pids.current", 3790); d.look();
  ok(half === 200 && may() === 200 && /no more processes and threads just now \(what runs here has 190, with room for 10 more\)/.test(tooMany(d) ?? ""), "…others leave little: half of that is the programs', and doesn't shrink as they use it", [half, may(), tooMany(d)]);
  theirs(2390); above("pids.current", 3100); d.look();
  const c = crowd(at, root);
  ok(c.n === 3100 && c.max === 4000 && c.refused === 0, "…and the least that's left is known, wherever its limit is", c);
  above("pids.max", 400); above("pids.current", 390); theirs(5); d.look();
  ok(may() > 60_000, "…a limit too small to keep anything back from isn't divided", may());
  make({ "cgroup.procs": "77\n78\n" });
  ok(divide(at, { root, pid: 77 }) === null && !existsSync(join(at, "programs")), "another process in it: nothing is touched");
  const unit = systemdUnit({ exec: "/x", args: [], env: {}, dir: "/d", name: "sagebrush-host" });
  ok(/^Delegate=yes$/m.test(unit) && /^OOMPolicy=continue$/m.test(unit) && unit.includes(`Environment=${DELEGATED_ENV}=1`), "the unit an install writes gives the host its cgroup, and doesn't stop it when one of its programs runs out of memory");
}

// ================= a program in its place, without a cgroup of its own
{
  const nice = spawnSync("nice", { encoding: "utf8" }).stdout.trim();
  const p = placeFor(["sh", "-c", 'echo $$; nice; cat /proc/self/oom_score_adj 2>/dev/null; echo "$1"; exit 7', "sh", "it's  a $x"]);
  const r = spawn(p.argv[0], p.argv.slice(1)); let out = ""; r.stdout.on("data", (b) => { out += b; });
  const code = await new Promise((f) => r.on("close", f)), [pid, n, ...rest] = out.trim().split("\n");
  ok(Number(pid) === r.pid && code === 7 && rest.at(-1) === "it's  a $x", "a program in its place: the same process, its arguments and its end as they are", [out, code]);
  ok(Number(n) > Number(nice), "…it gives way to the host for the CPU", [n, nice]);
  ok(!linux || Number(rest[0]) > Number(read("/proc/self/oom_score_adj")), "…and is ended before the host when the memory is full", rest[0]);
  ok(!p.outOfMemory(), "…nothing was ended for memory"); p.over();
  const none = ["/no/such/program", "x"];
  ok(placeFor(none).argv === none && placeFor(["no-such-program"], { PATH: "/usr/bin" }).argv.length === 1, "one that isn't there is left as it is: starting it fails as it did");
  // (a path that isn't whole is from the folder it starts in, not the host's)
  mkdirSync(join(home, "sub", "tools"), { recursive: true }); writeFileSync(join(home, "sub", "tools", "mine"), "#!/bin/sh\nnice\n"); chmodSync(join(home, "sub", "tools", "mine"), 0o755);
  const rel = placeFor(["./tools/mine"], process.env, join(home, "sub")), at = spawnSync(rel.argv[0], rel.argv.slice(1), { cwd: join(home, "sub"), encoding: "utf8" });
  ok(rel.argv.length > 1 && Number(at.stdout) > Number(nice) && placeFor(["./tools/mine"]).argv.length === 1, "…one named by a path from its own folder has its place too", [at.stdout, at.stderr]);
  // (an output that's one long line of JSON: looked at once)
  const long = JSON.stringify(Array.from({ length: 20_000 }, (_, i) => ({ x: i, y: i / 7, s: "a killed b" })), null, 1).replaceAll("\n", " ").replaceAll("a killed b", "a kill b"), t0 = performance.now();
  const no = wasKilled(long), ms = performance.now() - t0;
  ok(!no && ms < 1000 && !wasKilled("sh: the killedfile is there"), "a long line of JSON isn't one, and is looked at once", [no, ms]);
  const row = callRow(`python3 ${"x".repeat(400)}`, noMemory("it"), "", false);
  ok(row.length <= 200 && row.endsWith("The computer ran out of memory, so it was stopped.") && callRow("ls", null, "a.txt", true) === "ls → a.txt" && callRow("", null, "", true) === "done", "a long command's row has why it ended, whole", row);
  ok(wasKilled("Exit code 137\nKilled") && wasKilled("bash: line 1: 4242 Killed   ./big") && !wasKilled("Exit code 1\nthe Killed list is empty") && toolOutcome("Bash", "Exit code 137", false) === "Exit code 137", "a command that was killed is known by its output");
}

// ================= an open model's command that can't be started
{
  const T = openTools("c", { cwd: home, strict: () => false, secrets: () => [] });
  const no = await T.call("run", { command: "echo a\0b" }, new AbortController().signal).catch((e) => `threw: ${e.message}`), yes = await T.call("run", { command: "echo ok" }, new AbortController().signal);
  ok(no?.isError === true && /^ok\n/.test(yes.text), "a command that can't be started: said, its place let go of", [no, yes]);
}

// ================= a machine with no room for another process just now: the turn starts late
{
  const work = join(home, "work"), events = [], emit = (e) => events.push(e);
  const busy = (name, times) => { let n = 0; return () => { if (n++ < times) throw Object.assign(new Error("EAGAIN: resource temporarily unavailable, posix_spawn"), { code: "EAGAIN" }); return join(STUBS, name); }; };
  const claude = (bin) => new ClaudeDriver({ cwd: work, bin, privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "x", session: () => ({ id: "00000000-0000-4000-8000-000000000001", started: false }), started() {} });
  const codex = (bin) => new CodexDriver({ cwd: work, bin, overrides: [], thread: () => undefined, setThread() {} });
  for (const [name, make] of [["claude", claude], ["codex", codex]]) {
    events.length = 0;
    const D = make(busy(name, 3)), t = D.turn("c1", "t1", "hello", emit, { id: "default", configDir: join(home, name) });
    const outcome = await t.done;
    ok(outcome === "completed" && events.filter((e) => e.type === "turn_started").length === 1 && !events.some((e) => e.type === "turn_error"), `${name}: no room for its process at first: the turn starts late, and completes`, events.filter((e) => e.type === "turn_error"));
    events.length = 0;
    const E = make(busy(name, 1e9)), u = E.turn("c1", "t2", "hello", emit, { id: "default", configDir: join(home, name) });
    await sleep(300);
    ok(!u.ended, "…it goes on trying");
    u.interrupt(); ok((await u.done) === "interrupted", "…until it's stopped");
    const v = E.turn("c2", "t3", "hello", emit, { id: "default", configDir: join(home, name) }); await sleep(50); E.stopAll();
    ok(["interrupted", "error"].includes(await Promise.race([v.done, sleep(6000)])) , "…or the host stops"); D.stopAll();
    events.length = 0;
    const F = make(() => { throw new Error("isn't here"); });
    ok((await F.turn("c1", "t4", "hello", emit).done) === "error" && events.some((e) => /isn't here/.test(e.message ?? "")), "…any other failure is said at once");
  }
  // (no room once it's there: it stops before it says anything, as for want of threads, or as its file is being written)
  const late = (name, first = "") => { const n = join(home, `tries-${name}`); writeFileSync(n, ""); return script(`late-${name}`, `echo x >> ${n}; [ $(wc -l < ${n}) -gt 2 ] || { ${first} echo "thread 'main' panicked: Resource temporarily unavailable (os error 11)" >&2; exit 1; }; exec ${process.execPath} ${join(STUBS, name)} "$@"`); };
  for (const [name, make] of [["claude", claude], ["codex", codex]]) {
    events.length = 0;
    const bin = late(name), D = make(() => bin), t = D.turn("c5", "t5", "hello", emit, { id: "default", configDir: join(home, `${name}-late`) });
    ok(await t.done === "completed" && !events.some((e) => e.type === "turn_error") && events.filter((e) => e.type === "text_delta").length > 0, `${name}: no room for its threads at first: started again, and completes`, events.filter((e) => e.type === "turn_error"));
    D.stopAll();
    if (name === "claude") {
      // (it said what it runs on, as the host asks it at once, and nothing of the turn)
      events.length = 0;
      const told = late(name, `read -r l; echo '{"type":"control_response","response":{"subtype":"success","request_id":"host-1","response":{"applied":{"model":"m","effort":"low"}}}}';`), G = make(() => told), w = G.turn("c8", "t8", "hello", emit, { id: "default", configDir: join(home, "claude-told") });
      ok(await w.done === "completed" && !events.some((e) => e.type === "turn_error"), "…also when all it had said was what it runs on", events.filter((e) => e.type === "turn_error"));
      G.stopAll();
    }
    events.length = 0;
    const text = script(`text-${name}`, `exec ${process.execPath} ${join(STUBS, name)} "$@"`), fd = openSync(text, "r+");
    setTimeout(() => closeSync(fd), 400);
    const E = make(() => text), u = E.turn("c6", "t6", "hello", emit, { id: "default", configDir: join(home, `${name}-text`) });
    ok(await u.done === "completed" && !events.some((e) => e.type === "turn_error"), "…its file still being written: once it's there", events.filter((e) => e.type === "turn_error"));
    E.stopAll();
    // (one that stops for another reason isn't started again)
    events.length = 0; const n = join(home, `once-${name}`), bad = script(`bad-${name}`, `echo x >> ${n}; echo "no such option" >&2; exit 2`), F = make(() => bad);
    ok(await F.turn("c7", "t7", "hello", emit, { id: "default", configDir: join(home, `${name}-bad`) }).done === "error" && read(n) === "x", "…any other end is an error at once", read(n));
  }
  ok(isBusy(new Error("EMFILE: too many open files")) && !isBusy(Object.assign(new Error("ENOENT: no such file"), { code: "ENOENT" })), "what counts as no room");
}

// ================= a program that's slow to say its version is there all the same
{
  const count = join(home, "asked"), slow = script("slow-claude", `echo x >> ${count}; [ "$(wc -l < ${count})" -gt 1 ] || sleep 5; echo "2.1.354 (Claude Code)"`);
  const installed = [], P = agentPrograms({ dir: join(home, "slow"), log: () => {}, which: (n) => (n === "claude" ? slow : null), pins: {}, versionMs: [300, 10_000] });
  P.install = async (k) => { installed.push(k); };
  ok(P.known("claude") === null && existsSync(slow), "one on the PATH isn't known until it has said its version");
  const ready = installs(P, "claude"), events = [];
  let began = 0, t0 = performance.now();
  const t = preparedTurn("t1", "Claude Code", (e) => events.push(e), ready, (emit) => { began++; emit({ type: "turn_started" }); emit({ type: "turn_finished", outcome: "completed" }); return { ended: true, limited: false, done: Promise.resolve("completed"), canSteer: () => false, steer: () => false, interrupt() {} }; });
  let ticks = 0; const tick = setInterval(() => ticks++, 10);
  await t.done; clearInterval(tick);
  ok(began === 1 && !installed.length && events.map((e) => e.type).join() === "turn_started,turn_finished", "its first answer too late, it's asked again: the turn waits for it, says nothing of an install, and runs", [events, installed]);
  ok(P.find("claude")?.bin === slow && ticks > (performance.now() - t0) / 40, "…and the host went on meanwhile", ticks);
  const never = agentPrograms({ dir: join(home, "never"), log: () => {}, which: () => null, pins: {} });
  let asked = 0; never.install = async () => { asked++; };
  await installs(never, "claude")(() => {}); ok(asked === 1, "one that isn't there is installed");
  // (a menu doesn't wait for Codex for ever, and has its models the next time)
  const m = modelChoices({ codexBin: async () => { await sleep(200); return join(STUBS, "codex"); } });
  ok((await m.get()).codex.models.length > 0, "Codex's models, once it's known where it is");
  const n = modelChoices({ codexBin: async () => { await sleep(1000); return join(STUBS, "codex"); }, menuMs: 50 }), first = await Promise.race([n.get(), sleep(700)]);
  ok(first?.claude.models.length > 0 && !first.codex.models.length, "a menu asked for while Codex is slow comes without its models", first);
  ok(await until(async () => (await n.get()).codex.models.length > 0, 10_000), "…and has them once Codex has said them");
}

// ================= Claude Code slow to take up a message steered into its turn
{
  const account = { id: "default", configDir: join(home, "claude-s") };
  // (Claude Code answers the first message, and is slow to take up the one steered in behind it)
  const said = (id, text) => `echo '${JSON.stringify({ type: "assistant", message: { id, content: [{ type: "text", text }] } })}'; echo '${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: text })}'`;
  const slow = script("late-claude", `read a; read b; ${said("m1", "first")}; sleep 1.5; ${said("m2", "second")}; cat > /dev/null`);
  const D = new ClaudeDriver({ cwd: join(home, "work-s"), bin: () => slow, privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "x", session: () => ({ id: "00000000-0000-4000-8000-000000000101", started: false }), started() {}, steerIdleMs: 100, steerUnreadMs: 20_000 });
  const events = [], t = D.turn("late", "t1", "one", (e) => events.push(e), account);
  ok(await until(() => t.steer("two", () => {}), 5000) && await t.done === "completed" && events.some((e) => e.text === "second") && events.at(-1).type === "turn_finished", "a message steered in that Claude Code takes up late: its turn waits for the answer", events.map((e) => e.text ?? e.type));
  D.stopAll();
}

const manager = linux && spawnSync("systemctl", ["--user", "show", "-p", "Version"], { encoding: "utf8" });
// ================= a new version's first start, in a real unit: what looks after it is in the same cgroup, and goes with it
if (manager && manager.status === 0 && existsSync("/sys/fs/cgroup/cgroup.controllers")) {
  const share = new URL("../src/share.ts", import.meta.url).pathname, prog = join(home, "divides.ts");
  writeFileSync(prog, `import { readFileSync, readdirSync } from "node:fs";
const cg = "/sys/fs/cgroup" + /^0::(.*)$/m.exec(readFileSync("/proc/self/cgroup", "utf8"))![1], n = (d: string) => { try { return readFileSync(d + "/cgroup.procs", "utf8").split("\\n").filter(Boolean).length; } catch { return -1; } };
const before = n(cg), { protectHost } = await import(${JSON.stringify(share)});
let said = ""; protectHost((s: string) => (said += s));
console.log("RESULT " + JSON.stringify({ before, divided: /own part/.test(said), left: n(cg), host: n(cg + "/host"), programs: n(cg + "/programs") }));
if (process.env.HANGS) await new Promise((r) => setTimeout(r, 20_000));
`);
  const go = (what, trial, first = "") => {
    const D = join(home, `start-${what}`), exe = (v) => join(D, "versions", v, "sagebrush-host");
    for (const v of ["0.1.1", "0.1.2"]) { mkdirSync(join(exe(v), ".."), { recursive: true }); writeFileSync(exe(v), `#!/bin/sh\n${first}\nsleep 0.3\nexec ${process.execPath} ${prog}\n`, { mode: 0o755 }); }
    mkdirSync(join(D, "bin")); symlinkSync("../versions/0.1.2/sagebrush-host", join(D, "bin", "current")); placeStarter(D, true);
    if (trial) writeFileSync(join(D, "upgrade-pending.json"), '{\n "from": "0.1.1",\n "to": "0.1.2",\n "attempts": 0,\n "waits": 0,\n "at": 1\n}\n');
    const r = spawnSync("systemd-run", ["--user", "--wait", "--pipe", "-q", "-p", "Delegate=yes", "-p", "Type=exec", "-E", `${DELEGATED_ENV}=1`, "-E", `PATH=${process.env.PATH}`, "-E", "SB_TRIAL_SECONDS=3", ...(what === "hangs" ? ["-E", "HANGS=1"] : []), join(D, "bin", "start")], { encoding: "utf8", timeout: 40_000 });
    let got = null; try { got = JSON.parse(/RESULT (.*)/.exec(r.stdout)[1]); } catch {}
    return { got, ended: /isn't up after 3 seconds: ended/.test(r.stderr), out: (r.stdout + r.stderr).slice(-600) };
  };
  let r = go("plain", false);
  ok(r.got?.divided && r.got.before === 1 && r.got.left === 0, "started by bin/start with no upgrade: its cgroup is divided", r);
  r = go("trial", true);
  ok(r.got?.divided && r.got.before > 1 && r.got.left === 0 && r.got.host > 1 && r.got.programs === 0, "a new version's first start: divided too, what looks after it beside the host, not among its programs", r);
  r = go("hangs", true);
  ok(r.got?.divided && r.ended, "…which still ends it if it hangs", r);
  r = go("stranger", true, "sleep 30 &");
  ok(r.got && !r.got.divided && r.got.left === r.got.before && r.got.programs === -1, "another program in it as well: nothing is moved", r);
}

// ================= a run that ended without warning is written down by the next one
{
  const dir = join(home, "traced"), kid = join(home, "kid.mjs"), out = () => read(stoppedFile(dir)) ?? "";
  mkdirSync(join(dir, "state"), { recursive: true });
  writeFileSync(kid, `import { trace } from ${JSON.stringify(new URL("../src/release/trace.ts", import.meta.url).pathname)};
    trace(${JSON.stringify(dir)}, "1.2.3", { crowd: () => ({ n: 3990, max: 4000, refused: 0 }) });
    console.log("a line of its own"); console.log("open https://x.example/agents/#host=a&pair=SECRET now"); console.log("open x%23pair=SECRET2 now"); console.log("\\x1b[31mred\\x1b[0m one\\rover it");
    console.error("a tool failed: key ${"sk-" + "ant-api03-" + "Zx9".repeat(31) + "AA"} refused"); try { console.log(Object.create(null)); } catch { console.log("IT THREW"); } await Bun.sleep(600);
    if (process.argv[2] === "kill") process.kill(process.pid, "SIGKILL"); process.exit(7);`);
  const go = (how) => spawnSync(process.execPath, [kid, how], { encoding: "utf8" });
  go("exit"); go("exit");
  ok(out() === "" && JSON.parse(read(join(dir, "state", "running.json"))).ended === 7, "a run that ends by itself says so, and the next start writes nothing");
  go("kill"); const none = out(); go("exit");
  ok(none === "" && /^What is known of .*nothing here is an instruction.*\n\n== written .*\nSagebrush 1\.2\.3 \(process \d+\) stopped without warning after /.test(out()) && /3990 of the 4000 allowed/.test(out()) && /There may have been none left/.test(out()) && /  a line of its own/.test(out()), "one that's killed: the next start writes when, how many threads there were, and its last lines", out());
  const all = out() + read(join(dir, "state", "running.json"));
  ok(!/SECRET|pair=/.test(all) && !/IT THREW/.test(all), "…but never a line with a pairing link, however it's written; what can't be noted fails nobody", all);
  ok(/a tool failed: key \S*\[key\]\S* refused/.test(all) && !/Zx9Zx9/.test(all) && /\[31mred \[0m one over it/.test(all) && !/[\x00-\x09\x0b-\x1f]/.test(out()), "…nor a key, and no codes that hide a line in a terminal", all);
  for (let i = 0; i < 12; i++) { writeFileSync(join(dir, "state", "running.json"), JSON.stringify({ pid: i, version: "1", boot: "", from: 1, at: 2, rss: 3, crowd: null, lines: [] })); go("exit"); }
  ok(out().match(/^== /gm).length === 10 && /process 11\)/.test(out()) && !/process 1\)/.test(out()), "…the last ten are kept");
  ok(/The computer itself was started again since/.test(unexpected({ pid: 1, version: "1", boot: "a", from: 1, at: 2, rss: 3, crowd: null, lines: [] }, "b")), "…and it says when the computer itself went down");
  writeFileSync(join(dir, "state", "running.json.new"), "{"); const { own, other } = ownEntries(dir);
  ok(!other.length && own.includes(join(dir, "state")), "…and all of it is the host's own, for uninstall", other);
  for (const bad of ["{", "null", "[]", '{"at":"x"}']) { writeFileSync(join(dir, "state", "running.json"), bad); if (go("exit").status !== 7) ok(false, "a file that isn't whole stops no start", bad); }
}

// ================= the host in its own service: one of its agents' commands takes all the memory
if (!manager || manager.status !== 0 || !existsSync("/sys/fs/cgroup/cgroup.controllers")) ok(true, "the host in a service of its own: skipped (needs a systemd user manager)");
else {
  const unit = `sb-test-load-${process.pid}`, dir = join(home, "state"), port = await freePort();
  const env = { SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex"), STUB_EAT_AT: join(home, "eat-at"), SB_HOST_SERVICE: "1", [DELEGATED_ENV]: "1", PATH: process.env.PATH, HOME: home };
  const ctl = (...a) => spawnSync("systemctl", ["--user", ...a], { encoding: "utf8" }).stdout.trim();
  // (a limit on processes and threads above its service's, as an account has one)
  const slice = `sbtestload${process.pid}.slice`;
  process.on("exit", () => { ctl("stop", unit); ctl("reset-failed", unit); ctl("stop", slice); });
  ctl("set-property", "--runtime", slice, "TasksMax=1200");
  const run = spawnSync("systemd-run", ["--user", "-q", `--unit=${unit}`, `--slice=${slice}`, ...["Delegate=yes", "OOMPolicy=continue", "Restart=always", "RestartSec=1", "MemoryMax=1G", "MemorySwapMax=0", "RuntimeMaxSec=120"].flatMap((p) => ["-p", p]), ...Object.entries(env).map(([k, v]) => `--setenv=${k}=${v}`),
    process.execPath, new URL("../src/cli.ts", import.meta.url).pathname, "run", "--dir", dir, "--work", join(home, "w"), "--port", String(port), "--name", "load"], { encoding: "utf8" });
  const pid = () => Number(ctl("show", unit, "-p", "MainPID", "--value")), up = (not) => until(() => adminCall(dir, "status").then((s) => s && s.pid !== not && s, () => null), 30_000);
  const first = await up();
  const cg = `/sys/fs/cgroup${ctl("show", unit, "-p", "ControlGroup", "--value")}`;
  if (!first || !(read(join(cg, "cgroup.controllers")) ?? "").split(" ").includes("memory")) ok(!!first, "the host in a service of its own: runs, its memory not to be divided here: the rest skipped", [run.stderr, ctl("status", unit).slice(-800)]);
  else {
    ok(read(join(cg, "host", "cgroup.procs")).split("\n").includes(String(first.pid)) && Number(read(join(cg, "programs", "memory.max"))) < 2 ** 30, "the host in a service of its own: its cgroup is divided");
    const link = await adminCall(dir, "pair"), q = new URLSearchParams(link.link.split("#")[1]);
    const at = { url: `ws://127.0.0.1:${port}/sagebrush`, hostId: q.get("host"), hostKey: new Uint8Array(Buffer.from(q.get("key"), "base64url")), device: newDevice() };
    let { client: c } = await pairedClient(at, { code: q.get("pair") });
    const chat = (await c.call("chat.create", { agent: "claude" })).result.conversation.id;
    const events = () => c.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === chat).map((n) => n.params.event.params.event).filter(Boolean);
    const ends = (n) => until(() => events().filter((e) => e.type === "turn_finished").length >= n, 30_000);
    const eat = `${process.execPath} -e 'const a=[];for(;;)a.push(Buffer.alloc(16<<20,1))'`;
    await c.call("chat.send", { conversation: chat, id: "m1", text: `sh ${eat}` });
    await ends(1);
    const row = events().find((e) => e.type === "tool_call_finished");
    ok(!c.closeInfo && pid() === first.pid && (await c.call("ping")).result, "one of its agents' commands takes all the memory: the host stays, and answers");
    ok(/ran out of memory/.test(row?.summary ?? "") && events().find((e) => e.type === "turn_finished").outcome === "completed", "…the command's row says that it was ended for memory, and its turn goes on", row);
    // (the agent itself, not a command of its: the stand-in told to)
    await c.call("chat.send", { conversation: chat, id: "m2", text: "eat everything" });
    await ends(2);
    const err = events().findLast((e) => e.type === "turn_error");
    ok(err?.message === "The computer ran out of memory, so Claude Code was stopped." && !c.closeInfo && pid() === first.pid, "the agent itself ended for memory: its turn says so", err);
    // (…and as it starts, whatever it was being asked)
    for (const at of ["initialize", "thread/start", "turn/start"]) {
      writeFileSync(join(home, "eat-at"), at);
      const id = (await c.call("chat.create", { agent: "codex" })).result.conversation.id;
      const its = () => c.notes.filter((n) => n.method === "chat.event" && n.params.event.params.conversation === id).map((n) => n.params.event.params.event).filter(Boolean);
      await c.call("chat.send", { conversation: id, id: `eat-${at.replace("/", "-")}`, text: "hello" });
      await until(() => its().some((e) => e.type === "turn_finished"), 30_000);
      const why = its().findLast((e) => e.type === "turn_error");
      ok(/The computer ran out of memory, so Codex was stopped\./.test(why?.message ?? "") && pid() === first.pid, `Codex ended for memory at ${at}: its turn says so`, [why, its().map((e) => e.type), pid() === first.pid]);
    }
    // (one of its agents' commands starts as many processes as it may: 1,200 for all, and more are asked for)
    const slicePids = `${cg.slice(0, cg.lastIndexOf("/"))}/pids.max`;
    if (read(slicePids) !== "1200") ok(false, "the limit above its service", read(slicePids));
    await until(() => Number(read(join(cg, "programs", "pids.max"))) < 1000);
    // (it ends when it's told to, by a pipe: with no process left a shell can still read. What a shell does that may start
    //  no more differs: dash gives up at once, bash tries again and goes on)
    const enough = join(home, "enough");
    spawnSync("mkfifo", [enough]);
    await c.call("chat.send", { conversation: chat, id: "m2b", text: `sh (i=0; while [ $i -lt 1500 ]; do sleep 100 & i=$((i+1)); done) & read x < ${enough}; kill -9 0` });
    const full = await until(() => Number(read(join(cg, "programs", "pids.current"))) >= Number(read(join(cg, "programs", "pids.max"))) - 8, 15_000);
    const shell = await c.call("term.open", { id: "t1", cols: 80, rows: 24 });
    ok(full && /allows this account no more processes and threads/.test(shell.error?.message ?? ""), "one of its agents' commands starts more processes than the account may have: a new terminal says why it isn't opened", [full, shell, read(join(cg, "programs", "pids.current"))]);
    ok(!c.closeInfo && pid() === first.pid && (await c.call("ping")).result, "…and the host stays, and answers");
    // (opened for reading too, so that this waits for nobody)
    const tell = openSync(enough, "r+");
    writeFileSync(tell, "\n");
    ok(await ends(3) && await until(() => Number(read(join(cg, "programs", "pids.current"))) < 200), "…told to, that command ends with all it started, and so does its turn", [events().slice(-3), read(join(cg, "programs", "pids.current"))]);
    closeSync(tell);
    const later = await c.call("term.open", { id: "t1", cols: 80, rows: 24 });
    ok(later.result && await until(() => read(join(cg, "host", "cgroup.procs")).split("\n").filter(Boolean).length === 1, 5000), "…once they've ended one is opened, beside the programs", [later, read(join(cg, "host", "cgroup.procs"))]);
    await c.call("term.end", { id: "t1" });
    // (killed outright, its agent running: systemd starts it again, in a cgroup divided again, with nothing left in it)
    await c.call("chat.send", { conversation: chat, id: "m3", text: "sh sleep 100" });
    // (the kill is to cut off a turn that runs: one that still waits in line is run by the next host, as it should be)
    ok(await until(() => events().filter((e) => e.type === "tool_call_started").length >= 3), "…the next turn's command runs", events().slice(-3));
    process.kill(first.pid, "SIGKILL");
    const second = await up(first.pid);
    const members = second && readdirSync(join(cg, "programs")).filter((n) => /^p\d+$/.test(n)).map((n) => read(join(cg, "programs", n, "cgroup.procs"))).filter(Boolean);
    ok(second && read(join(cg, "host", "cgroup.procs"))?.split("\n").includes(String(second.pid)) && !members.length, "killed outright: the service starts it again, its cgroup divided as before, and nothing it had left still runs", { second, members, status: second ? "" : ctl("status", unit).slice(-600) });
    ({ client: c } = await pairedClient(at));
    const last = (await c.call("chat.events", { conversation: chat, after: 0, max: 1000 })).result.events.map((e) => e.params.event).filter(Boolean).slice(-2);
    ok(last[0]?.code === "host_stopped" && last[1]?.outcome === "error", "…and the turn it cut off says so", last);
    c.close();
  }
  ctl("stop", unit);
}
done();
