// ci: checks.1 order=69 runner=bun
// What of a chat is read, kept once by its host (host/src/chats/read-marks.ts, verbs/turns.ts): the same on every device,
// one that was away for a day too; a mark that a late or repeated call doesn't undo; a browser's old marks taken over;
// chats from before; a log that lost its last events; a file that can't be used; and on a host: the pages told, a program
// refused, the same after a restart.
//   bun host/test/test-read-marks.mjs        SEED=<n>: another run of the random part
import "../../web/own-home.mjs";
import { cpSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inRanges, lineUnread, TurnLines } from "../../web/workspace/agent-chat/turn-lines.ts";
import { ConversationLog } from "../src/chats/log.ts";
import { ReadMarks } from "../src/chats/read-marks.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("read-marks");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const home = tempHome(), logs = new Map(), said = [];
let M = null, n = 0;
const start = () => (M = new ReadMarks({ get: (id) => logs.get(id) ?? null, log: (s) => said.push(s) }));
const hook = (l) => { l.onEvent = (e) => M?.added(e); logs.set(l.meta.id, l); return l; };
const chat = () => { const id = "a".repeat(14) + "bcdefghijk"[Math.floor(n / 10)] + "bcdefghijk"[n++ % 10]; return hook(new ConversationLog(join(home, "chats", id), { id, agent: "claude", title: "Secret title", created: 1000, updated: 1000, session: "00000000-0000-4000-8000-000000000000", started: true, log: 1 })); };
const again = (l) => { start(); return hook(new ConversationLog(l.dir)); };
const lines = (l) => { const t = new TurnLines(); for (const e of l.after(0, 1e9)) t.add(e); return t.lines(); };
const turn = (l, k) => { l.append("chat.message", { id: `m${k}`, author: "person", text: "Secret words", turn_id: `t${k}` }); l.append("turn.event", { turn_id: `t${k}`, event: { type: "turn_started" } }); return l.append("turn.event", { turn_id: `t${k}`, event: { type: "turn_finished", outcome: "completed" } }).seq; };
const unread = (l) => { const r = M.reads(l); return lines(l).flatMap((x) => (lineUnread(x, r) ? [x.turn ?? x.id] : [])); };
const read = (l, call) => M.read(l, lines(l), { rev: M.reads(l).rev, ...call });
const keyOf = (l, t) => lines(l).find((x) => x.turn === t).id;

