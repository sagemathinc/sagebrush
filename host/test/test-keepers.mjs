// The keepers' program in the host's release, and what agents that run on need of the host's folder (keeper/program.ts,
// host/build.ts --keepers): it's in the executable and put beside its host; no version that a running agent was started by
// is removed; and a host that has no keepers, or is uninstalled, ends the agents that one before it left. The program
// itself, here a stand-in, is tested in host/test/keeper.
//   bun host/test/test-keepers.mjs
// ci: checks.1 order=78 runner=bun
import "../../web/own-home.mjs";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildHost, keeperProblem } from "../build.ts";
import { FLOORS, KEEPER_VERSION } from "../src/keeper/floors.ts";
import { aboutOf, folderOf, isAgentsCgroup, isMarked, isOf } from "../src/keeper/whose.ts";
import { ownEntries } from "../src/release/own.ts";
import { exeOf, platformKey, switchTo, Updater } from "../src/release/upgrade.ts";
import { atLeast, MIN_VERSION } from "../src/agents/programs.ts";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("keepers"), home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, keys = { active: Buffer.alloc(32, 7).toString("base64"), recovery: "" }, native = platformKey(), [os, cpu] = native.split("-");

/** The least that's a program for a platform; `loader`: it names one. */
function program(os, cpu, loader = false) {
  const b = Buffer.alloc(4096, 7); b.fill(0, 0, 200);
  if (os === "darwin") { b.writeUInt32LE(0xfeedfacf, 0); b.writeUInt32LE(cpu === "arm64" ? 0x0100000c : 0x01000007, 4); return b; }
  b.write("\x7fELF", 0, "latin1"); b.writeUInt16LE(cpu === "arm64" ? 183 : 62, 18); b.writeBigUInt64LE(64n, 32); b.writeUInt16LE(56, 54); b.writeUInt16LE(2, 56);
  b.writeUInt32LE(1, 64); b.writeUInt32LE(loader ? 3 : 1, 120);
  return b;
}
// ================= what a release lets go on
{ const its = Number(/pub const VERSION: u32 = (\d+);/.exec(readFileSync(new URL("../keeper/src/step.rs", import.meta.url), "utf8"))?.[1]), { keeper: k, programs: p } = FLOORS;
  ok(its === KEEPER_VERSION && k.now <= k.replace && k.replace <= its && Object.values(p).every((x) => !x.now || atLeast(MIN_VERSION.claude, x.now)), "the keeper's version is the host's word for it, and this release's own keeper and its least Claude Code are above its floors", [its, KEEPER_VERSION, FLOORS]); }
