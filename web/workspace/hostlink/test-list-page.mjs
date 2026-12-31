// The page's side of a chat list that comes as changes (host-chats.ts: changed, follow), against the host's own verbs, in
// random orders: chats are made, go on, are renamed, removed, archived and taken back out, the page opens and closes some; answers are slow, a note
// is lost, the connection breaks, the host starts anew. Once it's quiet the page has the host's list, in its order, and all
// of the chats open there; and it's told no event of any other.
//   bun web/workspace/hostlink/test-list-page.mjs   (SEED=n: that one alone; RUNS=n: so many)
// ci: web-runner order=614 runner=bun
import { join } from "node:path";
import { ListChanges } from "../../../host/src/chats/list-changes.ts";
import { ConversationLog } from "../../../host/src/chats/log.ts";
import { listed, registerChatVerbs } from "../../../host/src/verbs/chat.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { check, tempHome } from "../../../host/test/kit.mjs";
import { dice } from "../../../host/test/made-log.mjs";
import { openBoards } from "../../agents/board/data.ts";
import { HostChats } from "./host-chats.ts";

const { ok, done } = check("list-page"), home = tempHome(), J = JSON.stringify;
const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms)), ABC = "abcdefghijklmnopqrstuvwxyz234567";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
let made = 0, put = 0;

