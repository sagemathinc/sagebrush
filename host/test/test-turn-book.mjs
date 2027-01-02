// ci: checks.1 order=68 runner=bun
// The lines of each chat's turns as the host keeps them (host/src/chats/turn-book.ts): the same as made from the whole log
// at once, live or caught up, over restarts, kills, a lost, damaged, foreign or older file, more chats than are held, a
// chat removed while it's read; a long log read in slices, with an answer that says so; nothing of what was said in the file.
//   bun host/test/test-turn-book.mjs        SEED=<n>: another run of the random part
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TurnLines } from "../../web/workspace/agent-chat/turn-lines.ts";
import { ConversationLog } from "../src/chats/log.ts";
import { TurnBook } from "../src/chats/turn-book.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("turn-book");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const home = tempHome(), logs = new Map(), said = [];
const LETTERS = "abcdefghijklmnopqrstuvwxyz234567", idOf = (n) => { let s = ""; for (let i = 0; i < 16; i++) { s = LETTERS[n % 32] + s; n = Math.floor(n / 32); } return s; };
let B = null, version = "1.0.0", saveMs = 60_000;
const hook = (l) => { l.onEvent = (e) => B?.added(e); logs.set(l.meta.id, l); return l; };
const dirOf = (id) => join(home, "chats", id);
const chat = (n) => { const id = idOf(n); hook(new ConversationLog(dirOf(id), { id, agent: "claude", title: "Secret title", created: 1000 + n, updated: 1000, session: "00000000-0000-4000-8000-000000000000", started: true, log: 1 })); return id; };
const start = () => (B = new TurnBook({ get: (id) => logs.get(id) ?? null, version, log: (s) => said.push(s), saveMs }));
/** the host again: `kill`: without its last words */
const again = (kill, between) => { if (!kill) B.stop(); B = null; between?.(); for (const id of [...logs.keys()]) hook(new ConversationLog(dirOf(id))); return start(); };
const whole = (id) => { const t = new TurnLines(); for (const e of logs.get(id).after(0, 1e9)) t.add(e); return t.lines(); };
const lines = async (id, wait = 20_000) => (await B.ask([id], wait)).lines.get(id);
const right = async (id, what) => { const got = await lines(id), want = whole(id); ok(same(got, want) && want.length > 0, what, [got?.at(-1), want.at(-1), got?.length, want.length]); };
const ev = (id, turn_id, event) => logs.get(id).append("turn.event", { turn_id, agent: "claude", event });
const say = (id, m) => logs.get(id).append("chat.message", { id: m, author: "person", text: "Secret words" });
const turn = (id, k, words = 1) => {
  say(id, `m${k}`); logs.get(id).append("chat.receipt", { id: `m${k}`, state: "started", turn_id: `t${k}` });
  ev(id, `t${k}`, { type: "turn_started", messages: [`m${k}`] });
  for (let i = 0; i < words; i++) ev(id, `t${k}`, { type: "text_delta", message: "a", revision: 0, text: "Secret reply. ".repeat(10) });
  ev(id, `t${k}`, { type: "turn_meta", subject: "Secret subject", priority: k % 3 ? "normal" : "high" });
  ev(id, `t${k}`, { type: "turn_finished", outcome: "completed" });
};
const file = (id) => join(dirOf(id), "turns.json"), kept = (id) => JSON.parse(readFileSync(file(id), "utf8"));

start();
// ---- live, and after a restart
const a = chat(1);
ok(same(await lines(a), []), "a new chat has no lines");
for (let k = 1; k <= 4; k++) turn(a, k);
await right(a, "each event as it's logged");
ok((await lines(a)).filter((l) => l.high).length === 1, "…one of the four is high");
say(a, "m5"); ev(a, "t5", { type: "turn_started" });
ok((await lines(a)).at(-1).running === true, "one that runs says so");
again(); await right(a, "after a restart");
ok(kept(a).state.last === logs.get(a).last && existsSync(file(a)), "a stop writes the file");
ev(a, "t5", { type: "turn_finished", outcome: "completed" });
again(true); await right(a, "after a kill: what the file hasn't is read from the log");
for (const [what, f] of [["lost", () => rmSync(file(a))], ["damaged", () => writeFileSync(file(a), "{")], ["ahead of its log", () => { const x = kept(a); x.state.last = 1e6; x.state.entries = []; writeFileSync(file(a), JSON.stringify(x)); }],
  ["another chat's", () => { const x = kept(a); x.created++; x.state.entries = []; writeFileSync(file(a), JSON.stringify(x)); }], ["another version's", () => { const x = kept(a); x.by = "0.9.0"; x.state.entries = []; writeFileSync(file(a), JSON.stringify(x)); }]]) {
  turn(a, 100 + logs.get(a).last); await lines(a); again(false, f); await right(a, `its file is ${what}: made from the log`);
}
{ const text = readFileSync(file(a), "utf8"); ok(!/Secret/.test(text) && (statSync(file(a)).mode & 0o777) === 0o600, "the file has nothing of what was said, and is the person's alone", text.slice(0, 300)); }