// ================= what goes into a build
const folder = join(home, "keepers"); mkdirSync(folder);
{
  const put = (t, b) => writeFileSync(join(folder, `sb-keeper-${t}`), b), wrong = [];
  for (const t of ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"]) {
    const [o, c] = t.split("-"), f = join(folder, `sb-keeper-${t}`), other = c === "x64" ? "arm64" : "x64";
    if (!/^no /.test(keeperProblem(f, t) ?? "")) wrong.push([t, "missing"]);
    put(t, program(o, other)); if (!/isn't a/.test(keeperProblem(f, t) ?? "")) wrong.push([t, "another processor's"]);
    put(t, program(o === "linux" ? "darwin" : "linux", c)); if (!/isn't a/.test(keeperProblem(f, t) ?? "")) wrong.push([t, "another system's"]);
    if (o === "linux") { put(t, program(o, c, true)); if (!/names a loader/.test(keeperProblem(f, t) ?? "")) wrong.push([t, "not static"]); }
    put(t, Buffer.alloc(10)); if (!keeperProblem(f, t)) wrong.push([t, "empty"]);
    put(t, program(o, c)); if (keeperProblem(f, t) !== null) wrong.push([t, "right", keeperProblem(f, t)]);
  }
  ok(!wrong.length, "each platform's own program is taken, and nothing else", wrong);
  rmSync(join(folder, `sb-keeper-${native}`));
  let no = ""; try { buildHost({ version: "0.1.900", out: join(home, "no"), targets: [native], keys, keepers: folder }); } catch (e) { no = e.message; }
  ok(/the keepers' program for/.test(no) && !existsSync(join(home, "no")), "a build that's to have one, and it's missing: refused, nothing built", no);
  put(native, program(os, cpu));
}
const [exe] = buildHost({ version: "0.1.900", out: join(home, "with"), targets: [native], keys, keepers: folder }), [bare] = buildHost({ version: "0.1.900", out: join(home, "bare"), targets: [native], keys });

// ================= …and what a host does with it
const env = { ...process.env, SB_CLAUDE: join(STUBS, "claude"), SB_CODEX: join(STUBS, "codex") };
const run = async (x, dir, args = [], more = {}) => {
  const p = spawnTracked(x, ["run", "--dir", dir, "--work", join(home, "work"), "--port", "0", ...args], { env: { ...env, ...more }, stdio: ["ignore", "pipe", "pipe"] }); let out = "";
  p.stdout.on("data", (b) => { out += b; }); p.stderr.on("data", (b) => { out += b; });
  let over = false; p.on("close", () => { over = true; }); await until(() => over || /is running/.test(out), 20_000); const up = /is running/.test(out); p.kill("SIGTERM"); await until(() => p.exitCode !== null || p.signalCode, 5000);
  return { up, out };
};
{
  const dir = join(home, "h"), at = join(dir, "versions", "0.1.900", "sb-keeper"), bytes = readFileSync(join(folder, `sb-keeper-${native}`));
  const off = await run(exe, dir); ok(off.up && !existsSync(join(dir, "versions")) && !existsSync(join(dir, "run")), "without --keepers nothing of it is written", off.out);
  let r = await run(exe, dir, ["--keepers=on"]);
  ok(r.up && existsSync(at) && readFileSync(at).equals(bytes) && (statSync(at).mode & 0o777) === 0o700, "with it, the program is beside its host's version, as it was built", r.out);
  ok(isMarked(join(dir, "run")), "…and the folder of its agents has its mark");
  writeFileSync(at, "cut off"); r = await run(exe, dir, [], { SB_KEEPERS: "on" });
  ok(r.up && readFileSync(at).equals(bytes), "…written again where it isn't that one; the service's environment says --keepers too", r.out);
  r = await run(bare, join(home, "b"), ["--keepers=on"]);
  ok(r.up && /don't run on while it's away \(--keepers\): this build of sagebrush-host has no keeper program in it/.test(r.out) && !existsSync(join(home, "b", "state", "tool-keys.json")), "a build without one says so, and its agents end with it", r.out);
}

// ================= the versions that running agents were started by
const agent = (dir, name, about) => { const d = join(dir, "run", name); mkdirSync(d, { recursive: true, mode: 0o700 }); if (about !== undefined) writeFileSync(join(d, "about"), typeof about === "string" ? about : JSON.stringify(about)); return d; };
{
  const dir = join(home, "v"), has = (v) => existsSync(exeOf(dir, v)), logs = [];
  const put = (...l) => { for (const v of l) { mkdirSync(join(dir, "versions", v), { recursive: true }); writeFileSync(exeOf(dir, v), "x", { mode: 0o755 }); } };
  put("0.1.1", "0.1.2", "0.1.3", "0.1.4", "0.1.5"); switchTo(dir, "0.1.4"); switchTo(dir, "0.1.5");
  const u = new Updater({ dir, version: "0.1.5", url: () => undefined, keys, channel: "dev", log: (l) => logs.push(l) }), about = (host) => ({ keeper: 1, program: "claude", version: null, host, mark: "e".repeat(24), cgroup: null, of: folderOf(dir) });
  mkdirSync(join(dir, "run")); writeFileSync(join(dir, "run", ".sagebrush-keepers"), "sagebrush-host: its running agents\n");
  const two = agent(dir, "a_1-1.1", about("0.1.2")), bad = agent(dir, "b_1-1.1", "{"); agent(dir, "c_1-1.1");
  u.prune(); ok(has("0.1.1") && has("0.1.2") && has("0.1.3") && logs.some((l) => /isn't known/.test(l)), "an agent that doesn't say which version started it: none is removed, and that's said", logs);
  rmSync(bad, { recursive: true }); u.prune();
  ok(!has("0.1.1") && has("0.1.2") && !has("0.1.3") && has("0.1.4") && has("0.1.5"), "the version an agent that runs was started by stays; others that aren't needed go");
  rmSync(two, { recursive: true }); u.prune(); ok(!has("0.1.2"), "…it goes once that agent has ended");
  // (gone back from a newer one, which no longer checks out)
  put("0.1.7", "0.1.8"); const seven = agent(dir, "d_1-1.1", about("0.1.7")); u.recheck(); const kept7 = has("0.1.7"), gone8 = !has("0.1.8"); rmSync(seven, { recursive: true }); u.recheck();
  ok(kept7 && gone8 && !has("0.1.7"), "…so does a newer one than this host's, that isn't to be installed any more", [kept7, gone8]);
}

// ================= agents that a host with keepers left
{
  const calls = join(home, "ended.log"), stand = join(home, "stand-in"), fails = join(home, "fails"); writeFileSync(stand, `#!/bin/sh\nif [ "$1" = is ]; then [ "$3" = "$(cat '${home}/lives')" ]; exit; fi\necho "$@" >> '${calls}'\n[ ! -e '${fails}' ]\n`, { mode: 0o755 });
  const lives = join(home, "lives"); // (when the one that lives began, for a Mac's host: that asks the program)
  const dir = join(home, "l"), had = () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").sort().join("|") : ""), more = { SB_KEEPER_PROGRAM: stand };
  const one = "1".repeat(24), two = "2".repeat(24), group = "/sys/fs/cgroup/user.slice/sagebrush-agents.slice/sagebrush-agent-a_1-1-2-111111.scope", both = `end SB_KEEPER=${one} ${group}|end SB_KEEPER=${two}`, head = '{"t":"head","head":{"key":"a.1","n":1}}\n';
  const answer = JSON.stringify({ n: 1, asks: "0".repeat(64) });
  const leave = (d = dir) => { rmSync(calls, { force: true }); for (const x of ["run", "calls"]) { mkdirSync(join(d, x), { recursive: true }); writeFileSync(join(d, x, ".sagebrush-keepers"), "sagebrush-host: its running agents\n"); } const of = folderOf(d); agent(d, "a_1-1.2", { keeper: 1, host: "0.1.1", mark: one, cgroup: group, of }); agent(d, "b_1-7.1", { keeper: 1, host: "0.1.1", mark: two, cgroup: "/sys/fs/cgroup/user.slice/another.scope", of }); writeFileSync(join(d, "run", "a_1-1.log"), head); writeFileSync(join(d, "run", "epoch"), "3\n"); };
  leave(); let r = await run(bare, dir, [], more);
  ok(r.up && had() === both && !existsSync(join(dir, "run")) && /2 agents that ran on without their host were ended/.test(r.out), "a start without --keepers ends them, all of each (a cgroup that isn't an agent's own isn't named), and says so", [had(), r.out]);
  leave(); writeFileSync(fails, ""); r = await run(bare, dir, [], more);
  ok(!r.up && existsSync(join(dir, "run", "a_1-1.2")) && /2 of the agents that ran on without their host \(--keepers\) couldn't be ended/.test(r.out), "…where one can't be, the host doesn't start (its conversation would get a second), says so, and what's known of it stays", r.out);
  for (const n of ["a_1-1.2", "b_1-7.1"]) writeFileSync(join(dir, "run", n, "ended"), "ended 0 0 0 0 0\n"); r = await run(bare, dir, [], more);
  ok(r.up && /what's known of them stays/.test(r.out), "…but it does where they had ended", r.out); rmSync(fails);
  // (a program that runs with the first one's mark, and a host that has no keepers' program and finds none)
  if (os === "linux") {
    leave(); const p = spawnTracked("sleep", ["60"], { env: { ...process.env, SB_KEEPER: one }, stdio: "ignore" }); r = await run(bare, dir);
    ok(r.up && p.signalCode === "SIGKILL" && !existsSync(join(dir, "run")) && /2 agents that ran on without their host were ended/.test(r.out), "a host without a keepers' program ends them itself before it takes over", [r.out, p.signalCode]);
  }
  // (what was never the host's)
  {
    const d = join(home, "never"), its = { "run/epoch": "42\n", "run/train-1.log": '{"t":"head","epoch":42}\n', "run/exp-2.log": '{"t":"head","head":{"key":"exp","n":2}}\n', "run/results.txt": "1", [`calls/${"a".repeat(16)}/${"0".repeat(16)}-${"1".repeat(16)}.json`]: answer }, same = () => Object.entries(its).every(([f, t]) => existsSync(join(d, f)) && readFileSync(join(d, f), "utf8") === t) && existsSync(join(d, "run", "exp-1.2"));
    for (const [f, t] of Object.entries(its)) { mkdirSync(join(d, f, ".."), { recursive: true }); writeFileSync(join(d, f), t); } mkdirSync(join(d, "run", "exp-1.2"));
    r = await run(bare, d); ok(r.up && same(), "a folder run/ of somebody's own, where no host had keepers: a start leaves all of it, also what's named as the host's would be", r.out);
    ok(!ownEntries(d).own.some((p) => /\/(run|calls)(\/|$)/.test(p.slice(d.length))), "…and an uninstall names none of it", ownEntries(d).own);
    r = await run(exe, d, ["--keepers=on"], more); ok(same() && /has files that aren't this host's \(.*epoch/.test(r.out), "…with --keepers too, which says so", r.out);
  }
  leave(); rmSync(calls, { force: true });
  // (what's the host's own in its folder)
  for (const f of ["began", "out.000000000000000", "in.3", "err.1", "ended"]) writeFileSync(join(dir, "run", "a_1-1.2", f), "");
  mkdirSync(join(dir, "calls", "a".repeat(16)), { recursive: true }); writeFileSync(join(dir, "calls", "a".repeat(16), `${"0".repeat(16)}-${"1".repeat(16)}.json`), answer); mkdirSync(join(dir, "versions", "0.1.900"), { recursive: true }); writeFileSync(join(dir, "versions", "0.1.900", "sb-keeper"), "");
  const all = ownEntries(dir).other; writeFileSync(join(dir, "run", "notes.txt"), "mine");
  ok(!all.length && ownEntries(dir).other.join() === join(dir, "run", "notes.txt"), "an uninstall knows these files for the host's, and no other", [all, ownEntries(dir).other]); rmSync(join(dir, "run", "notes.txt"));
  // ---- somebody's own files among them
  {
    const d = join(home, "mine"), its = { "run/results.txt": "1", "run/train-1.log": "epoch 1", "run/train-2.log": '{"t":"head","head":{"epoch":1}}\n', "run/train-3.log": "", "run/train-4.log": '{"t":"head"', "run/exp-1.2/notes.txt": "2", "run/exp-1.2/about": "my experiment", "run/a_1-1.2/mine.txt": "3", "run/a_1-1.2/sub/x": "4", "calls/notes.txt": "5", [`calls/${"a".repeat(16)}/notes.txt`]: "6", [`calls/${"a".repeat(16)}/${"2".repeat(16)}-${"1".repeat(16)}.json`]: JSON.stringify({ n: 1, asks: "0".repeat(64), results: "mine" }), "calls/mine/x.json": "7" };
    const cut = join(d, "run", `${"c".repeat(16)}-5.log`), put = () => { leave(d); mkdirSync(join(d, "chats", "c".repeat(16)), { recursive: true }); writeFileSync(cut, ""); for (const [f, t] of Object.entries(its)) { mkdirSync(join(d, f, ".."), { recursive: true }); writeFileSync(join(d, f), t); } mkdirSync(join(d, "state"), { recursive: true }); writeFileSync(join(d, "state", "tool-keys.json"), JSON.stringify({ v: 1, data: { keys: [], socket: null } })); for (const c of ["a", "b"]) { mkdirSync(join(d, "calls", c.repeat(16)), { recursive: true }); writeFileSync(join(d, "calls", c.repeat(16), `${"0".repeat(16)}-${"1".repeat(16)}.json`), answer); } };
    const left = () => ["run", "calls"].flatMap((x) => (existsSync(join(d, x)) ? readdirSync(join(d, x), { withFileTypes: true, recursive: true }).filter((e) => !e.isDirectory()).map((e) => join(e.parentPath, e.name).slice(d.length + 1)) : [])), same = () => Object.entries(its).every(([f, t]) => existsSync(join(d, f)) && readFileSync(join(d, f), "utf8") === t);
    put(); const no = ownEntries(d).own.filter((p) => Object.keys(its).some((f) => join(d, f) === p || join(d, f).startsWith(`${p}/`)));
    ok(!no.length, "an uninstall names nothing for deleting that has a file of somebody's own in it", no);
    let r = await run(bare, d, [], more); const off = left();
    ok(r.up && had() === both && same() && !existsSync(cut) && off.sort().join() === Object.keys(its).sort().join() && !existsSync(join(d, "run", "b_1-7.1")) && !existsSync(join(d, "calls", "b".repeat(16))), "somebody's own files in run/ and calls/: a start without --keepers leaves each, and takes away only the host's", [off, r.out]);
    // (no journal: these agents are of a conversation this host doesn't know of, and are left)
    put(); rmSync(join(d, "run", "a_1-1.log")); r = await run(exe, d, ["--keepers=on"], more);
    ok(r.up && same() && left().filter((f) => f.startsWith("calls/")).length === 4 && had() === "" && existsSync(join(d, "run", "a_1-1.2", "about")), "…so does one with it, which ends no agent either", [left(), had(), r.out]);
    rmSync(join(d, "run"), { recursive: true }); mkdirSync(join(d, "run", "empty"), { recursive: true }); writeFileSync(join(d, "state", "tool-keys.json"), "my list of tools"); r = await run(bare, d, [], more);
    ok(r.up && existsSync(join(d, "run", "empty")) && readFileSync(join(d, "state", "tool-keys.json"), "utf8") === "my list of tools", "…nor does a start with nothing of the host's there touch what is", r.out);
  }
  // ---- what they need can't be written (here this start's number, as where the disk is full)
  {
    const shut = (d) => mkdirSync(join(d, "run", "epoch.tmp"), { recursive: true }), on = ["--keepers=on"], said = /\[keepers\] the agents of this start end with it, as without --keepers: /;
    const d = join(home, "full"); shut(d); let r = await run(exe, d, on, more);
    ok(r.up && said.test(r.out) && !existsSync(join(d, "state", "tool-keys.json")), "with --keepers, and what they need can't be written: the host starts without them, and says so", r.out);
    rmSync(join(d, "run", "epoch.tmp"), { recursive: true }); r = await run(exe, d, on, more);
    ok(r.up && !said.test(r.out) && existsSync(join(d, "state", "tool-keys.json")), "…and with them once it can", r.out);
    leave(d); shut(d); r = await run(exe, d, on, more);
    ok(!r.up && had() === "" && /some from before may still run/.test(r.out) && existsSync(join(d, "run", "a_1-1.2", "about")), "…but not while agents from before may still run: it doesn't start, and leaves them alone", [had(), r.out]);
    // (one has ended; the other is of an earlier start of the computer)
    writeFileSync(join(d, "run", "b_1-7.1", "ended"), "ended 0 0 0 0 0\n"); r = await run(exe, d, on, more); const one = r.up;
    writeFileSync(join(d, "run", "a_1-1.log"), `${JSON.stringify({ t: "head", head: { boot: "0".repeat(16) } })}\n`); r = await run(exe, d, on, more);
    ok(!one && r.up && said.test(r.out) && had() === "", "…once none can run any more, it starts", [one, r.out]);
  }
  // ---- one that doesn't say what it is any more (its `about` was spoilt), so that it can't be ended by its mark
  {
    const d = join(home, "spoilt"), at = join(d, "run", "a_1-1.2"), p = spawnTracked("sleep", ["300"], { stdio: "ignore" }), began = os === "linux" ? Number(readFileSync(`/proc/${p.pid}/stat`, "utf8").split(") ")[1].split(" ")[19]) : 1234567; writeFileSync(lives, `${began}\n`);
    // (without --keepers; and with it where what it needs can't be written)
    for (const [on, how] of [[[], "without --keepers"], [["--keepers=on"], "with it and no room"]]) {
      const start = async (files, shut = false) => { rmSync(join(d, "run"), { recursive: true, force: true }); leave(d); rmSync(join(d, "run", "b_1-7.1"), { recursive: true }); mkdirSync(join(d, "run", "epoch.tmp"), { recursive: true }); writeFileSync(join(at, "about"), "{"); for (const [f, t] of Object.entries(files)) writeFileSync(join(at, f), t); if (shut) chmodSync(at, 0); const r = await run(exe, d, on, more); if (shut) chmodSync(at, 0o700); return { up: r.up, stays: readFileSync(join(at, "about"), "utf8") === "{", said: /some from before may still run|couldn't be ended\. End them yourself/.test(r.out), out: r.out }; };
      const no = (r) => !r.up && r.said && r.stays, yes = (r) => r.up && !r.said && r.stays, k = (n) => `keeper 1 ${p.pid} ${n} x\n`, a = (n) => `${p.pid} ${n}\n`;
      const its = [await start({ began: k(began), agent: a(began + 1) }), await start({ began: k(began + 1), agent: a(began) }), await start({ agent: a(0) })], unlisted = process.getuid() ? await start({}, true) : null;
      ok(its.every(no) && (!unlisted || no(unlisted)), `an agent that doesn't say what it is, ${how}: while its keeper or its program lives, or that can't be told, the host says so and doesn't start`, [its, unlisted]);
      const none = [await start({ began: k(began + 1), agent: a(began + 1) }), await start({}), await start({ began: "", agent: "" }), await start({ began: k(began), ended: "ended 0 0 0 0 0\n" })];
      ok(none.every(yes) && p.exitCode === null && !p.signalCode, `…${how}, and the numbers are another's by now, or were never written, or it has ended: it starts, and ends nobody`, none);
    }
    p.kill("SIGKILL");
  }
  // ---- a copy of the folder, and one that was moved
  {
    const a = join(home, "first"), b = join(home, "copy"), c = join(home, "moved"); leave(a); cpSync(a, b, { recursive: true });
    ok(isOf(folderOf(a), a) && !isOf(folderOf(a), b) && !isOf(undefined, b) && !isOf({ dir: b }, b), "an agent's folder says of which host's folder it is");
    let r = await run(bare, b, [], more); const off = [had(), existsSync(join(b, "run"))];
    ok(r.up && off[0] === "" && !off[1] && /2 agents in this folder ran from another one/.test(r.out) && aboutOf(join(a, "run", "a_1-1.2")).mark === one, "a host on a copy of a folder whose agents run: none of them is ended", [off, r.out]);
    cpSync(join(a, "run"), join(b, "run"), { recursive: true }); r = await run(exe, b, ["--keepers=on"], more);
    ok(r.up && had() === "" && !existsSync(join(b, "run", "a_1-1.2")) && !existsSync(join(b, "run", "a_1-1.log")), "…with --keepers too, and it has nothing of them to go on with", [had(), r.out]);
    rmSync(join(b, "run"), { recursive: true, force: true }); symlinkSync(join(a, "run"), join(b, "run")); r = await run(bare, b, [], more);
    ok(r.up && had() === "" && existsSync(join(a, "run", "a_1-1.2", "about")) && existsSync(join(a, "run", "a_1-1.log")), "…nor through a link to the other's", [had(), r.out]);
    renameSync(a, c); r = await run(bare, c, [], more);
    ok(r.up && had() === both && !existsSync(join(c, "run")), "a folder that was moved: its agents are its own", [had(), r.out]);
  }
  ok(isAgentsCgroup(group) && !["/sys/fs/cgroup/x", `${group}/..`, "/sys/fs/cgroup/user.slice/app.slice/firefox.scope", "/sys/fs/cgroup/sagebrush-agents.slice", "/sys/fs/cgroup/../sagebrush-agents.slice/sagebrush-agent-x.scope", "/tmp/sagebrush-agents.slice/sagebrush-agent-x.scope", "/sys/fs/cgroup/sagebrush-agents.slice/other.scope"].some(isAgentsCgroup), "a cgroup that's ended whole is an agent's own, and no other");
  if (os === "linux") {
    const stubs = join(home, "stubs"), own = { ...more, SB_KEEPERS: "on", HOME: home, PATH: `${stubs}:${process.env.PATH}` }; mkdirSync(stubs); for (const [n, t] of [["systemctl", "exit 0"], ["loginctl", "echo yes"]]) writeFileSync(join(stubs, n), `#!/bin/sh\n${t}\n`, { mode: 0o755 });
    const cli = (...a) => { const p = spawnSync(exe, a, { env: { ...env, ...own }, encoding: "utf8", timeout: 30_000 }); return p.stdout + p.stderr; };
    const i = cli("install", "--no-start", "--dir", dir, "--name", "keepers-test"), unit = readFileSync(join(home, ".config", "systemd", "user", "keepers-test.service"), "utf8"); leave(); const un = cli("uninstall", "--dir", dir);
    ok(/^Environment="SB_KEEPERS=on"$/m.test(unit), "an install with $SB_KEEPERS gives it to its service", unit);
    ok(had() === both && /Ended its 2 running agents/.test(un), "an uninstall ends them, as they don't end with the service", [i.slice(-300), un.slice(-600), had()]);
  }
}
done();