async function run(seed) {
  const R = dice(seed), old = R.p(0.15), logs = new Map(), rows = new Map(), away = new Map(), wrong = [];
  let clock = 0, conns = 0, conn = null, lists, others = 0, whole = 0, asked = 0, lost = 0;
  const list = () => [...rows.values()].map((r) => ({ ...r, last: logs.get(r.id).last })).sort((a, b) => b.updated - a.updated);
  const archived = () => [...away.values()].map((r) => ({ id: r.id, title: r.title, agent: r.agent, created: r.created, updated: r.updated, last: 1, archived: r.archived })).sort((a, b) => b.archived - a.archived);
  const chats = { get: (c) => logs.get(c), list, archived, waitingIds: () => [], openQuestions: () => [], lately: () => ({}), knows: () => undefined, folders: null };
  const hear = (m) => { const at = conn; if (!at) return; const x = J(m);
    if (m.method === "chat.list") whole++;
    if (m.method === "chat.event" && at.follows && !P.opened().includes(m.params.event.params.conversation) && !at.follows.includes(m.params.event.params.conversation)) others++;
    if (m.method === "chat.changed" && lost && R.p(0.2)) return; // (lost on its way: none is, but a number that is missed must show)
    at.out = at.out.then(() => (R.p(0.3) ? sleep(1) : 0)).then(() => { if (conn === at) P.notify(m.method, JSON.parse(x).params); }); };
  const begin = () => { lists = new ListChanges(() => listed(chats), (make) => { if (!conn) return; const m = make(conn.id); if (m) hear(m); }); verbs = new VerbTable(); registerChatVerbs(verbs, chats, undefined, undefined, undefined, undefined, old ? undefined : lists); };
  let verbs, P; begin();
  const plug = () => { conn = { id: `c${++conns}`, out: Promise.resolve(), over: [], onClose(f) { this.over.push(f); } }; }, unplug = () => { const c = conn; conn = null; for (const f of c?.over ?? []) f(); };
  // (answers and notes come in the order they were sent, as on a connection)
  const call = async (m, p) => {
    const at = conn; if (!at) return { closed: { code: 1006, reason: "gone" }, unsent: true };
    if (m === "chat.list") asked++;
    if (m === "messages.list") return { result: { agents: [] } };
    if (old && m === "chat.follow") return { error: { code: -32601, message: "unknown" } };
    if (m === "chat.follow") at.follows = p.conversations;
    const r = await verbs.call(m, m === "chat.list" && old ? {} : p, { peer: { kind: "browser" }, conn: at });
    if (old && m === "chat.list") r.result.can = ["rename"];
    const x = J(r);
    return new Promise((done) => { at.out = at.out.then(() => sleep(R.n(0, 2))).then(() => done(conn === at ? JSON.parse(x) : { closed: { code: 1006, reason: "gone" } })); });
  };
  P = new HostChats({ call }, { less: true });
  const make = () => { const id = "abcdefghijklmn" + ABC[(made >> 5) & 31] + ABC[made++ & 31]; logs.set(id, new ConversationLog(join(home, String(made), id), { id, title: "", agent: "claude", created: 1, updated: 1, session: null, v: 2 })); rows.set(id, { id, title: `t${made}`, agent: "claude", handle: `h${made}`, created: 1, updated: ++clock, running: false }); };
  const say = (id) => { const e = logs.get(id).append("chat.note", { of: "x", text: `n${clock}` }); rows.get(id).updated = ++clock; lists.happened(e); };
  for (let i = 0; i < 4; i++) make();
  plug(); lost = !old && R.p(0.3);
  void P.resume();
  for (let i = 0; i < 40; i++) {
    const ids = [...rows.keys()], id = R.of(ids), k = R.n(0, old ? 20 : 24);
    if (k < 3) make(); else if (k < 10 && id) say(id); else if (k < 12 && id) rows.get(id).title += "."; else if (k < 13 && ids.length > 2) { rows.delete(id); P.close(id); }
    else if (k < 16 && id) void P.open(id); else if (k < 17) void P.refresh();
    else if (k < 18) { unplug(); if (R.p(0.4)) begin(); if (R.p(0.5)) await sleep(1); plug(); void P.resume(); }
    else if (k < 19 && id) P.follow(id);
    else if (k >= 23 && away.size) { const x = R.of([...away.keys()]), { archived: _, ...r } = away.get(x); away.delete(x); rows.set(x, { ...r, updated: ++clock }); }
    else if (k >= 21 && ids.length > 2) { away.set(id, { ...rows.get(id), archived: ++clock }); rows.delete(id); P.close(id); }
    if (R.p(0.8)) old ? conn && hear({ method: "chat.list", params: { chats: list() } }) : lists.tell();
    if (R.p(0.5)) await sleep(R.n(0, 2));
  }
  lost = 0; make();
  for (let i = 0; i < 3; i++) { old ? hear({ method: "chat.list", params: { chats: list() } }) : lists.tell(); await sleep(15); rows.values().next().value.title += "!"; }
  for (const id of P.opened()) if (rows.has(id)) say(id);
  old ? hear({ method: "chat.list", params: { chats: list() } }) : lists.tell();
  const good = () => J(P.chats) === J(list()) && J(P.archived) === J(archived()) && P.opened().every((c) => !rows.has(c) || P.lastOf(c) === logs.get(c).last);
  for (let i = 0; i < 100 && !good(); i++) await sleep(5);
  if (J(P.chats) !== J(list())) wrong.push("the list", P.chats.map((c) => c.id + c.title), list().map((c) => c.id + c.title));
  if (J(P.archived) !== J(archived())) wrong.push("the archived ones", P.archived.map((c) => c.id), archived().map((c) => c.id));
  put += away.size;
  for (const c of P.opened()) if (rows.has(c) && P.lastOf(c) !== logs.get(c).last) wrong.push("a chat open here", c, P.lastOf(c), logs.get(c).last, conn.follows);
  if (others) wrong.push("told of others", others);
  const had = [whole, asked];
  if (!old) { const n = asked; for (let i = 0; i < 5; i++) { say([...rows.keys()][0]); lists.tell(); await sleep(3); } if (asked !== n) wrong.push("the list asked for again as changes come", asked - n); }
  return { wrong, old, had };
}
const one = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.RUNS ?? 300) }, (_, i) => i + 1), bad = [];
let olds = 0, wholes = 0;
for (let i = 0; i < one.length; i += 50) await Promise.all(one.slice(i, i + 50).map(async (s) => { try { const r = await run(s); if (r.old) olds++; else wholes += r.had[0]; if (r.wrong.length) bad.push([s, r.old, ...r.wrong]); } catch (e) { bad.push([s, String(e?.stack ?? e).slice(0, 400)]); } }));
ok(!bad.length, `${one.length} random runs (${olds} on a host from before): in the end the page has the host's list, its archived ones and its open chats whole`, [bad.length, bad[0]]);
ok(one.length < 50 || put > 50, "…with chats archived in many of them", put);
ok(one.length < 50 || olds > 5, "…some of them on a host from before", olds);

