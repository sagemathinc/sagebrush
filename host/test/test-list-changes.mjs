// ci: web-runner order=613 runner=bun
// What a window is told as chats go on (host/src/chats/list-changes.ts): one that asks for nothing gets the whole list and
// every event, as ever; one that asks gets the list's changes, which give the same list, and its own chats' events; of others
// only what may call the person, or shows that they were there.
//   bun host/test/test-list-changes.mjs
import "../../web/own-home.mjs";
import { join } from "node:path";
import { ListChanges } from "../src/chats/list-changes.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("list-changes");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const byId = (l) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
/** a window that takes the changes, as a page would: {list, n, missed} */
const apply = (w, p) => { if (p.n <= w.n) return; if (p.n !== w.n + 1) { w.missed = true; return; } w.n = p.n; for (const id of p.gone) w.rows.delete(id); for (const c of p.chats) w.rows.set(c.id, c); };

// ---- the changes alone: in any order of things, each window's list is the host's
{
  let seed = 7, bad = null, most = 0;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 300 && !bad; run++) {
    let rows = [], made = 0;
    const windows = new Map(), got = [];
    const L = new ListChanges(() => ({ chats: rows.map((r) => ({ ...r })) }), (make) => { for (const [id, w] of windows) { const m = make(id); if (m) { const p = JSON.parse(JSON.stringify(m)); w.notes.push(p); if (w.takes && p.method === "chat.changed") apply(w, p.params); } } });
    const ask = (w) => { const r = JSON.parse(JSON.stringify(L.take(w.conn))); w.takes = true; w.rows = new Map(r.chats.map((c) => [c.id, c])); w.n = r.n; w.notes.length = 0; };
    for (let i = 0; i < 3; i++) windows.set(`w${i}`, { conn: { id: `w${i}`, onClose(f) { this.close = f; } }, notes: [], rows: new Map(), n: 0 });
    for (let step = 0; step < 40; step++) {
      const k = rnd(10), w = windows.get(`w${rnd(3)}`);
      if (k < 3) rows = [{ id: `c${made++}`, title: "new", last: 0 }, ...rows];
      else if (k < 6 && rows.length) rows = rows.map((r, i) => (i === rnd(rows.length) ? { ...r, last: r.last + 1, ...(rnd(2) ? { asking: "?" } : {}) } : r));
      else if (k < 7 && rows.length) rows = rows.filter((_, i) => i !== rnd(rows.length));
      else if (k < 8 && w) ask(w);
      else if (k < 9 && w?.takes) { windows.delete(w.conn.id); w.conn.close(); }
      // (some changes aren't told of until the next one is)
      if (rnd(3)) {
        for (const x of windows.values()) x.notes.length = 0;
        L.tell();
        for (const [id, x] of windows) {
          if (x.missed) bad ??= [run, step, id, "a number was left out"];
          if (x.takes && !same(byId(x.rows.values()), byId(rows))) bad ??= [run, step, id, [...x.rows.values()], rows];
          if (!x.takes && !same(x.notes, [{ method: "chat.list", params: { chats: rows } }])) bad ??= [run, step, id, "not the whole list, once", x.notes];
          if (x.takes && x.notes.some((m) => m.method !== "chat.changed")) bad ??= [run, step, id, "a whole list to one that takes the changes"];
          most = Math.max(most, x.takes ? x.notes.length : 0);
        }
      }
    }
  }
  ok(!bad, "300 random runs: whoever takes the changes has the host's list after each, and whoever doesn't gets the whole of it", bad);
  ok(most === 1, "…one note at most for each change", most);
}
{
  let off = null; const notes = [], rows = [{ id: "a", x: 1 }, { id: "b", x: 1 }], L = new ListChanges(() => ({ chats: rows, ...(off ? { archived: off } : {}) }), (make) => { const m = make("w"); if (m) notes.push(m); });
  L.take({ id: "w", onClose() {} });
  L.tell();
  ok(notes.length === 0, "nothing changed: nothing is told", notes);
  rows[1] = { id: "b", x: 2 }; L.tell();
  ok(same(notes.map((m) => [m.params.chats, m.params.gone]), [[[{ id: "b", x: 2 }], []]]), "one row changed: that one alone", notes);
  // the archived ones: told as they change, also by themselves, and to the others before a new window's answer
  const told = () => notes.splice(0).map((m) => [m.params.n, m.params.chats.length, m.params.gone.length, m.params.archived]), n = notes[0].params.n; notes.length = 0;
  off = [{ id: "z", x: 1 }]; L.tell(); L.tell(); const first = told(); rows[0] = { id: "a", x: 2 }; L.tell(); const row = told();
  ok(same(first, [[n + 1, 0, 0, off]]) && same(row, [[n + 2, 1, 0, undefined]]), "the archived ones, once as they change, and not as a row does", [first, row]);
  off = []; const answer = L.take({ id: "v", onClose() {} }), before = told();
  ok(same(before, [[n + 3, 0, 0, []]]) && answer.n === n + 3 && same(answer.archived, []), "a new window asks: the other is told first, and the answer has them and the same number", [before, answer]);
}

