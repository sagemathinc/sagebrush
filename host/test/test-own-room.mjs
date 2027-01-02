// ci: checks.1 order=71 runner=bun
// The small room that only the host's own writes get on a full disk (host/src/drive/reserve.ts openOwnRoom, state-file.ts inOwnRoom).
//   bun host/test/test-own-room.mjs
// With OWN_ROOM_DISK=<an empty folder on a small disk of its own, 200 MB to 2 GB> that disk is really filled, by a program that goes on writing
// whatever comes free, and a message, a turn and a move to the Trash go through meanwhile. OWN_ROOM=off: the same without the room, where they don't.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openOwnRoom, OWN_ROOM, removePlain } from "../src/drive/reserve.ts";
import { ownEntries } from "../src/release/own.ts";
import { Chats } from "../src/chats/chats.ts";
import { ConversationLog } from "../src/chats/log.ts";
import { forThePerson, forTheirTurn, inOwnRoom as within, ownRoomGives, writeFileAtomic } from "../src/state-file.ts";
import { VerbTable } from "../src/verbs.ts";
import { registerChatVerbs } from "../src/verbs/chat.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("own room"), MB = 1 << 20, err = (code) => Object.assign(new Error(code), { code });
{
  const dir = tempHome(), file = join(dir, "drive", "own-room"), log = []; let free = 31 * MB, files = 1000;
  const elsewhere = join(dir, "another-disk"), inOwnRoom = (write, path = join(dir, "x"), bytes) => within(path, write, bytes);
  const r = openOwnRoom({ file, everyMs: 1e9, log: (x) => log.push(x), space: () => ({ free, filesFree: files }), here: (p) => !p.startsWith(elsewhere) });
  ok(OWN_ROOM.size === 16 * MB && r.held() === 0, "less than twice its size is free: none is made");
  free = 32 * MB; r.fill(); ok(r.held() === 16 * MB && (lstatSync(file).mode & 0o777) === 0o600, "twice its size: made at once, whole", r.held());
  const b = readFileSync(file); ok(Bun.gzipSync(b).length > b.length * 0.99, "bytes that can't be pressed together");
  ownRoomGives(r.give); free = 0;
  let tries = 0; const needs = (n, code = "ENOSPC") => () => { tries++; if (16 * MB - r.held() < n) throw err(code); return "written"; };
  ok(inOwnRoom(needs(0)) === "written" && tries === 1 && r.held() === 16 * MB, "a write that goes through costs nothing");
  tries = 0; ok(inOwnRoom(needs(1)) === "written" && tries === 2 && r.held() === 16 * MB - 65536, "one that fails for want of room: 64 KB less, and it's done again", [tries, r.held()]);
  ok(inOwnRoom(needs(MB)) === "written" && 16 * MB - r.held() >= MB && r.held() > 13 * MB && log.length === 1, "more, where that isn't enough; said once", [r.held(), log]);
  const had = r.held(); for (const code of ["EACCES", "EIO", "EROFS"]) { let e; try { inOwnRoom(() => { throw err(code); }); } catch (x) { e = x; } ok(e?.code === code && r.held() === had, `${code}: nothing is given`); }
  files = 0; let e; try { inOwnRoom(() => { throw err("ENOSPC"); }); } catch (x) { e = x; } ok(e?.code === "ENOSPC" && r.held() === had, "no more files can be made: room wouldn't help, and none is given"); files = 1000;
  e = null; try { inOwnRoom(() => { throw err("ENOSPC"); }, join(elsewhere, "a.json")); } catch (x) { e = x; } ok(e?.code === "ENOSPC" && r.held() === had, "another disk is full: nothing is given away for that", r.held());
  free = 16 * MB; try { inOwnRoom(() => { throw err("ENOSPC"); }); } catch {} ok(r.held() === had, "this disk has room, so that isn't what the write failed for: nothing is given");
  { let n = 0; ok(inOwnRoom(() => { if (!n++) throw err("EDQUOT"); return "written"; }) === "written" && r.held() === had - 65536, "…but a limit for this user counts the room too, so there it helps"); r.fill(); } free = 0;
  const then = r.held(); r.fill(); ok(r.held() === then, "not filled up while the disk is full"); free = 32 * MB; r.fill(); ok(r.held() === 16 * MB, "…and again once there's room"); free = 0;
  e = null; try { inOwnRoom(() => { throw err("ENOSPC"); }); } catch (x) { e = x; } ok(e?.code === "ENOSPC" && r.held() === OWN_ROOM.person, "a write that never goes through, as the agents' are: all but the person's part, and then its own error", r.held());
  const left = () => 16 * MB - r.held(), line = (n) => () => { if (left() < 12 * MB + n) throw err("ENOSPC"); return "written"; };
  ok(forThePerson(() => inOwnRoom(line(1))) === "written" && r.held() === OWN_ROOM.person - 65536, "the person's message goes through all the same", r.held());
  e = null; try { inOwnRoom(line(MB)); } catch (x) { e = x; } ok(e?.code === "ENOSPC" && r.held() === OWN_ROOM.person - 65536, "…and after it an agent's still doesn't"); free = 32 * MB; r.fill(); free = 0;
  tries = 0; e = null; try { inOwnRoom(() => { tries++; throw err("ENOSPC"); }, undefined, 13 * MB); } catch (x) { e = x; } ok(e?.code === "ENOSPC" && tries === 1 && r.held() === 16 * MB, "one that's longer than what it may have: nothing is given away for it");
  tries = 0; ok(inOwnRoom(() => { tries++; if (left() < 5 * MB) throw err("ENOSPC"); return "written"; }, undefined, 5 * MB) === "written" && tries === 2, "one whose length is known gets that at once", [tries, left()]); free = 32 * MB; r.fill();
  writeFileAtomic(join(dir, "a.json"), "{}"); ok(readFileSync(join(dir, "a.json"), "utf8") === "{}" && r.held() === 16 * MB, "the host's small files as before");
  // (a turn that the person's message starts has a share of their part, and no more)
  { free = 0; const all = () => { try { inOwnRoom(() => { throw err("ENOSPC"); }); } catch {} const got = r.held(); free = 32 * MB; r.fill(); free = 0; return got; }, may = { left: OWN_ROOM.turn };
    const first = await forTheirTurn(may, async () => { await new Promise((x) => setTimeout(x, 5)); return all(); });
    ok(first === OWN_ROOM.person - OWN_ROOM.turn && may.left === 0, "what the beginning of their turn writes later too may have some of their part", [first, may]);
    ok(await forTheirTurn(may, async () => { await 0; return all(); }) === OWN_ROOM.person, "…and once that share is used, it's as any other"); ok(all() === OWN_ROOM.person, "…as is what's written outside of it"); free = 32 * MB; }
  truncateSync(file, 5); r.fill(); ok(r.held() === 16 * MB, "a part that's there is filled up");
  r.end(); ownRoomGives(null); e = null; try { inOwnRoom(() => { throw err("ENOSPC"); }); } catch (x) { e = x; } ok(e?.code === "ENOSPC" && r.held() === 16 * MB, "ended: nothing is given, the file stays");
  ok(JSON.stringify(ownEntries(dir)).includes("drive"), "it's known as the host's own, for an uninstall", ownEntries(dir));
}