// ---- the chats it's told of are named before their events are asked for
{
  const calls = [], P = new HostChats({ call: async (m, p) => { calls.push([m, p]); return { result: m === "chat.list" ? { chats: [], n: 3, can: ["end", "changes"] } : m === "chat.events" ? { events: [], last: 0, brief: true } : {} }; } }, { less: true });
  await P.refresh(); calls.length = 0; await P.open("a"); await P.open("b"); await P.open("b");
  ok(J(calls.map(([m, p]) => (m === "chat.follow" ? p.conversations.join("+") : m))) === J(["a", "chat.events", "a+b", "chat.events", "chat.events"]), "an opened chat is named to the host before its events are asked for, and once", calls);
  const Q = new HostChats({ call: async (m, p) => { calls.push([m, p]); return { result: { chats: [], can: ["end", "changes"] } }; } });
  calls.length = 0; await Q.refresh(); Q.seed("a", { thread: { id: "a", entries: [], artifacts: [] }, last: 0, turnSeq: 0 });
  ok(!calls.some(([m, p]) => m === "chat.follow" || p.changes), "a HostChats that doesn't ask for less gets all, as ever", calls);
}

// ---- two readings of the list under way at once, and the older one's answer comes last
{
  const row = (title) => ({ id: "a", title, agent: "claude", handle: "h", created: 1, updated: 1, running: false });
  const run = async (notes, fresh) => {
    const late = Promise.withResolvers(), said = (n, title) => ({ result: { n, chats: [row(title)], can: ["changes"] } });
    const answers = [said(1, "one"), late.promise, said(2, "two"), said(...fresh)];
    let asks = 0;
    const P = new HostChats({ call: async (m) => (m === "chat.list" ? answers[asks++] ?? answers.at(-1) : { result: {} }) }, { less: true });
    await P.refresh();
    const older = P.refresh();
    await P.refresh();
    for (const n of notes) P.notify("chat.changed", { n, chats: [row(`note ${n}`)], gone: [] });
    late.resolve(said(1, "one"));
    await older;
    for (let i = 0; i < 20; i++) await Promise.resolve();
    return [P.chats[0].title, asks];
  };
  const kept = await run([], [9, "asked again"]), turned = await run([4, 3], [9, "asked again"]), missed = await run([4], [4, "asked again"]);
  ok(J(kept) === J(["two", 3]), "the older answer of two never takes the newer one's place", kept);
  ok(J(turned) === J(["note 4", 3]), "…and changes that came meanwhile, in another order, are all taken", turned);
  ok(J(missed) === J(["asked again", 4]), "…and with one of them missing the list is asked for again", missed);
}

