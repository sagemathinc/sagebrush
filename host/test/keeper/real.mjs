// The REAL Claude Code under a keeper, with the real host killed in the middle of its turns: to be run by hand where Claude
// Code is signed in. It asks the model for four short turns.
//   bun host/test/keeper/real.mjs [--shake]     KEEPER=<sb-keeper>  CLAUDE=<claude, if not the one in PATH>
//   --shake: only what needs no sign-in: its version, and that it answers through its keeper, before and after nobody was there.
// It has a host of its own in a new folder under the system's temporary one: no relay, no fixed port, and nothing of a host
// that runs on this computer is read, asked or ended. Claude Code itself runs as this user, with its sign-in where it is.
// At the end its programs are ended, by number, and what it made goes: that folder, and Claude Code's own record of these
// turns (the one folder for the place it worked in).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { nap, until, world } from "./host-kit.mjs";

const { KEEPER } = process.env, CLAUDE = process.env.CLAUDE ?? Bun.which("claude"), shake = process.argv.includes("--shake");
if (!KEEPER || !existsSync(KEEPER) || !CLAUDE) { console.error("KEEPER=<the built sb-keeper> [CLAUDE=<claude>] bun host/test/keeper/real.mjs [--shake]"); process.exit(2); }
/** What's asked, and how its answer is known; for the stand-in (tests/stubs/claude) its own words, so that this file itself can be tried. */
const T = CLAUDE.endsWith("stubs/claude") ? { long: "do:1xrun-9000", printed: /./, count: "steady 40 150 w", early: /\bw\.7 /, late: /\bw\.39 /g, asks: "both gate-real touch made-it", more: "and apricot", stop: "do:1xrun-60000" } : {
  long: "Run exactly this one command with your Bash tool, in the foreground, and nothing else: sleep 25; echo plum-$((40+2))\nThen reply with only the line it printed.", printed: /plum-42/,
  count: "Count from 1 to 40 in words, one number per line, and nothing else.", early: /\bseven\b/i, late: /thirty.?nine/gi,
  asks: "With your Bash tool run: touch made-by-the-check && echo made\nThen reply with what it printed.", more: "Also end your reply with the word apricot.",
  stop: "Run with your Bash tool, in the foreground: sleep 120",
};
let bad = 0;
const ok = (c, what, x) => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && x !== undefined ? `  ${JSON.stringify(x)?.slice(0, 1500)}` : ""}`); return !!c; };
const version = spawnSync(CLAUDE, ["--version"], { encoding: "utf8", timeout: 60_000 });
if (!ok(version.status === 0, `it says its version: ${version.stdout?.trim()}`, version.stderr)) process.exit(1);

const home = realpathSync(mkdtempSync(join(tmpdir(), "sbkr-"))), w = world(home, "h", KEEPER, { HOME: homedir(), CLAUDE }), pids = new Set();
let chat = null;
const page = () => w.do("page", { chat }), pidOf = async () => { const p = (await w.do("programs", { chat })).at(-1); if (p) pids.add(p); return p; };
const evs = (p, type) => p.events.filter((e) => e.params.event?.type === type), ends = (p) => evs(p, "turn_finished");
const words = (p) => { const by = new Map(); for (const { params: { event: e } } of evs(p, "text_delta")) { const k = `${e.message}`, x = by.get(k); by.set(k, x && x.r === e.revision ? { r: e.revision, t: x.t + e.text } : { r: e.revision, t: e.text }); } return [...by.values()].map((x) => x.t).join("\n"); };
const over = async (n, ms = 180_000) => until(async () => { const p = await page(); return ends(p).length >= n && !p.running && p; }, ms, `the end of turn ${n}`);
const again = async (away = 1500) => { await w.kill(); await nap(away); await w.up(); };
const works = (pid) => { try { return readlinkSync(`/proc/${pid}/cwd`); } catch { return ""; } };
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** The program alone, asked and answered through its keeper (keeper/run.ts), as if by one host and then by another; its number. */
async function direct() {
  const { found, openKeepers, Run } = await import("../../src/keeper/run.ts"), root = join(home, "d", "run"), heard = [];
  mkdirSync(join(home, "d", "work"), { recursive: true });
  const open = () => openKeepers({ root, keeper: KEEPER, hostVersion: "check", log: (l) => console.log(`     ${l}`) });
  const drives = (r) => { r.drive({ env: () => ({ ...process.env }), before() {}, line: (t) => heard.push(t), input() {}, rest: () => null, sync() {}, over(how) { heard.push(`over ${JSON.stringify(how)}`); } }); r.start(); return r; };
  const asks = async (r, id) => { r.write(`${JSON.stringify({ type: "control_request", request_id: id, request: { subtype: "get_settings" } })}\n`); return until(() => heard.find((l) => l.startsWith("over") || l.includes(`"${id}"`)), 60_000, `its answer ${id}`); };
  const good = (a) => { try { return JSON.parse(a).response.subtype === "success"; } catch { return false; } };
  const one = drives(new Run(open(), { key: "check", n: 1, program: "claude", version: null, argv: [CLAUDE, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--session-id", crypto.randomUUID()], cwd: join(home, "d", "work"), data: {} }));
  const a = await asks(one, "first"), pid = one.pid; pids.add(pid);
  ok(good(a), "it answers the first question put to it through its keeper", a.slice(0, 400));
  one.leave(); await nap(5000);
  ok(lives(pid), "with nobody at its keeper for 5 s, it's still there", pid);
  heard.length = 0;
  const two = found(open())[0]; drives(two);
  const b = await asks(two, "second");
  ok(good(b) && two.pid === pid && heard.filter((l) => l.includes('"first"')).length === 1, "taken up again: the same program, what it said before is there once, and it answers the next question", { b: b.slice(0, 400), pid: two.pid });
  two.kill(); await two.gone;
  return pid;
}

try {
  await w.up();
  chat = await w.do("create", { mode: "default" });
  if (shake) {
    const p = await direct();
    // (with no sign-in a message is answered by saying so; the host ends such a program itself, so that the next one finds the sign-in)
    await w.do("send", { chat, id: "m1", text: "hello" });
    const p1 = await over(1, 60_000), e = ends(p1)[0].params.event, said = evs(p1, "turn_error").at(-1)?.params.event;
    ok(e.outcome === "completed" || said?.code === "host_not_signed_in", "a message of the host's reaches it, and its answer the host", [e, said]);
    ok(!lives(p), "nothing of the first part is left");
  } else {
    // 1. killed while a command of its runs
    await w.do("send", { chat, id: "m1", text: T.long });
    let p = await until(async () => { await pidOf(); const p = await page(); return (p.asks.length || evs(p, "tool_call_started").length) && p; }, 120_000, "its command");
    // (its question, if it has one, comes a moment after the call itself)
    for (let i = 0; i < 30 && !p.asks.length; i++) { await nap(100); p = await page(); }
    if (p.asks.length) { ok(true, "it asks before the command"); await w.do("allow", { chat, id: p.asks[0].id, r: "once" }); }
    await nap(4000);
    const pid = await pidOf();
    await again();
    p = await page();
    ok(lives(pid) && (await pidOf()) === pid && p.running && !ends(p).length, "killed in the middle of a command, and started again: its turn runs, in the same program", { pid, running: p.running });
    p = await over(1);
    ok(ends(p)[0].params.event.outcome === "completed" && T.printed.test(words(p)), "that turn completes, with what the command printed", words(p));
    // 2. the host is away till after its turn's end
    await w.do("send", { chat, id: "m2", text: T.count });
    await until(async () => evs(await page(), "text_delta").length > evs(p, "text_delta").length + 1, 60_000, "its words");
    await again(20_000);
    p = await over(2);
    const said = words(p);
    ok(T.early.test(said) && (said.match(T.late) ?? []).length === 1, "away while it wrote, till after its end: all its words are there, once", said.slice(-600));
    // 3. killed while it asks, with a message of the person's on its way into the turn
    await w.do("send", { chat, id: "m3", text: T.asks });
    p = await until(async () => { const p = await page(); return p.asks.length && p; }, 120_000, "its question (Allow?)");
    const ask = p.asks[0];
    await w.do("send", { chat, id: "m4", text: T.more, steer: true });
    await again();
    p = await page();
    ok(JSON.stringify(p.asks) === JSON.stringify([ask]), "killed while it asks: the same question is still open", p.asks);
    // (looked at here: a turn that took a message while it ran, and answered both at once, ends its program, as without keepers)
    ok((await pidOf()) === pid, "all in one program", { pid, now: await pidOf() });
    await w.do("allow", { chat, id: ask.id, r: "once" });
    if (T.asks.startsWith("both")) { await nap(300); writeFileSync(join(home, "gate-real"), ""); }
    p = await over(3);
    ok(ends(p)[2].params.event.outcome === "completed" && /apricot/i.test(words(p)), "the answer reaches it, and so does the message that was on its way", words(p).slice(-400));
    // 4. Stop, after a start
    const n = ends(p).length;
    await w.do("send", { chat, id: "m5", text: T.stop });
    await until(async () => { const p = await page(); if (p.asks.length) await w.do("allow", { chat, id: p.asks[0].id, r: "once" }); return p.events.some((e) => e.params.turn_id === ends(p).at(-1)?.params.turn_id ? false : e.params.event?.type === "tool_call_started" && e.seq > ends(p).at(-1).seq); }, 120_000, "its long command");
    await nap(2000); await again();
    await w.do("stop", { chat });
    p = await over(n + 1, 30_000);
    ok(ends(p).at(-1).params.event.outcome === "interrupted", "Stop, pressed after the host's start, ends the turn it was in", ends(p).at(-1).params.event);
  }
} catch (e) { ok(false, String(e?.message ?? e)); console.log(w.log().split("\n").slice(-15).join("\n")); }
finally {
  if (w.alive && chat) { try { await pidOf(); } catch {} }
  if (w.alive) await w.leave();
  // (only what still is one of them: its arguments, or where it works, name this folder)
  for (const pid of pids) if (lives(pid)) { if (spawnSync("ps", ["-ww", "-o", "args=", "-p", String(pid)], { encoding: "utf8" }).stdout.includes(home) || works(pid).startsWith(`${home}/`)) try { process.kill(pid, "SIGKILL"); } catch {} else console.log(`(process ${pid} isn't known to be this check's any more: left alone)`); }
  // (its own record of these turns: the folder it names after where it worked)
  const base = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects"), mine = home.replace(/[^A-Za-z0-9]/g, "-");
  if (existsSync(base)) for (const n of readdirSync(base)) if (n.startsWith(mine)) rmSync(join(base, n), { recursive: true, force: true });
  if (bad) console.log(`(what it left to look at: ${home})`); else rmSync(home, { recursive: true, force: true });
}
console.log(bad ? `${bad} wrong` : "all right");
process.exit(bad ? 1 : 0);