{
  // (a disk that can't even cut the file: all of it goes, but never for an agent's write)
  let full = false; const file = join(tempHome(), "own-room"), r = openOwnRoom({ file, everyMs: 1e9, space: () => ({ free: full ? 0 : 32 * MB }), here: () => true, cut: () => { throw err("ENOSPC"); } }); r.fill(); full = true; ownRoomGives(r.give);
  let e; try { within(file, () => { throw err("ENOSPC"); }); } catch (x) { e = x; } ok(e && r.held() === 16 * MB, "it can't be cut: an agent's write takes nothing, as it would take the person's part too", r.held());
  let n = 0; ok(forThePerson(() => within(file, () => { if (!n++) throw err("ENOSPC"); return "written"; })) === "written" && r.held() === 0, "…and the person's has all of it"); r.end(); ownRoomGives(null);
}
{
  // (what isn't a plain file of the host's own is neither opened nor filled nor cut: a person's file may lie behind it)
  const odd = (what, lay, { at = "drive/own-room" } = {}) => {
    const dir = tempHome(), file = join(dir, "drive", "own-room"), mine = join(dir, "big"), log = []; let free = 64 * MB; mkdirSync(join(dir, "drive")); writeFileSync(mine, "the person's"); mkdirSync(join(dir, "folder")); lay({ dir, file, mine });
    const kind = () => { const s = lstatSync(join(dir, at)); return [s.isSymbolicLink(), s.isDirectory(), s.isFile(), s.ino].join(); }, was = kind(), all = () => readdirSync(dir, { recursive: true }).sort().join(), names = all();
    const r = openOwnRoom({ file, everyMs: 1e9, log: (x) => log.push(x), space: () => ({ free }), here: () => true }); r.fill(); r.fill(); ownRoomGives(r.give); free = 0; let n = 0;
    for (const go of [(f) => f(), forThePerson]) try { go(() => within(file, () => { n++; throw err("ENOSPC"); })); } catch {}
    ownRoomGives(null); r.end();
    ok(readFileSync(mine, "utf8") === "the person's" && kind() === was && all() === names && r.held() === 0 && n === 2, `${what}: nothing of it is touched, in three rounds and for two writes that fail`, [lstatSync(mine).size, kind(), was, all(), names, r.held(), n]); ok(log.length === 1 && /no room is kept .*isn't touched, as it/.test(log[0]), `${what}: said once`, log);
    removePlain(file); return { file, mine, kind: () => { try { return kind(); } catch { return "gone"; } }, was };
  };
  let x = odd("a link to a person's file", (a) => symlinkSync(a.mine, a.file)); ok(x.kind() === x.was && readFileSync(x.mine, "utf8") === "the person's", "…and where no room is wanted the link stays too");
  odd("a link to nothing", (a) => symlinkSync(join(a.dir, "nothing"), a.file)); odd("a link to a folder", (a) => symlinkSync(join(a.dir, "folder"), a.file)); odd("a folder", (a) => mkdirSync(a.file));
  odd("a file with a second name", (a) => linkSync(a.mine, a.file)); odd("a pipe", (a) => spawnSync("mkfifo", [a.file]));
  odd("its folder is a link", (a) => { rmSync(join(a.dir, "drive"), { recursive: true }); symlinkSync(join(a.dir, "folder"), join(a.dir, "drive")); writeFileSync(join(a.dir, "folder", "own-room"), "another's"); }, { at: "drive" });
  // (exchanged for a link later, and a plain one again)
  const dir = tempHome(), file = join(dir, "own-room"), mine = join(dir, "big"), log = []; let free = 64 * MB; writeFileSync(mine, "x".repeat(99)); const r = openOwnRoom({ file, everyMs: 1e9, log: (x) => log.push(x), space: () => ({ free }), here: () => true }); ok(r.held() === 16 * MB, "a plain one is made");
  renameSync(file, `${file}-moved`); symlinkSync(mine, file); free = 0; let e; try { forThePerson(() => r.give({ n: 0, path: file, person: true, bytes: 50 })) && (e = "given"); } catch (y) { e = y; } free = 64 * MB; r.fill(); ok(e === undefined && lstatSync(mine).size === 99 && lstatSync(file).isSymbolicLink() && r.held() === 0, "moved elsewhere, and a link left in its place: the file behind it stays as it is", [e, lstatSync(mine).size]);
  rmSync(file); r.fill(); r.fill(); ok(r.held() === 16 * MB && log.length === 1, "the link is gone: room is kept again", [r.held(), log]); r.end();
}
{
  // (a chat that the person begins, by the door of their page)
  const t = new VerbTable(); registerChatVerbs(t, { create: () => { let n = 0; return within("/x", () => { if (!n++) throw err("ENOSPC"); return { id: "made" }; }); } }); ownRoomGives((a) => (a.person ? 65536 : 0));
  const by = (kind) => t.call("chat.create", { agent: "claude" }, { peer: { kind } }), a = await by("browser"), b = await by("host"); ownRoomGives(null);
  ok(JSON.stringify(a).includes('"made"') && !JSON.stringify(b).includes('"made"'), "nothing is left for the agents: the person can still begin a chat, and nobody else", [a, b]);
}
await chat();
/** In a chat, when nothing is left for the agents: the log lies on a disk with no room (/dev/full) till the host is given some, and only the person is */
async function chat() {
  if (process.platform !== "linux") return;
  const home = tempHome(), stubs = join(import.meta.dir, "stubs"), asked = []; Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "its"), STUB_LOG: join(home, "stub.log") });
  const c = new Chats({ dir: join(home, "chats"), claude: { cwd: home, bin: () => join(stubs, "claude"), privateDir: join(home, "private"), mcp: () => "{}", system: "" }, codex: { cwd: home, bin: () => join(stubs, "codex"), overrides: [] }, log: () => {} });
  const id = c.create("claude", "x").id, l = c.get(id), lf = join(l.dir, "live.jsonl"), all = () => l.after(0, 1e9), idle = () => until(() => !c.isRunning(id), 20_000);
  let whole = "", is = false;
  const full = () => { room(); whole = existsSync(lf) ? readFileSync(lf, "utf8") : ""; rmSync(lf, { force: true }); symlinkSync("/dev/full", lf); is = true; asked.length = 0; }, room = () => { if (!is) return; // (never read while it is /dev/full: that has no end)
    rmSync(lf); writeFileSync(lf, whole); is = false; };
  const save = l.saveWaits.bind(l); l.saveWaits = (w) => within(join(l.dir, "waiting.json"), () => { if (is) throw err("ENOSPC"); save(w); });
  ownRoomGives((a) => { asked.push(a.person); if (!a.person) return 0; room(); return 65536; });
  const send = (m) => { try { return c.send(id, m); } catch (e) { return String(e.message); } };
  try {
    send({ id: "a", text: "sh echo one" }); await idle();
    full(); c.owe(l, { notice: { text: "something of the agents' that couldn't be written" } }); ok(is && asked.every((p) => !p), "what the agents owe isn't written for them", asked);
    let r = send({ id: "b", text: "sh echo two" }); ok(r === "started" && all().some((e) => e.params.id === "b"), "the person's message goes through, though the chat owed something", r); await idle();
    ok(all().some((e) => e.params.turn_id && e.params.event?.type === "turn_finished" && e.params.event.outcome === "completed"), "…and its turn runs");
    send({ id: "c", text: "sh sleep 2" }); await until(() => c.isRunning(id), 5000); await new Promise((x) => setTimeout(x, 500)); full();
    r = send({ id: "d", text: "sh echo four", context: { at: "notes.txt" } }); ok(r !== undefined && /^(queued|steered)$/.test(r) && all().some((e) => e.params.id === "d"), "…and one with what was open beside it, while a turn runs", r); room(); await idle();
    full(); r = send({ id: "e", text: "sh echo five", from: "another" }); ok(/wasn't taken|ENOSPC/.test(r) && !asked.includes(true), "an agent's is refused, and takes nothing of the person's", [r, asked]); room();
    // (the whole of its turn's first writes, also those after its send came back)
    send({ id: "f", text: "sh sleep 1; echo six" }); full(); await until(() => asked.length, 8000); ok(asked.includes(true), "what the turn that it starts writes at first is the person's too", asked.slice(0, 4)); room(); await idle();
    // (a chunk of the log that is due to close: what the agents left open isn't paid for by the person's next message)
    { const q = c.get(c.create("claude", "long").id), f = join(q.dir, "live.jsonl"), chunks = join(q.dir, "chunks"); for (let i = 0; i < 499; i++) q.append("turn.event", { turn_id: "t", event: { type: "text_delta", text: "x" } });
      const t = readFileSync(f, "utf8"); rmSync(f); symlinkSync("/dev/full", f); rmSync(chunks, { recursive: true }); symlinkSync("/dev/full", chunks); const paid = []; let back = false;
      ownRoomGives((a) => { paid.push([a.path.includes("chunks") ? "chunk" : "line", a.person]); if (!a.person || back) return 0; back = true; rmSync(f); writeFileSync(f, t); return 65536; });
      const close = q.closes.bind(q); let closes = 0; q.closes = () => { closes++; within(join(chunks, "1-500.jsonl"), () => { throw err("ENOSPC"); }); close(); };
      forThePerson(() => q.append("chat.message", { id: "z", author: "person", text: "hello" }, true));
      ok(closes === 1 && paid.some(([k, p]) => k === "line" && p) && !paid.some(([k, p]) => k === "chunk" && p), "the person's message pays for its own line, not for the whole part of the log that is due to close", paid); }
    // (a host that starts again)
const b = c.create("claude", "y").id, m = c.get(b); m.append("chat.message", { id: "g", author: "person", text: "waits" }, true); m.append("chat.message", { id: "h", author: "agent", from: "another", text: "waits" }, true);
    const again = new ConversationLog(m.dir), put = (x) => { asked.length = 0; const f = join(m.dir, "live.jsonl"), t = readFileSync(f, "utf8"); rmSync(f); symlinkSync("/dev/full", f); ownRoomGives((a) => { asked.push(a.person); return 0; }); try { again.append("chat.receipt", { id: x, state: "queued" }); } catch {} rmSync(f); writeFileSync(f, t); return asked.includes(true); };
    ok(put("g") === true && put("h") === false, "after a restart the receipts of the person's messages are still theirs, and an agent's aren't");
  } finally { ownRoomGives(null); c.stop?.(); }
}