// ---- the file follows by itself
saveMs = 30; again(); await lines(a); turn(a, 7000); const at = logs.get(a).last;
await until(() => kept(a).state.last === at, 5000); ok(kept(a).state.last === at, "written a while after a turn's end, without a stop"); saveMs = 60_000; again();

// ---- a long log
const long = chat(2);
B.stop(); B = null; for (let k = 1; k <= 600; k++) turn(long, k, 20); start();
{
  const r = await B.ask([long, a, idOf(99)], 0);
  ok(same(r.reading, [long, a]) && r.lines.size === 0 && !r.unread.length, "no wait: the answer says which are still being read, and leaves out one that isn't here", r.reading);
  let ticks = 0; const t = setInterval(() => ticks++, 1);
  const p = lines(long); turn(long, 9001); const got = await p; clearInterval(t);
  ok(same(got, whole(long)), "what comes while it's read is in it, once"); ok(ticks > 5, "…and the host's other work goes on meanwhile", ticks);
  const t0 = performance.now(); await lines(long); const ms = performance.now() - t0; ok(ms < 100, "held: the next answer is at once", ms);
  await B.ask([a]); again(true); const n = kept(long).state.last; ok(n > 0, "a long reading is written down");
}

// ---- removed; damaged
{
  const x = chat(3); for (let k = 1; k <= 100; k++) turn(x, k, 10);
  again(true); const p = B.ask([x, a], 20_000), l = logs.get(x);
  mkdirSync(join(home, "removed"), { recursive: true }); renameSync(l.dir, join(home, "removed", x)); logs.delete(x); B.removed(x);
  const r = await p; ok(!r.lines.has(x) && !r.reading.length && r.lines.has(a), "a chat removed while it's read: the others are answered");
  await lines(a); B.stop(); ok(!existsSync(dirOf(x)), "…and no file or folder of its comes back"); start();
}
{
  const y = chat(4); for (let k = 1; k <= 3; k++) turn(y, k); logs.get(y).close(); turn(y, 4);
  B.stop(); B = null; rmSync(file(y), { force: true }); const c = join(dirOf(y), "chunks"); const f = (await import("node:fs")).readdirSync(c)[0]; rmSync(join(c, f)); mkdirSync(join(c, f)); start();
  const r = await B.ask([y, a], 20_000); ok(same(r.unread, [y]) && r.lines.has(a) && !r.reading.length && said.some((s) => s.includes("[turns]")), "one whose log can't be read is said to be so; the others are answered", [r.unread, said]);
  logs.delete(y);
}

{
  const y = chat(6); await lines(y); for (let k = 1; k <= 3; k++) turn(y, k); B.stop(); B = null; ok(kept(y).state.last === logs.get(y).last, "(its file has them all)");
  const f = join(dirOf(y), "live.jsonl"); writeFileSync(f, readFileSync(f, "utf8").trimEnd().split("\n").slice(0, -6).join("\n") + "\n");
  hook(new ConversationLog(dirOf(y))); await new Promise((r) => setTimeout(r, 5)); turn(y, 8); turn(y, 9); start(); await right(y, "a power cut cost the log its last events, and others have their numbers: made from the log");
}

// ---- more chats than are held
{
  const many = []; for (let i = 0; i < 230; i++) { const id = chat(1000 + i); turn(id, i); many.push(id); }
  const r = await B.ask(many, 30_000); ok(r.lines.size === 230 && !r.reading.length, "230 chats in one question", [r.lines.size, r.reading.length]);
  for (const id of many.slice(0, 5)) turn(id, 5000);
  ok((await Promise.all(many.slice(0, 5).map(async (id) => same(await lines(id), whole(id))))).every(Boolean), "…one that was let go is right again when it's asked about");
  for (const id of many) logs.delete(id);
}

// ---- by chance
{
  let s = Number(process.env.SEED) || 7; const r = () => ((s = (s * 48271) % 2147483647) / 2147483647), z = chat(5); let k = 0, bad = 0, run = null;
  turn(z, 0);
  for (let i = 0; i < 1500; i++) {
    const x = r();
    if (x < 0.2) say(z, `m${++k}`); else if (x < 0.4) logs.get(z).append("chat.receipt", { id: `m${1 + Math.floor(r() * k)}`, state: ["queued", "started", "delivered", "dropped", "possibly_delivered"][Math.floor(r() * 5)] });
    else if (x < 0.6) ev(z, (run = `t${++k}`), { type: "turn_started" }); else if (x < 0.75 && run) ev(z, run, { type: "turn_finished", outcome: "completed" });
    else if (x < 0.85 && run) ev(z, run, { type: "attention", id: "q", state: r() < 0.5 ? "open" : "approved" }); else if (x < 0.9) logs.get(z).close();
    else if (x < 0.93) again(r() < 0.5); else if (!same(await lines(z), whole(z))) bad++;
  }
  ok(!bad, "live, caught up, killed and stopped in any order: as from the whole log", bad); await right(z, "…and at the end");
}
B.stop();
done();