start();
{
  const l = chat(), at = [1, 2, 3, 4].map((k) => turn(l, k));
  ok(same(unread(l), ["t1", "t2", "t3", "t4"]) && !M.reads(l).unknown, "a chat made here begins with nothing read");
  ok(read(l, { ranges: [[at[1], at[1]]] }) && same(unread(l), ["t1", "t3", "t4"]), "one item read by its number alone");
  ok(!read(l, { ranges: [[at[1], at[1]]] }) && M.reads(l).rev === 1, "…again: nothing changed, the same rev");
  read(l, { ranges: [[1, 1e9]] }); ok(unread(l).length === 0 && M.reads(l).ranges.at(-1)[1] === l.last, "a range past the log's end is cut there", M.reads(l));
  turn(l, 5); ok(same(unread(l), ["t5"]), "…so what comes next is unread");
  const m = again(l); ok(same(unread(m), ["t5"]), "the same after a restart");
  const f = join(m.dir, "read.json"), text = readFileSync(f, "utf8"); ok(!/Secret/.test(text) && (statSync(f).mode & 0o777) === 0o600, "the file has numbers and ids only, and is the person's alone", text);
}
// ---- two devices
{
  const l = chat(), at = [1, 2, 3].map((k) => turn(l, k)), old = M.reads(l).rev;
  read(l, { ranges: [[1, l.last]] });
  const phone = M.reads(l).rev; read(l, { unread: keyOf(l, "t2") }); ok(same(unread(l), ["t2"]), "marked unread on one device: unread on all");
  M.read(l, lines(l), { rev: phone, ranges: [[at[1], at[1]]] }); ok(same(unread(l), ["t2"]), "the other read it before it knew of the mark (a late or repeated call): the mark stays");
  turn(l, 4); M.read(l, lines(l), { rev: old, ranges: [[1, at[2]]] }); ok(same(unread(l), ["t2", "t4"]), "one that was away for a day sends what it read then: the mark stays, and what came since is unread");
  read(l, { ranges: [[at[1], at[1]]] }); ok(same(unread(l), ["t4"]), "read by one that knows the mark: gone");
  const m = again(l); ok(same(unread(m), ["t4"]), "…also after a restart");
  read(m, { unread: "t:nothing" }); ok(same(unread(m), ["t4"]), "a mark for an item that isn't there is left out");
}
// ---- chats from before, and browsers' old marks
{
  const l = chat(); M = null; const at = [1, 2, 3, 4].map((k) => turn(l, k)); start();
  ok(unread(l).length === 0 && M.reads(l).unknown === true, "a chat from before: not known, and none counted");
  turn(l, 5); ok(same(unread(l), ["t5"]) && M.reads(l).unknown, "…what comes from now on is");
  let m = again(l); ok(same(unread(m), ["t5"]) && M.reads(m).unknown, "…also after a restart");
  const L = lines(m), was = (r, u) => ({ o: Object.fromEntries(L.filter((x) => r.includes(x.turn)).map((x) => [x.id, x.stamp])), ...(u ? { u: [keyOf(m, u)] } : {}) });
  read(m, { was: was(["t1", "t2", "t3"], "t2") }); ok(same(unread(m), ["t2", "t4", "t5"]) && !M.reads(m).unknown, "the first browser's old marks settle it", unread(m));
  read(m, { was: was(["t4", "t2"], "t1") }); ok(same(unread(m), ["t2", "t5"]), "another's only add what it had read: its own mark, and one that's marked here, change nothing", unread(m));
  const rev = M.reads(m).rev; read(m, { was: was(["t4", "t2"], "t1") }); ok(M.reads(m).rev === rev, "sent again: nothing changes");
  const q = chat(); M = null; turn(q, 1); start(); M.reads(q); M = null; const seq = turn(q, 2); start(); const z = again(q); ok(same(unread(z), ["t2"]), "what came while an older version ran is unread", [unread(z), seq]);
  void at;
}
// ---- the log and the file
{
  const l = chat(); for (let k = 1; k <= 3; k++) turn(l, k); const live = readFileSync(join(l.dir, "live.jsonl"), "utf8").trimEnd().split("\n"); read(l, { ranges: [[1, l.last]] });
  M = null; writeFileSync(join(l.dir, "live.jsonl"), live.slice(0, -3).join("\n") + "\n"); start();
  const m = hook(new ConversationLog(l.dir)); turn(m, 9); ok(same(unread(m), ["t9"]), "a power cut cost the log its last events: the new ones with their numbers are unread", [unread(m), M.reads(m)]);
  ok(same(unread(again(m)), ["t9"]), "…also after the next start");
  const to = join(home, "restored", l.meta.id); cpSync(m.dir, to, { recursive: true }); start(); ok(same(unread(hook(new ConversationLog(to))), ["t9"]), "a chat's folder copied or restored: what's read goes along");
}
for (const [what, text] of [["damaged", "{"], ["a newer version's", '{"v":2,"data":{}}'], ["not as it should be", '{"v":1,"data":{"rev":1,"ranges":[[5,1]],"marked":{}}}']]) {
  const l = chat(); turn(l, 1); read(l, { ranges: [[1, l.last]] }); const f = join(l.dir, "read.json"); writeFileSync(f, text);
  const m = again(l); let no = ""; const u = unread(m); try { read(m, { ranges: [[1, 1]] }); } catch (e) { no = e.message; }
  ok(M.reads(m).unknown && !u.length && no.includes("can't be kept") && readFileSync(f, "utf8") === text && said.some((s) => s.startsWith("[read]")), `its file is ${what}: not known, said, and left as it is`, no);
}
// ---- by chance: joined ranges never call read what nobody read
{
  let s = Number(process.env.SEED) || 11, bad = 0; const r = () => ((s = (s * 48271) % 2147483647) / 2147483647), pick = (a) => a[Math.floor(r() * a.length)];
  for (let round = 0; round < 25; round++) {
    let l = chat(), k = 0, run = null; const seen = new Set(), marks = new Map(), mark = (x) => [x.id, ...(x.keys ?? [])].some((m) => marks.has(m));
    for (let i = 0; i < 120; i++) {
      const x = r();
      if (x < 0.2) l.append("chat.message", { id: `m${++k}`, author: "person", text: "a", ...(r() < 0.3 ? { steer: true } : {}) });
      else if (x < 0.4 && k) l.append("chat.receipt", { id: `m${1 + Math.floor(r() * k)}`, state: pick(["queued", "started", "delivered", "dropped"]), ...(r() < 0.2 ? { reason: "withdrawn" } : {}) });
      else if (x < 0.55) l.append("turn.event", { turn_id: (run = `t${++k}`), event: { type: "turn_started" } }); else if (x < 0.7 && run) l.append("turn.event", { turn_id: run, event: { type: "turn_finished", outcome: "completed" } });
      else if (x < 0.75 && run) l.append("turn.event", { turn_id: run, event: { type: "attention", id: "q", state: r() < 0.6 ? "open" : "approved" } });
      else if (x < 0.8) l = again(l);
      else {
        const L = lines(l), it = L.length ? pick(L) : null;
        if (it && r() < 0.7) { if (it.news) { read(l, { ranges: [[it.news, it.news]] }); seen.add(it.news); for (const y of L) if (y.news === it.news) for (const m of [y.id, ...(y.keys ?? [])]) marks.delete(m); } } else if (it) { read(l, { unread: it.id }); marks.set(it.id, 1); }
      }
      const R = M.reads(l);
      for (const y of lines(l)) if (lineUnread(y, R) !== (mark(y) || (!!y.news && !seen.has(y.news)))) { if (!bad++) console.log("differs", { round, i, y, R, news: y.news && inRanges(R.ranges, y.news), seen: seen.has(y.news), mark: mark(y) }); }
    }
  }
  ok(!bad, "25 made-up chats: exactly what was read is read", bad);
}