// (in a process of its own, whose home is on that disk from its start, and that has nothing of the settings of whoever runs this)
if (process.env.OWN_ROOM_DISK && !process.env.OWN_ROOM_IN) {
  const outside = tempHome(), home = join(process.env.OWN_ROOM_DISK, "home"); mkdirSync(home, { recursive: true });
  const r = spawnSync(process.execPath, [import.meta.path], { stdio: "inherit", env: { PATH: process.env.PATH, HOME: home, TMPDIR: outside, CLAUDE_CONFIG_DIR: join(outside, "its-records"), STUB_LOG: join(outside, "stub.log"), OWN_ROOM_IN: outside, OWN_ROOM_DISK: process.env.OWN_ROOM_DISK, OWN_ROOM: process.env.OWN_ROOM ?? "on", ...(process.env.OWN_ROOM_DRY ? { OWN_ROOM_DRY: "1" } : {}) } });
  ok(r.status === 0, "on a real disk: all of it", r.status);
}
if (process.env.OWN_ROOM_IN) {
  const disk = process.env.OWN_ROOM_DISK, on = process.env.OWN_ROOM !== "off", free = () => { const s = statfsSync(disk); return s.bavail * s.bsize; };
  const s0 = statfsSync(disk); const dry = process.env.OWN_ROOM_DRY === "1"; /* nothing is filled: to try the test itself */ if (!dry && s0.blocks * s0.bsize > 3e9) throw new Error("OWN_ROOM_DISK: a small disk of its own, please: it's filled");
  const { startHost } = await import("../src/main.ts"), { newDevice, pairedClient } = await import("./client.mjs");
  const home = join(disk, "home"), stubs = join(import.meta.dir, "stubs"), log = []; mkdirSync(join(home, "old-build"), { recursive: true }); writeFileSync(join(home, "old-build", "a.o"), "made again any time\n");
  const H = startHost({ dir: join(home, ".sagebrush-host"), name: "small", home, work: home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(stubs, "claude"), codex: join(stubs, "codex") }, log: (s) => log.push(s), ownRoom: on });
  const r = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  const verb = async (m, p) => { const a = await r.client.call(m, p, 30_000); return a.error ? { refused: a.error.message } : a.result ?? a; };
  const own = H.chats.create("claude", "alone").id, kept = join(home, ".sagebrush-host/drive/own-room"), held = () => { try { return lstatSync(kept).size; } catch { return 0; } };
  ok(held() === (on ? OWN_ROOM.size : 0), on ? "a real disk: it's there from the host's start" : "off: there's none", held());
  // (a job of the agent's that ends only once the disk is full)
  const go = join(process.env.OWN_ROOM_IN, "go"), job = await H.tools.call(own, "job", { command: `until [ -e ${go} ]; do sleep 0.2; done; exit 3`, title: "a build" }); ok(!job.isError, "a job runs", job.text);
  // (what fills the disk never stops: each byte that comes free is its own if it's the quicker one)
  const filler = dry ? spawn("sleep", ["60"]) : spawn("python3", ["-c", `import os,sys\nf=os.open(sys.argv[1],os.O_WRONLY|os.O_CREAT|os.O_APPEND)\nb=os.urandom(1<<20)\nn=1<<20\nwhile True:\n  try:\n    os.write(f,b[:n]); n=min(n*2,1<<20)\n  except OSError: n=max(n//2,1)`, join(home, "filler.bin")], { stdio: "ignore" });
  try {
    if (!dry) await until(() => free() === 0, 120_000); ok(dry || free() === 0, "a program has filled it, and goes on", free()); console.log(`free ${free()}, kept ${held()}`);
    const turn = async (id, text, c = own) => { const n = H.chats.get(c).after(0, 1e9).length, sent = await verb("chat.send", { conversation: c, id, text }); await new Promise((x) => setTimeout(x, 200)); await until(() => !H.chats.isRunning(c), 30_000); return { sent, ev: H.chats.get(c).after(0, 1e9).slice(n) }; };
    const says = (t) => t.ev.map((e) => { const x = e.params?.event; return x?.type === "turn_error" ? `turn_error: ${x.message}` : x?.type === "turn_finished" ? `turn_finished: ${x.outcome}` : x?.type ?? e.method; });
    for (let i = 1; i <= 3; i++) {
      const a = held(), t = await turn(`m${i}`, `sh echo turn ${i}`), end = t.ev.map((e) => e.params?.event).findLast((e) => e?.type === "turn_finished");
      ok(!t.sent.refused && t.ev.some((e) => e.params?.id === `m${i}`), `message ${i} of the person's goes through`, t.sent);
      ok(end?.outcome === "completed", `…and its turn runs to its end`, says(t)); console.log(`turn ${i}: ${a - held()} bytes of it used, free ${free()}`);
    }
    const heard = () => H.chats.get(own).after(0, 1e9).some((e) => /\[job j[0-9a-f]{8} "a build"\] ended/.test(JSON.stringify(e.params.text ?? "").replaceAll('\\"', '"'))); writeFileSync(go, ""); const since = Date.now();
    ok(await until(heard, 90_000), "the agent hears that its job ended"); console.log(`heard after ${Date.now() - since} ms`); await until(() => !H.chats.isRunning(own), 30_000);
    const a = held(), x = await verb("fs.trash", { path: join(home, "old-build") }); ok(!x.refused && !existsSync(join(home, "old-build")), "…and a folder goes to the Trash", x); console.log(`the Trash: ${a - held()} bytes of it used, left ${held()}`);
    const l = readFileSync(join(home, ".sagebrush-host/chats", own, "live.jsonl"), "utf8") + ""; ok(l === "" || l.trimEnd().split("\n").every((y) => { try { JSON.parse(y); return true; } catch { return false; } }), "the chat's log has whole lines only");
    // (agents that write without end: they use up theirs, and not the person's)
    if (on && !dry) { let n = 0; for (; n < 5000; n++) try { writeFileAtomic(join(home, ".sagebrush-host", `busy-${n}.json`), "x".repeat(60_000)); } catch { break; } const t = await verb("chat.send", { conversation: own, id: "last", text: "sh echo last" });
      ok(n < 5000 && !t.refused && H.chats.get(own).after(0, 1e9).some((e) => e.params?.id === "last"), `after ${n} files more, when nothing is left for the agents, the person's message still goes through`, t); console.log(`left for the person: ${held()}`); await until(() => !H.chats.isRunning(own), 30_000); }
    // (and the limit of it: a program whose own records lie on the full disk too, as an agent's do. It has none of this room. Said, not judged)
    if (on) { process.env.CLAUDE_CONFIG_DIR = join(home, "its-records"); const made = await verb("chat.create", { agent: "claude", title: "its records are on the full disk" }), other = made.conversation?.id; ok(other, "…and the person can begin a new chat", made); const t = !other ? { ev: [] } : await turn("o1", "sh echo other", other); console.log(`an agent's program that has to write there itself: ${JSON.stringify(says(t))}`); }
    console.log(`the host's log: ${JSON.stringify([...new Set(log.filter((l) => /ENOSPC|no space|full/i.test(l)).map((l) => l.replace(/[a-z2-7]{16}/g, "#").replace(/\d{3,}/g, "N").slice(0, 160)))].slice(0, 12))}`);
  } finally { filler.kill("SIGKILL"); }
  r.client.close(); H.stop();
}
done();