/** what a window is told of a chat that it doesn't follow */
const forPerson = ({ method, params }) => (method === "chat.message" && params.author === "person") || (method === "turn.event" && ["turn_meta", "turn_finished"].includes(params.event.type));

// ---- on a host, with its agents
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
try {
  const window = async () => { const r = await pairedClient({ yes: H, ...at, device: newDevice() }, { kind: "browser", code: H.pairingLink().code }); if (!r.client) throw new Error("no window"); return r.client; };
  const old = await window(), page = await window(), short = await window();
  const make = async (title) => (await old.call("chat.create", { agent: "claude", title })).result.conversation.id;
  const A = await make("one"), B = await make("two");
  const of = (c, method) => c.notes.filter((n) => n.method === method).map((n) => n.params);
  const events = (c, chat) => of(c, "chat.event").map((p) => p.event).filter((e) => e.params.conversation === chat);
  const list = async () => (await old.call("chat.list", {})).result.chats;
  const idle = () => until(async () => (await list()).every((c) => !c.running && !c.queued), 20_000);
  const plain = (await page.call("chat.list", {})).result, first = (await page.call("chat.list", { changes: true })).result;
  const { n, ...rest } = first;
  ok(Number.isInteger(n) && !("n" in plain) && same(rest, plain), "chat.list with changes: the same answer, and its number", [Object.keys(plain), Object.keys(first)]);
  const mine = { n, rows: new Map(first.chats.map((c) => [c.id, c])) };
  // (what changes right after a change is told a moment later, together: waited for, till both have the list as it is)
  const told = () => until(async () => {
    const now = await list(), w = { n: mine.n, rows: new Map(mine.rows) };
    for (const p of of(page, "chat.changed")) apply(w, p);
    return same(byId(w.rows.values()), byId(now)) && same(of(old, "chat.list").at(-1)?.chats, now);
  });
  ok(same((await page.call("chat.follow", { conversations: [A] })).result, {}), "chat.follow is taken");
  await short.call("chat.follow", { conversations: [B], brief: true });
  for (const c of [old, page, short]) c.notes.length = 0;

  const big = "x".repeat(6000);
  await old.call("chat.send", { conversation: A, id: "m1", text: "sh echo from-a" });
  await old.call("chat.send", { conversation: B, id: "m2", text: `sh echo ${big}` });
  await idle(); await told(); await short.call("ping");
  const all = async (chat) => (await old.call("chat.events", { conversation: chat, after: 0, max: 2000 })).result.events;
  const a = await all(A), b = await all(B);
  ok(a.length > 4 && same(events(old, A), a) && same(events(old, B), b), "a window that asked for nothing is told every event of every chat", [a.length, events(old, A).length, b.length, events(old, B).length]);
  ok(same(events(page, A), a) && same(events(page, B), b.filter(forPerson)) && events(page, B).length === 2, "one that follows a chat: all of that one's; of another the person's message and the turn's end, and nothing else", [events(page, A).length, events(page, B)]);
  const inShort = (await old.call("chat.events", { conversation: B, after: 0, max: 2000, brief: true })).result.events;
  ok(same(events(short, A), a.filter(forPerson)) && same(events(short, B), inShort) && !same(inShort, b) && !JSON.stringify(events(short, B).filter((e) => JSON.stringify(e).includes("tool_call_finished"))).includes(big), "…and in short: as chat.events gives them so", [inShort.length, events(short, B).length]);
  ok(of(old, "chat.list").length > 0 && !of(old, "chat.changed").length && of(old, "chat.list").every((p) => same(Object.keys(p), ["chats", "archived"]) && p.chats.length === 2), "the first still gets the whole list, as ever", of(old, "chat.list").length);
  for (const p of of(page, "chat.changed")) apply(mine, p);
  ok(!of(page, "chat.list").length && of(page, "chat.changed").length > 0 && !mine.missed && same(byId(mine.rows.values()), byId(await list())), "the changes, put on the list, give the host's list", [mine, await list()]);

  // others now, in place of those before; a chat made and one removed
  await page.call("chat.follow", { conversations: [B, "aaaaaaaaaaaaaaab"] });
  for (const c of [old, page]) c.notes.length = 0;
  await old.call("chat.send", { conversation: A, id: "m3", text: "again" });
  await old.call("chat.send", { conversation: B, id: "m4", text: "again" });
  await idle(); const C = await make("three"); await old.call("chat.remove", { conversation: A }); await told();
  ok(events(page, A).every(forPerson) && events(page, B).some((e) => !forPerson(e)), "chat.follow again: those instead", [events(page, A), events(page, B).length]);
  for (const p of of(page, "chat.changed")) apply(mine, p);
  ok(!mine.missed && mine.rows.has(C) && !mine.rows.has(A) && same(byId(mine.rows.values()), byId(await list())), "a chat made, and one removed: both told", [...mine.rows.keys()]);
  // its name for messages and its projects, which are set by messages.set
  for (const [what, x] of [["named, and put in a project", { handle: "heron", tags: ["water"] }], ["moved to another project", { tags: ["sky"] }], ["taken out of it", { tags: [] }]]) {
    for (const c of [old, page]) c.notes.length = 0;
    const r = await old.call("messages.set", { conversation: B, ...x }); await told();
    for (const p of of(page, "chat.changed")) apply(mine, p);
    const now = await list();
    ok(r.result && of(page, "chat.changed").length === 1 && !of(page, "chat.list").length && !mine.missed && same(byId(mine.rows.values()), byId(now)) && same(of(old, "chat.list").at(-1)?.chats, now), `a chat ${what}: told as a change, and whole to the window that asked for nothing`, [r.error, of(page, "chat.changed"), of(page, "chat.list").length]);
  }
  // archived, and taken back out
  for (const c of [old, page]) c.notes.length = 0;
  const put = (await old.call("chat.archive", { conversation: C })).result; await told();
  const its = () => { const l = of(page, "chat.changed").splice(0); for (const p of l) apply(mine, p); return l.findLast((p) => p.archived)?.archived; }, off = its(), whole = (await old.call("chat.list", {})).result;
  ok(put?.archived === true && off?.length === 1 && off[0].id === C && off[0].title === "three" && same(off, whole.archived) && !mine.missed && Number.isFinite(mine.rows.get(C)?.archived) && same(byId(mine.rows.values()), byId(whole.chats)), "a chat archived: told as a change, with all the archived ones, and its row is marked", [put, off, mine.rows.get(C)]);
  page.notes.length = old.notes.length = 0; const back = (await old.call("chat.unarchive", { conversation: C })).result; await told();
  const none = its(); ok(back?.unarchived === true && same(none, []) && !mine.missed && mine.rows.get(C)?.archived === undefined && same(byId(mine.rows.values()), byId(await list())), "…and taken back out: the same way", [back, none]);
  await page.call("chat.follow", { conversations: [] }); page.notes.length = 0;
  old.notes.length = 0;
  await old.call("chat.send", { conversation: B, id: "m5", text: "slow again" }); await until(() => H.chats.isRunning(B), 20_000); await new Promise((r) => setTimeout(r, 300));
  const said = await H.tools.call(B, "turn_meta", { subject: "The results are in", priority: "high" });
  await idle(); await told();
  const heard = events(page, B), types = heard.map((e) => e.params.event?.type ?? e.params.author);
  ok(!said.isError && same(types, ["person", "turn_meta", "turn_finished"]) && heard[1].params.event.priority === "high" && heard[1].params.turn_id === heard[2].params.turn_id && events(old, B).length > heard.length && of(page, "chat.changed").length > 0, "following none: the person's message, what the agent says of its turn and its end, no more; the list's changes all the same", [said, types, events(old, B).length]);
  for (const bad of [{}, { conversations: "x" }, { conversations: ["../x"] }, { conversations: [B], brief: 1 }]) ok((await page.call("chat.follow", bad)).error, "chat.follow with what it can't take: refused", bad);
  // the window comes back: as one that asked for nothing
  page.close(); const again = await window(); again.notes.length = 0;
  await old.call("chat.send", { conversation: B, id: "m6", text: "again" }); await idle(); await until(() => of(again, "chat.list").length); await again.call("ping");
  ok(events(again, B).length > 2 && of(again, "chat.list").length && !of(again, "chat.changed").length, "a new connection is told all, until it asks");
} finally { await H.stop?.(); }
// ---- many things at once: the whole list is told a few times, not once for each; and many calls of one window
//      (host/src/transport.ts) don't keep another's answers waiting
{
  const H = startHost({ dir: join(home, "state-2"), name: "lite", work: join(home, "work-2"), port: 0, origins: [], site: "https://sagebrush.space/", log: () => {} });
  try {
  const link = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const page = async () => (await pairedClient({ yes: H, ...link, device: newDevice() }, { kind: "browser", code: H.transport.pairing().code })).client;
  const old = await page(), now = await page(), rest = (ms) => new Promise((r) => setTimeout(r, ms));
  const b = H.chats.create("claude", "Second").id, lists = () => old.notes.filter((m) => m.method === "chat.list");
  {
    const before = lists().length;
    for (let i = 0; i < 60; i++) H.messages.setAgent(b, { handle: `review-${i}` });
    const right = await until(() => lists().at(-1)?.params.chats.find((x) => x.id === b)?.handle === "review-59", 3000), sent = lists().length - before;
    ok(right && sent >= 1 && sent <= 6, "sixty changes at once: the whole list is sent a few times, and the last one is right", sent);
  }

  // ---- a hundred calls of one window that take a second in all
  const real = H.messages.setAgent, order = [];
  H.messages.setAgent = (...x) => { for (const t = performance.now(); performance.now() - t < 10; ); order.push(x[1].tags?.[0]); return real(...x); };
  let over = false, answered = 0;
  const many = Array.from({ length: 100 }, (_, i) => now.call("messages.set", { conversation: b, tags: [`t${i}`] })), all = Promise.all(many).then((l) => { over = true; return l; });
  await many[0];
  while (!over) { await old.call("ping", {}); if (!over) answered++; }
  const got = await all;
  ok(answered >= 5, "a hundred slow calls of one window: another's are answered between them", answered);
  ok(got.every((r) => r.result) && order.join() === Array.from({ length: 100 }, (_, i) => `t${i}`).join(), "\u2026and each is done, in the order they came", order);
  order.length = 0;
  for (let i = 0; i < 30; i++) void now.call("messages.set", { conversation: b, tags: [`u${i}`] });
  now.close();
  ok((await until(() => order.length === 30, 5000)) && order.at(-1) === "u29", "\u2026also those sent just before its window went", order);

  // ---- slow calls, then more quick ones than a connection may have open at once, which are all there by then: each is done before the next is taken
  let its;
  H.messages.setAgent = (...x) => { const tag = x[1].tags?.[0]; order.push(tag); if (!/^q1?\d$/.test(tag)) return its; for (const t = performance.now(); performance.now() - t < 45; ); return (its = real(...x)); };
  const inOrder = (l) => l.join() === Array.from({ length: 160 }, (_, i) => `q${i}`).join(), burst = (c) => Array.from({ length: 160 }, (_, i) => c.call("messages.set", { conversation: b, tags: [`q${i}`] }));
  const quick = await page(); order.length = 0;
  const said = await Promise.all(burst(quick));
  ok(said.every((r) => r.result) && inOrder(order), "slow calls and 140 quick ones behind them: none is refused, in their order", [said.filter((r) => !r.result).length, order]);
  order.length = 0; void burst(quick); quick.close();
  ok(await until(() => inOrder(order), 5000), "\u2026nor any when its window goes at once", order.length);
  ok(await until(() => H.transport.connections() === 1, 3000), "\u2026and then its connection is forgotten", H.transport.connections());
  H.messages.setAgent = (...x) => { for (const t = performance.now(); performance.now() - t < 10; ); order.push(x[1].tags?.[0]); return real(...x); };

  // ---- a device removed while calls of its wait: those aren't done
  const gone = await page(), key = H.transport.sessions.list().devices.at(-1).key; order.length = 0;
  for (let i = 0; i < 60; i++) void gone.call("messages.set", { conversation: b, tags: [`v${i}`] });
  await until(() => order.length >= 3, 5000);
  const r = await old.call("device.remove", { key }), at = order.length;
  await gone.closed; await rest(300);
  ok(r.result && at < 50 && order.length <= at + 10, "a device removed while calls of its wait: they aren't done", { r, at, done: order.length });
  // ---- the host stops while calls wait: those aren't done either, as its data is being closed
  order.length = 0; let then = null;
  // (each takes longer than one go: what came with it waits. Stopped before that one's turn)
  H.messages.setAgent = (...x) => { for (const t = performance.now(); performance.now() - t < 50; ); order.push(x[1].tags[0]); if (order.length === 5) setImmediate(() => { H.transport.stop(); then = order.length; }); return real(...x); };
  // (one window has gone already, with calls of it behind)
  const went = await page();
  for (let i = 0; i < 60; i++) void went.call("messages.set", { conversation: b, tags: [`x${i}`] });
  went.close();
  for (let i = 0; i < 60; i++) void old.call("messages.set", { conversation: b, tags: [`w${i}`] });
  const end = await old.closed; await rest(300);
  ok(end.code === 4410 && then >= 5 && then < 50 && order.length === then, "the host stops while calls wait: they aren't done", { end, then, done: order.length });
  ok(H.transport.connections() === 0, "\u2026and no connection is left, nor one that had gone already", H.transport.connections());
  H.messages.setAgent = real;
  } finally { await H.stop(); }
}
done();