// ---- a chat made here, and the answer to a list asked for before it was, which comes last
{
  const row = (id, title = id) => ({ id, title, agent: "claude", handle: id, created: 1, updated: 1, running: false }), said = (n, ...chats) => ({ result: { n, chats, can: ["changes"] } });
  const run = async (notes, last, then = []) => {
    const late = Promise.withResolvers(), answers = [said(1, row("old")), late.promise, { timeout: true }];
    let asks = 0;
    const P = new HostChats({ call: async (m) => (m === "chat.list" ? answers[asks++] : { result: m === "chat.create" ? { conversation: row("new") } : {} }) }, { less: true });
    await P.refresh();
    const older = P.refresh();
    await P.create("claude");
    for (const n of notes) P.notify("chat.changed", n);
    late.resolve(last); await older;
    for (const n of then) P.notify("chat.changed", n);
    return [P.chats.map((c) => c.title).sort().join(), asks];
  };
  const add = { n: 2, chats: [row("new", "new, named")], gone: [] }, gone = { n: 3, chats: [], gone: ["new"] };
  const stays = await run([], said(1, row("old"))), named = await run([], said(1, row("old")), [add]), both = await run([add], said(1, row("old"))), removed = await run([add, gone], said(3, row("old"))), after = await run([], said(1, row("old")), [add, gone]);
  ok(J(stays) === J(["new,old", 3]), "a chat made here stays when an older list comes after it", stays);
  ok(J(named) === J(["new, named,old", 3]) && J(both) === J(named), "…it's there once when the change that has it comes, before that list or after", [named, both]);
  ok(J(removed) === J(["old", 3]) && J(after) === J(removed), "…and once a change says it's gone, no older list brings it back", [removed, after]);
}

// ---- the archived ones, which come in a change only as they change
{
  const row = (id, more = {}) => ({ id, title: id, agent: "claude", handle: id, created: 1, updated: 1, running: false, ...more }), marked = row("b", { title: "b (archived: reload this page)", archived: 5 }), off = row("b", { archived: 5 });
  let asks = 0, whole = { n: 1, chats: [row("a"), row("b")], archived: [] };
  const P = new HostChats({ call: async (m) => { if (m === "chat.list") asks++; return { result: m === "chat.list" ? { ...whole, can: ["changes", "archive"] } : {} }; } }, { less: true }), now = () => [P.chats.map((c) => c.title).join(), P.archived.map((c) => c.title).join(), asks];
  await P.refresh();
  P.notify("chat.changed", { n: 2, chats: [marked], gone: [], archived: [off] }); const put = now();
  P.notify("chat.changed", { n: 3, chats: [row("a", { title: "a2" })], gone: [] }); const kept = now();
  P.notify("chat.changed", { n: 4, chats: [], gone: [], archived: [row("b", { title: "b2", archived: 5 })] }); const alone = now();
  P.notify("chat.changed", { n: 5, chats: [row("b")], gone: [], archived: [] }); const out = now();
  ok(J(put) === J(["a", "b", 1]) && J(kept) === J(["a2", "b", 1]), "archived: it leaves the list and is among the archived ones, and stays there as others change", [put, kept]);
  ok(J(alone) === J(["a2", "b2", 1]) && J(out) === J(["b,a2", "", 1]), "a change of the archived ones alone is taken, and one that's taken back out is in the list again", [alone, out]);
  whole = { n: 7, chats: [row("a"), marked], archived: [off] };
  P.notify("chat.changed", { n: 7, chats: [row("a")], gone: [] }); await sleep(5); const missed = now();
  ok(J(missed) === J(["a", "b", 2]), "archived in a change that never came: the whole list is asked for, and has it", missed);
}

// ---- the board hears of an agent's new name from either
{
  const told = [], notify = new Set(), one = () => new Set(), link = { client: null, state: one(), notify, tried: one() }, B = openBoards({ hosts: () => [{ id: "h", name: "lab" }], link: () => link, changed() {}, renamed: (h, l) => told.push([h, l.map((c) => c.handle).join()]) });
  B.sync();
  for (const [m, p] of [["chat.list", { chats: [{ id: "a", handle: "oak" }, { id: "b", handle: "elm" }] }], ["chat.changed", { n: 2, chats: [{ id: "a", handle: "birch" }], gone: [] }], ["chat.changed", null], ["chat.event", { chats: [] }]]) for (const f of notify) f(m, p);
  ok(J(told) === J([["h", "oak,elm"], ["h", "birch"]]), "an agent renamed: the board is told, by a host that sends its whole list and by one that sends the changes", told);
}
done();