// ---- on a host
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const host = () => startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
let H = host();
const client = async (kind, device = newDevice()) => { const r = await pairedClient({ yes: H, url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device }, { kind, code: H.pairingLink().code }); if (!r.client) throw new Error(`no ${kind}`); return r.client; };
try {
  const page = await client("browser"), phone = await client("browser"), cli = await client("cli");
  const A = (await page.call("chat.create", { agent: "claude", title: "one" })).result.conversation.id;
  ok((await page.call("chat.list", {})).result.can.includes("turns"), "a page is told that this host counts turns");
  const of = async (c) => (await c.call("chat.turns", { chats: [A, "zzzzzzzzzzzzzzzz"] })).result;
  const r0 = await of(page); ok(r0.chats.length === 1 && r0.chats[0].turns === 0 && r0.chats[0].unread === 0 && !r0.chats[0].unknown && !r0.reading.length && !r0.failed.length, "a new chat: none; one that isn't here is left out", r0);
  await page.call("chat.send", { conversation: A, id: "m1", text: "what is it" });
  await until(async () => { const c = (await of(page)).chats[0]; return c.turns === 1 && !c.running && c.unread === 1; }, 20_000);
  const c1 = (await of(phone)).chats[0]; ok(c1.unread === 1 && c1.first.no === 1 && c1.first.message === "m1" && c1.last === H.chats.get(A).last, "a turn that ended is unread on every device, and where it is is said", c1);
  const no = await cli.call("chat.read", { conversation: A, ranges: [[1, c1.last]] }); ok(no.error && (await of(cli)).chats[0].unread === 1, "a program is told the counts, and can't call anything read", no);
  const r = (await page.call("chat.read", { conversation: A, rev: c1.rev, ranges: [[1, c1.last]] })).result; ok(r.unread === 0 && r.rev === c1.rev + 1 && same(r.ranges, [[1, c1.last]]) && same(r.marked, []), "read on one", r);
  const told = () => phone.notes.filter((x) => x.method === "chat.reads").map((x) => x.params);
  await until(() => told().length, 10_000); ok(same(told(), [r]), "…the others are told, once", told());
  await page.call("chat.read", { conversation: A, rev: r.rev, ranges: [[1, c1.last]] }); const look = (await phone.call("chat.read", { conversation: A })).result; ok(same(look, r) && told().length === 1, "nothing new: nobody is told; a call without anything only asks", [look, told().length]);
  const key = `u:m1`, u = (await phone.call("chat.read", { conversation: A, rev: r.rev, unread: key })).result; ok(u.unread === 1 && u.marked.length === 1, "marked unread on the other", u);
  for (const [what, p] of Object.entries({ "a range backwards": { ranges: [[5, 1]] }, "a range of words": { ranges: [["1", "2"]] }, "a key that's none": { unread: "x" }, "marks that are none": { was: { o: { "u:a": 1 } } } })) ok((await page.call("chat.read", { conversation: A, ...p })).error, `refused: ${what}`);
  ok((await page.call("chat.turns", { chats: Array(51).fill(A) })).error, "refused: more than 50 chats in one question");
  await H.stop(); H = host();
  const back = await client("browser"), c2 = (await of(back)).chats[0]; ok(c2.unread === 1 && c2.rev === u.rev && !c2.unknown && existsSync(join(home, "state", "chats", A, "read.json")), "the same after a restart", c2);
  await back.call("chat.remove", { conversation: A }); ok((await of(back)).chats.length === 0 && !existsSync(join(home, "state", "chats", A)), "a removed chat is in no answer, and nothing of it comes back");
} finally { await H.stop(); }
done();
